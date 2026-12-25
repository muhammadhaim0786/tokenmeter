/* TokenMeter core: pure parsing, pricing, aggregation and waste detection.
   No DOM access here, so this file can be unit tested in Node and reused
   in the browser. Prices are editable defaults (per 1M tokens, USD) as of
   Dec 2026. Users should verify them against provider pricing pages. */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TokenMeterCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* Ordered: first substring match wins, so specific models come first. */
  var PRICING = [
    { match: ['gpt-5-mini'], label: 'GPT-5 mini', input: 0.25, output: 2.00, cacheRead: 0.10, cacheWrite: 1.25 },
    { match: ['gpt-5'], label: 'GPT-5', input: 1.25, output: 10.00, cacheRead: 0.10, cacheWrite: 1.25 },
    { match: ['gpt-4o-mini'], label: 'GPT-4o mini', input: 0.15, output: 0.60, cacheRead: 0.50, cacheWrite: 1.25 },
    { match: ['gpt-4o'], label: 'GPT-4o', input: 2.50, output: 10.00, cacheRead: 0.50, cacheWrite: 1.25 },
    { match: ['gpt-4.1-mini'], label: 'GPT-4.1 mini', input: 0.40, output: 1.60, cacheRead: 0.10, cacheWrite: 1.25 },
    { match: ['gpt-4.1'], label: 'GPT-4.1', input: 2.00, output: 8.00, cacheRead: 0.10, cacheWrite: 1.25 },
    { match: ['o3-mini'], label: 'o3-mini', input: 1.10, output: 4.40, cacheRead: 0.50, cacheWrite: 1.25 },
    { match: ['o3'], label: 'o3', input: 2.00, output: 8.00, cacheRead: 0.50, cacheWrite: 1.25 },
    { match: ['claude-opus'], label: 'Claude Opus', input: 5.00, output: 25.00, cacheRead: 0.10, cacheWrite: 1.25 },
    { match: ['claude-sonnet'], label: 'Claude Sonnet', input: 3.00, output: 15.00, cacheRead: 0.10, cacheWrite: 1.25 },
    { match: ['claude-haiku'], label: 'Claude Haiku', input: 1.00, output: 5.00, cacheRead: 0.10, cacheWrite: 1.25 },
    { match: ['gemini-2.5-pro', 'gemini-pro'], label: 'Gemini 2.5 Pro', input: 1.25, output: 10.00, cacheRead: 0.10, cacheWrite: 1.25 },
    { match: ['gemini-2.5-flash', 'gemini-flash'], label: 'Gemini 2.5 Flash', input: 0.30, output: 2.50, cacheRead: 0.10, cacheWrite: 1.25 },
    { match: ['gemini'], label: 'Gemini (other)', input: 0.50, output: 2.00, cacheRead: 0.10, cacheWrite: 1.25 },
    { match: ['deepseek'], label: 'DeepSeek', input: 0.27, output: 1.10, cacheRead: 0.10, cacheWrite: 1.25 },
    { match: ['grok'], label: 'Grok', input: 3.00, output: 15.00, cacheRead: 0.10, cacheWrite: 1.25 },
    { match: ['llama'], label: 'Llama', input: 0.35, output: 0.40, cacheRead: 0.10, cacheWrite: 1.25 },
    { match: ['mistral'], label: 'Mistral', input: 0.30, output: 0.90, cacheRead: 0.10, cacheWrite: 1.25 },
    { match: ['qwen'], label: 'Qwen', input: 0.30, output: 1.20, cacheRead: 0.10, cacheWrite: 1.25 }
  ];

  function defaultPricing() {
    return PRICING.map(function (p) {
      return { match: p.match.slice(), label: p.label, input: p.input, output: p.output, cacheRead: p.cacheRead, cacheWrite: p.cacheWrite };
    });
  }

  function priceFor(model, pricing) {
    var m = String(model || '').toLowerCase();
    for (var i = 0; i < pricing.length; i++) {
      for (var j = 0; j < pricing[i].match.length; j++) {
        if (m.indexOf(pricing[i].match[j]) !== -1) return pricing[i];
      }
    }
    return null;
  }

  function num(v) {
    if (v === null || v === undefined || v === '') return 0;
    var n = parseFloat(String(v).replace(/[$,\s]/g, ''));
    return isFinite(n) ? n : 0;
  }

  function parseCSV(text) {
    var rows = [];
    var cur = [], field = '', inQuotes = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += c;
      } else if (c === '"') inQuotes = true;
      else if (c === ',') { cur.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        cur.push(field); field = '';
        rows.push(cur); cur = [];
      } else field += c;
    }
    if (field !== '' || cur.length) { cur.push(field); rows.push(cur); }
    return rows.filter(function (r) { return r.some(function (x) { return String(x).trim() !== ''; }); });
  }

  function rowsToObjects(rows) {
    if (!rows.length) return [];
    var header = rows[0].map(function (h) { return String(h).trim().toLowerCase(); });
    return rows.slice(1).map(function (r) {
      var o = {};
      header.forEach(function (h, i) { o[h] = r[i] === undefined ? '' : r[i]; });
      return o;
    });
  }

  function pickKey(obj, patterns) {
    var keys = Object.keys(obj);
    for (var p = 0; p < patterns.length; p++) {
      for (var k = 0; k < keys.length; k++) {
        if (patterns[p].test(keys[k])) return keys[k];
      }
    }
    return null;
  }

  var COLS = {
    date: [/timestamp/, /created/, /date/, /time/],
    model: [/model/],
    project: [/project/, /workspace/],
    key: [/api.?key/, /key.?id/],
    cacheRead: [/cache_read/, /cached_input/, /cache_read_input/],
    cacheWrite: [/cache_creation/, /cache_write/],
    input: [/input_tokens/, /prompt_tokens/, /^input$/],
    output: [/output_tokens/, /completion_tokens/, /^output$/],
    requests: [/num_model_requests/, /requests/, /request_count/, /^count$/],
    cost: [/cost_usd/, /cost/, /amount/, /usd/]
  };

  function normalizeDate(v) {
    var s = String(v || '').trim();
    if (!s) return '';
    var d = new Date(s);
    if (isNaN(d.getTime())) {
      var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) return m[1] + '-' + m[2] + '-' + m[3];
      return '';
    }
    var y = d.getUTCFullYear();
    var mo = ('0' + (d.getUTCMonth() + 1)).slice(-2);
    var da = ('0' + d.getUTCDate()).slice(-2);
    return y + '-' + mo + '-' + da;
  }

  function normalizeRows(objs) {
    var out = [];
    objs.forEach(function (o) {
      var kDate = pickKey(o, COLS.date);
      var kModel = pickKey(o, COLS.model);
      var kProject = pickKey(o, COLS.project);
      var kKey = pickKey(o, COLS.key);
      var kCacheRead = pickKey(o, COLS.cacheRead);
      var kCacheWrite = pickKey(o, COLS.cacheWrite);
      var kInput = pickKey(o, COLS.input);
      var kOutput = pickKey(o, COLS.output);
      var kReq = pickKey(o, COLS.requests);
      var kCost = pickKey(o, COLS.cost);
      var input = kInput ? num(o[kInput]) : 0;
      var output = kOutput ? num(o[kOutput]) : 0;
      var cacheRead = kCacheRead ? num(o[kCacheRead]) : 0;
      var cacheWrite = kCacheWrite ? num(o[kCacheWrite]) : 0;
      if (cacheRead > input) cacheRead = input;
      var requests = kReq ? num(o[kReq]) : 1;
      if (requests <= 0) requests = 1;
      var rec = {
        date: kDate ? normalizeDate(o[kDate]) : '',
        timestamp: kDate ? String(o[kDate]) : '',
        model: kModel ? String(o[kModel]).trim() : 'unknown',
        project: kProject ? String(o[kProject]).trim() : 'default',
        key: kKey ? String(o[kKey]).trim() : '',
        input: input,
        output: output,
        cacheRead: cacheRead,
        cacheWrite: cacheWrite,
        requests: requests,
        costUsd: kCost ? num(o[kCost]) : null
      };
      if (rec.model === '') rec.model = 'unknown';
      if (rec.project === '') rec.project = 'default';
      if (rec.input === 0 && rec.output === 0 && rec.costUsd === null) return;
      out.push(rec);
    });
    return out;
  }

  function parseInput(text) {
    var t = String(text || '').trim();
    if (!t) return { records: [], errors: ['Empty input. Paste an export or drop a file.'] };
    var errors = [];
    var objs = [];
    var lines = t.split('\n').filter(function (l) { return l.trim() !== ''; });
    var looksJsonl = lines.length > 1 && lines.every(function (l) { return l.trim().charAt(0) === '{'; });
    if (t.charAt(0) === '[') {
      try {
        var parsed = JSON.parse(t);
        var arr = Array.isArray(parsed) ? parsed : (parsed.data || parsed.usage || parsed.rows || []);
        if (!Array.isArray(arr)) throw new Error('JSON is not an array of usage rows.');
        objs = arr;
      } catch (e) {
        errors.push('JSON parse failed: ' + e.message);
        return { records: [], errors: errors };
      }
    } else if (looksJsonl) {
      lines.forEach(function (line, idx) {
        try { objs.push(JSON.parse(line.trim())); }
        catch (e) { errors.push('Line ' + (idx + 1) + ' is not valid JSON, skipped.'); }
      });
    } else if (t.charAt(0) === '{') {
      try {
        var single = JSON.parse(t);
        objs = Array.isArray(single) ? single : [single];
      } catch (e) {
        errors.push('JSON parse failed: ' + e.message);
        return { records: [], errors: errors };
      }
    } else if (t.indexOf('\n') !== -1 && lines.some(function (l) { return l.trim().charAt(0) === '{'; })) {
      lines.forEach(function (line, idx) {
        var s = line.trim();
        if (!s) return;
        try { objs.push(JSON.parse(s)); }
        catch (e) { errors.push('Line ' + (idx + 1) + ' is not valid JSON, skipped.'); }
      });
    } else {
      objs = rowsToObjects(parseCSV(t));
    }
    var records = normalizeRows(objs);
    if (!records.length && !errors.length) errors.push('No usable usage rows found. Check the export format.');
    return { records: records, errors: errors };
  }

  function costFor(rec, pricing) {
    if (rec.costUsd !== null && rec.costUsd > 0) {
      return { cost: rec.costUsd, priced: true, reported: true, price: null };
    }
    var price = priceFor(rec.model, pricing);
    if (!price) return { cost: 0, priced: false, reported: false, price: null };
    var billableInput = Math.max(0, rec.input - rec.cacheRead);
    var cost = (billableInput * price.input
      + rec.cacheRead * price.input * price.cacheRead
      + rec.cacheWrite * price.input * price.cacheWrite
      + rec.output * price.output) / 1000000;
    return { cost: cost, priced: true, reported: false, price: price };
  }

  function aggInto(map, key, rec, cost) {
    var a = map[key] || { key: key, cost: 0, input: 0, output: 0, requests: 0, rows: 0 };
    a.cost += cost; a.input += rec.input; a.output += rec.output;
    a.requests += rec.requests; a.rows += 1;
    map[key] = a;
    return a;
  }

  function computeAggregates(records, pricing) {
    var totals = { cost: 0, input: 0, output: 0, requests: 0, rows: records.length, pricedCost: 0, unpricedRows: 0, reportedCost: 0 };
    var byModel = {}, byDay = {}, byProject = {}, byKey = {};
    var unknownModels = {};
    records.forEach(function (rec) {
      var c = costFor(rec, pricing);
      totals.cost += c.cost;
      totals.input += rec.input; totals.output += rec.output; totals.requests += rec.requests;
      if (c.reported) totals.reportedCost += c.cost; else if (c.priced) totals.pricedCost += c.cost;
      if (!c.priced) {
        totals.unpricedRows += 1;
        unknownModels[rec.model] = (unknownModels[rec.model] || 0) + rec.requests;
      }
      aggInto(byModel, rec.model, rec, c.cost);
      aggInto(byProject, rec.project, rec, c.cost);
      if (rec.key) aggInto(byKey, rec.key, rec, c.cost);
      aggInto(byDay, rec.date || 'undated', rec, c.cost);
    });
    var days = Object.keys(byDay).filter(function (d) { return d !== 'undated'; }).sort();
    var dailyCosts = days.map(function (d) { return byDay[d].cost; }).sort(function (a, b) { return a - b; });
    var medianDaily = dailyCosts.length ? dailyCosts[Math.floor(dailyCosts.length / 2)] : 0;
    var avgDaily = days.length ? totals.cost / days.length : 0;
    var inputCostShare = 0, outputCostShare = 0;
    records.forEach(function (rec) {
      var price = priceFor(rec.model, pricing);
      if (!price || (rec.costUsd !== null && rec.costUsd > 0)) return;
      inputCostShare += (Math.max(0, rec.input - rec.cacheRead) * price.input
        + rec.cacheRead * price.input * price.cacheRead
        + rec.cacheWrite * price.input * price.cacheWrite) / 1000000;
      outputCostShare += rec.output * price.output / 1000000;
    });
    return {
      totals: totals,
      byModel: byModel, byDay: byDay, byProject: byProject, byKey: byKey,
      unknownModels: unknownModels,
      days: days, medianDaily: medianDaily, avgDaily: avgDaily,
      inputCostShare: inputCostShare, outputCostShare: outputCostShare,
      dateRange: days.length ? days[0] + ' to ' + days[days.length - 1] : 'no dates'
    };
  }

  function detectWaste(records, agg, pricing) {
    var flags = [];
    var t = agg.totals;
    if (!records.length) return flags;

    /* 1. Retry storm / failure loop: one model+project burns many requests
       in a single day with tiny outputs. */
    var storm = {};
    records.forEach(function (rec) {
      var k = rec.model + '|' + rec.project + '|' + (rec.date || 'undated');
      var s = storm[k] || { model: rec.model, project: rec.project, date: rec.date, requests: 0, output: 0, cost: 0 };
      s.requests += rec.requests; s.output += rec.output;
      s.cost += costFor(rec, pricing).cost;
      storm[k] = s;
    });
    Object.keys(storm).forEach(function (k) {
      var s = storm[k];
      var avgOut = s.requests ? s.output / s.requests : 0;
      if (s.requests >= 50 && avgOut < 200 && s.cost > 1) {
        flags.push({
          id: 'retry-storm', severity: 'high',
          title: 'Possible retry storm: ' + s.model + ' in ' + s.project,
          detail: s.requests + ' requests on ' + (s.date || 'undated') + ' averaging ' + Math.round(avgOut) + ' output tokens each. That pattern matches a failure loop retrying the same call. Cap retries and stop after 2 identical failures.',
          savingUsd: s.cost * 0.8
        });
      }
    });

    /* 2. Oversized context: a model+project averaging over 50k input
       tokens per request. */
    var ctx = {};
    records.forEach(function (rec) {
      var k = rec.model + '|' + rec.project;
      var s = ctx[k] || { model: rec.model, project: rec.project, input: 0, requests: 0 };
      s.input += rec.input; s.requests += rec.requests;
      ctx[k] = s;
    });
    Object.keys(ctx).forEach(function (k) {
      var s = ctx[k];
      if (!s.requests) return;
      var avgInput = s.input / s.requests;
      if (avgInput > 50000) {
        var price = priceFor(s.model, pricing);
        var excess = (avgInput - 10000) * s.requests;
        var saving = price ? excess * price.input * 0.5 / 1000000 : 0;
        flags.push({
          id: 'oversized-context', severity: 'high',
          title: 'Oversized context: ' + s.model + ' in ' + s.project + ' averages ' + Math.round(avgInput).toLocaleString('en-US') + ' input tokens per request',
          detail: 'Requests carrying whole codebases or full histories pay for the same context on every call. Summarize, chunk, or cache the shared prefix instead of resending it.',
          savingUsd: saving
        });
      }
    });

    /* 3. Wrong model for the job: premium model used for tiny outputs. */
    Object.keys(agg.byModel).forEach(function (model) {
      var m = agg.byModel[model];
      var price = priceFor(model, pricing);
      if (!price || price.output < 15) return;
      var avgOut = m.requests ? m.output / m.requests : 0;
      if (m.requests >= 20 && avgOut < 400 && m.cost > 2) {
        var cheap = pricing.filter(function (p) { return p.output <= 5; })
          .sort(function (a, b) { return a.output - b.output; })[0];
        var saving = cheap ? m.cost * (1 - cheap.output / price.output) : 0;
        flags.push({
          id: 'wrong-model', severity: 'medium',
          title: 'Premium model doing small jobs: ' + model,
          detail: m.requests + ' requests averaging ' + Math.round(avgOut) + ' output tokens. A cheaper model (' + (cheap ? cheap.label : 'Haiku/mini class') + ') would likely answer these for a fraction of the price.',
          savingUsd: Math.max(0, saving)
        });
      }
    });

    /* 4. No cache hits while input volume is large. */
    var totalCacheRead = 0;
    records.forEach(function (rec) { totalCacheRead += rec.cacheRead; });
    if (totalCacheRead === 0 && t.input > 1000000 && t.requests >= 20) {
      var inCost = agg.inputCostShare || t.cost * 0.5;
      flags.push({
        id: 'no-cache', severity: 'medium',
        title: 'Zero cache hits across ' + t.requests + ' requests',
        detail: 'Repeated prompts with no cache reads mean the same prefix is re-billed at full price every time. Reuse a stable system prompt and keep requests inside the cache window.',
        savingUsd: inCost * 0.45
      });
    }

    /* 5. Single-day cost spike vs the daily median. */
    agg.days.forEach(function (d) {
      var dayCost = agg.byDay[d].cost;
      if (agg.medianDaily > 0 && dayCost > agg.medianDaily * 2.5 && dayCost > 5) {
        flags.push({
          id: 'cost-spike', severity: 'medium',
          title: 'Cost spike on ' + d + ': ' + formatUsd(dayCost),
          detail: 'That day cost ' + (dayCost / agg.medianDaily).toFixed(1) + 'x the median day (' + formatUsd(agg.medianDaily) + '). Check what shipped or looped that day before it repeats.',
          savingUsd: dayCost - agg.medianDaily
        });
      }
    });

    /* 6. Output-heavy spend: output tokens dominate a meaningful bill. */
    var priced = agg.inputCostShare + agg.outputCostShare;
    if (priced > 5 && agg.outputCostShare / priced > 0.6) {
      flags.push({
        id: 'output-heavy', severity: 'info',
        title: 'Output-heavy bill: ' + Math.round(agg.outputCostShare / priced * 100) + '% of priced spend is output tokens',
        detail: 'Long generations and reasoning tokens cost more per token than input. Shorter answers, smaller reasoning budgets, and structured outputs cut this directly.',
        savingUsd: agg.outputCostShare * 0.2
      });
    }

    /* 7. Unknown models with no price: cost is invisible. */
    var unknownNames = Object.keys(agg.unknownModels);
    if (unknownNames.length) {
      flags.push({
        id: 'unknown-model', severity: 'info',
        title: 'Unpriced models: ' + unknownNames.join(', '),
        detail: 'These models are not in the price table, so their spend shows as $0. Add their rates in the price table to see the real total.',
        savingUsd: 0
      });
    }

    var order = { high: 0, medium: 1, info: 2 };
    flags.sort(function (a, b) { return order[a.severity] - order[b.severity] || b.savingUsd - a.savingUsd; });
    return flags;
  }

  function formatUsd(n) {
    if (n === 0) return '$0.00';
    if (Math.abs(n) < 0.01) return '$' + n.toFixed(4);
    if (Math.abs(n) < 1000) return '$' + n.toFixed(2);
    return '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }

  function formatTokens(n) {
    if (n >= 1000000) return (n / 1000000).toFixed(2) + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
    return String(Math.round(n));
  }

  function projectMonth(agg, budgetUsd) {
    var days = agg.days.length || 1;
    var projected = agg.avgDaily * 30;
    return {
      daysSeen: days,
      avgDaily: agg.avgDaily,
      projected30: projected,
      budget: budgetUsd || 0,
      budgetUsedPct: budgetUsd ? Math.min(100, agg.totals.cost / budgetUsd * 100) : 0,
      projectedBudgetPct: budgetUsd ? projected / budgetUsd * 100 : 0
    };
  }

  function buildReport(agg, flags, opts) {
    opts = opts || {};
    var t = agg.totals;
    var proj = projectMonth(agg, opts.budgetUsd || 0);
    var lines = [];
    lines.push('# TokenMeter cost report');
    lines.push('');
    lines.push('Period: ' + agg.dateRange + ' (' + agg.days.length + ' days with usage). Generated locally by TokenMeter, data never left the machine.');
    lines.push('');
    lines.push('## Totals');
    lines.push('');
    lines.push('- Total spend: ' + formatUsd(t.cost));
    lines.push('- Input tokens: ' + formatTokens(t.input) + ' (' + t.input.toLocaleString('en-US') + ')');
    lines.push('- Output tokens: ' + formatTokens(t.output) + ' (' + t.output.toLocaleString('en-US') + ')');
    lines.push('- Requests: ' + t.requests.toLocaleString('en-US'));
    lines.push('- Average per day: ' + formatUsd(agg.avgDaily));
    lines.push('- Projected 30-day spend: ' + formatUsd(proj.projected30));
    if (opts.budgetUsd) lines.push('- Monthly budget: ' + formatUsd(opts.budgetUsd) + ' (' + proj.budgetUsedPct.toFixed(0) + '% used so far, ' + proj.projectedBudgetPct.toFixed(0) + '% projected)');
    lines.push('');
    lines.push('## Spend by model');
    lines.push('');
    lines.push('| Model | Spend | Input | Output | Requests |');
    lines.push('|---|---:|---:|---:|---:|');
    Object.keys(agg.byModel).sort(function (a, b) { return agg.byModel[b].cost - agg.byModel[a].cost; }).forEach(function (m) {
      var x = agg.byModel[m];
      lines.push('| ' + m + ' | ' + formatUsd(x.cost) + ' | ' + formatTokens(x.input) + ' | ' + formatTokens(x.output) + ' | ' + x.requests.toLocaleString('en-US') + ' |');
    });
    lines.push('');
    lines.push('## Spend by project');
    lines.push('');
    lines.push('| Project | Spend | Requests |');
    lines.push('|---|---:|---:|');
    Object.keys(agg.byProject).sort(function (a, b) { return agg.byProject[b].cost - agg.byProject[a].cost; }).forEach(function (p) {
      var x = agg.byProject[p];
      lines.push('| ' + p + ' | ' + formatUsd(x.cost) + ' | ' + x.requests.toLocaleString('en-US') + ' |');
    });
    lines.push('');
    lines.push('## Waste flags');
    lines.push('');
    if (!flags.length) lines.push('No waste flags. Nothing in this export looks like a retry storm, oversized context, or wrong-model usage.');
    flags.forEach(function (f) {
      lines.push('- [' + f.severity.toUpperCase() + '] ' + f.title + (f.savingUsd ? ' (potential saving ~' + formatUsd(f.savingUsd) + ')' : ''));
      lines.push('  ' + f.detail);
    });
    lines.push('');
    lines.push('Prices are editable defaults in TokenMeter (Dec 2026). Verify rates against your provider pricing page before quoting the numbers.');
    return lines.join('\n');
  }

  /* Deterministic demo dataset: 14 days, mixed providers, with a retry
     storm day, an oversized-context project, and a premium model doing
     small jobs, so every waste flag fires on the demo. */
  function generateSampleRows() {
    var rows = [];
    function add(date, model, project, key, input, output, cacheRead, cacheWrite, requests) {
      rows.push({ date: date, model: model, project: project, key: key, input: input, output: output, cacheRead: cacheRead, cacheWrite: cacheWrite, requests: requests });
    }
    var days = [];
    for (var d = 1; d <= 14; d++) days.push('2026-11-' + ('0' + d).slice(-2));
    days.forEach(function (date, i) {
      var n = i + 1;
      add(date, 'gpt-4o-mini', 'support-bot', 'key-1', 42000 + n * 1500, 9000 + n * 300, 30000, 2000, 180 + n * 4);
      add(date, 'claude-sonnet-4-5', 'code-review', 'key-2', 95000 + n * 2000, 22000 + n * 500, 60000, 5000, 60 + n);
      add(date, 'gemini-2.5-flash', 'rag-ingest', 'key-3', 820000, 4000, 0, 0, 12);
    });
    /* Retry storm: 2026-11-09, Opus retried 132 times with tiny outputs. */
    add('2026-11-09', 'claude-opus-4-5', 'deploy-agent', 'key-2', 132 * 18500, 132 * 96, 0, 0, 132);
    /* Premium model doing small jobs all fortnight. */
    days.forEach(function (date) {
      add(date, 'claude-opus-4-5', 'slack-summarizer', 'key-2', 2400, 180, 0, 0, 42);
    });
    return rows;
  }

  function sampleRowsToCSV(rows) {
    var lines = ['timestamp,model,project_id,api_key_id,input_tokens,output_tokens,cache_read_input_tokens,cache_creation_input_tokens,num_model_requests'];
    rows.forEach(function (r) {
      lines.push([r.date + 'T09:00:00Z', r.model, r.project, r.key, r.input, r.output, r.cacheRead, r.cacheWrite, r.requests].join(','));
    });
    return lines.join('\n');
  }

  return {
    defaultPricing: defaultPricing,
    priceFor: priceFor,
    parseCSV: parseCSV,
    parseInput: parseInput,
    normalizeRows: normalizeRows,
    costFor: costFor,
    computeAggregates: computeAggregates,
    detectWaste: detectWaste,
    formatUsd: formatUsd,
    formatTokens: formatTokens,
    projectMonth: projectMonth,
    buildReport: buildReport,
    generateSampleRows: generateSampleRows,
    sampleRowsToCSV: sampleRowsToCSV
  };
});
