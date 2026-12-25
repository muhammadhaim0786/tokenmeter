/* TokenMeter UI: file/paste intake, KPI cards, charts, tables, waste flags,
   editable price table, and shareable report export. All data stays local. */
(function () {
  'use strict';
  var C = window.TokenMeterCore;
  var state = {
    records: [],
    pricing: C.defaultPricing(),
    budget: 0,
    errors: []
  };

  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function analyze() {
    var agg = C.computeAggregates(state.records, state.pricing);
    var flags = C.detectWaste(state.records, agg, state.pricing);
    var proj = C.projectMonth(agg, state.budget);
    render(agg, flags, proj);
    return { agg: agg, flags: flags };
  }

  function render(agg, flags, proj) {
    var t = agg.totals;
    var has = state.records.length > 0;
    $('emptyState').style.display = has ? 'none' : 'block';
    $('results').style.display = has ? 'block' : 'none';
    if (!has) return;

    $('kpiSpend').textContent = C.formatUsd(t.cost);
    $('kpiTokens').textContent = C.formatTokens(t.input + t.output);
    $('kpiRequests').textContent = t.requests.toLocaleString('en-US');
    $('kpiAvgDay').textContent = C.formatUsd(agg.avgDaily);
    $('kpiProjected').textContent = C.formatUsd(proj.projected30);
    $('kpiPeriod').textContent = agg.dateRange;
    $('kpiRows').textContent = t.rows.toLocaleString('en-US') + ' rows parsed';
    if (t.unpricedRows) {
      $('kpiRows').textContent += ' · ' + t.unpricedRows + ' unpriced (unknown model)';
    }

    var budgetWrap = $('budgetWrap');
    if (state.budget > 0) {
      budgetWrap.style.display = 'block';
      var pct = Math.min(100, proj.budgetUsedPct);
      $('budgetBar').style.width = pct + '%';
      $('budgetBar').className = 'bar-fill' + (proj.projectedBudgetPct > 100 ? ' over' : proj.projectedBudgetPct > 80 ? ' warm' : '');
      $('budgetText').textContent = C.formatUsd(t.cost) + ' of ' + C.formatUsd(state.budget) + ' used (' + proj.budgetUsedPct.toFixed(0) + '%) · projected ' + C.formatUsd(proj.projected30) + ' (' + proj.projectedBudgetPct.toFixed(0) + '% of budget)';
    } else {
      budgetWrap.style.display = 'none';
    }

    drawDailyChart(agg);
    renderTable('modelTable', agg.byModel, ['Model', 'Spend', 'Input', 'Output', 'Requests']);
    renderTable('projectTable', agg.byProject, ['Project', 'Spend', 'Input', 'Output', 'Requests']);
    renderFlags(flags);
    $('reportOut').value = C.buildReport(agg, flags, { budgetUsd: state.budget });
  }

  function renderTable(id, map, headers) {
    var el = $(id);
    var keys = Object.keys(map).sort(function (a, b) { return map[b].cost - map[a].cost; });
    if (!keys.length) { el.innerHTML = '<p class="muted">No data.</p>'; return; }
    var html = '<table><thead><tr>';
    headers.forEach(function (h, i) { html += '<th class="' + (i === 0 ? '' : 'num') + '">' + h + '</th>'; });
    html += '</tr></thead><tbody>';
    keys.forEach(function (k) {
      var x = map[k];
      html += '<tr><td>' + esc(k) + '</td><td class="num">' + C.formatUsd(x.cost) + '</td>'
        + '<td class="num">' + C.formatTokens(x.input) + '</td>'
        + '<td class="num">' + C.formatTokens(x.output) + '</td>'
        + '<td class="num">' + x.requests.toLocaleString('en-US') + '</td></tr>';
    });
    html += '</tbody></table>';
    el.innerHTML = html;
  }

  function renderFlags(flags) {
    var el = $('flagsList');
    var totalSaving = flags.reduce(function (s, f) { return s + (f.savingUsd || 0); }, 0);
    if (!flags.length) {
      el.innerHTML = '<div class="flag info"><div class="flag-title">No waste flags</div><div class="flag-detail">Nothing in this export looks like a retry storm, oversized context, or wrong-model usage.</div></div>';
      $('flagSummary').textContent = '';
      return;
    }
    $('flagSummary').textContent = flags.length + ' flag' + (flags.length > 1 ? 's' : '') + ' · potential saving ~' + C.formatUsd(totalSaving) + ' in this period';
    el.innerHTML = flags.map(function (f) {
      return '<div class="flag ' + f.severity + '"><div class="flag-title"><span class="sev">' + f.severity.toUpperCase() + '</span> ' + esc(f.title)
        + (f.savingUsd ? ' <span class="saving">~' + C.formatUsd(f.savingUsd) + ' at stake</span>' : '')
        + '</div><div class="flag-detail">' + esc(f.detail) + '</div></div>';
    }).join('');
  }

  function drawDailyChart(agg) {
    var canvas = $('dailyChart');
    var ctx = canvas.getContext('2d');
    var dpr = window.devicePixelRatio || 1;
    var w = canvas.clientWidth || 640;
    var h = 220;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.height = h + 'px';
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    var days = agg.days;
    if (!days.length) {
      ctx.fillStyle = '#8b93a7';
      ctx.font = '13px system-ui';
      ctx.fillText('No dated rows to chart.', 12, 30);
      return;
    }
    var max = Math.max.apply(null, days.map(function (d) { return agg.byDay[d].cost; }));
    if (max <= 0) max = 1;
    var padL = 8, padB = 22, padT = 14;
    var bw = (w - padL * 2) / days.length;
    var barW = Math.max(4, Math.min(34, bw * 0.62));
    days.forEach(function (d, i) {
      var v = agg.byDay[d].cost;
      var bh = (v / max) * (h - padT - padB);
      var x = padL + i * bw + (bw - barW) / 2;
      var y = h - padB - bh;
      var spike = agg.medianDaily > 0 && v > agg.medianDaily * 2.5 && v > 5;
      ctx.fillStyle = spike ? '#f87171' : '#5b8cff';
      ctx.beginPath();
      ctx.roundRect(x, y, barW, bh, [3, 3, 0, 0]);
      ctx.fill();
      if (bw > 34) {
        ctx.fillStyle = '#8b93a7';
        ctx.font = '10px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText(d.slice(5), x + barW / 2, h - 7);
      }
      if (bh > 16) {
        ctx.fillStyle = '#e8ecf3';
        ctx.font = '10px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText(C.formatUsd(v), x + barW / 2, y - 4);
      }
    });
    ctx.textAlign = 'left';
    ctx.fillStyle = '#8b93a7';
    ctx.font = '11px system-ui';
    ctx.fillText('Daily spend · red bars are spikes vs the median day', padL, 12);
  }

  function renderPriceTable() {
    var el = $('priceTable');
    var html = '<table><thead><tr><th>Model</th><th class="num">$ / 1M input</th><th class="num">$ / 1M output</th></tr></thead><tbody>';
    state.pricing.forEach(function (p, i) {
      html += '<tr><td>' + esc(p.label) + '</td>'
        + '<td class="num"><input type="number" min="0" step="0.01" value="' + p.input + '" data-i="' + i + '" data-f="input" aria-label="Input price for ' + esc(p.label) + '"></td>'
        + '<td class="num"><input type="number" min="0" step="0.01" value="' + p.output + '" data-i="' + i + '" data-f="output" aria-label="Output price for ' + esc(p.label) + '"></td></tr>';
    });
    html += '</tbody></table>';
    el.innerHTML = html;
    el.querySelectorAll('input').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var v = parseFloat(inp.value);
        if (isFinite(v) && v >= 0) state.pricing[+inp.dataset.i][inp.dataset.f] = v;
        if (state.records.length) analyze();
      });
    });
  }

  function loadText(text, sourceName) {
    var res = C.parseInput(text);
    state.errors = res.errors;
    if (res.records.length) {
      state.records = res.records;
      $('statusLine').textContent = res.records.length.toLocaleString('en-US') + ' usage rows loaded from ' + sourceName + '.';
      $('statusLine').className = 'status ok';
      if (res.errors.length) $('statusLine').textContent += ' ' + res.errors.join(' ');
      analyze();
    } else {
      $('statusLine').textContent = (res.errors[0] || 'Could not read that file.') + ' Try an OpenAI or Anthropic usage export (CSV/JSON), or paste JSONL.';
      $('statusLine').className = 'status err';
      $('emptyState').style.display = 'block';
      $('results').style.display = 'none';
    }
  }

  function loadDemo() {
    var csv = C.sampleRowsToCSV(C.generateSampleRows());
    loadText(csv, 'demo data');
    $('pasteBox').value = csv;
  }

  function download(name, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function init() {
    renderPriceTable();
    $('budgetInput').addEventListener('change', function () {
      state.budget = parseFloat($('budgetInput').value) || 0;
      if (state.records.length) analyze();
    });
    $('resetPrices').addEventListener('click', function () {
      state.pricing = C.defaultPricing();
      renderPriceTable();
      if (state.records.length) analyze();
    });
    $('demoBtn').addEventListener('click', loadDemo);
    $('clearBtn').addEventListener('click', function () {
      state.records = [];
      $('pasteBox').value = '';
      $('fileInput').value = '';
      $('statusLine').textContent = 'Cleared. Load an export to start again.';
      $('statusLine').className = 'status';
      $('emptyState').style.display = 'block';
      $('results').style.display = 'none';
    });
    $('analyzePaste').addEventListener('click', function () {
      loadText($('pasteBox').value, 'pasted text');
    });
    $('fileInput').addEventListener('change', function (e) {
      var f = e.target.files[0];
      if (!f) return;
      var r = new FileReader();
      r.onload = function () { loadText(String(r.result), f.name); };
      r.readAsText(f);
    });
    var dz = $('dropZone');
    ['dragenter', 'dragover'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('drag'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('drag'); });
    });
    dz.addEventListener('drop', function (e) {
      var f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      var r = new FileReader();
      r.onload = function () { loadText(String(r.result), f.name); };
      r.readAsText(f);
    });
    dz.addEventListener('click', function () { $('fileInput').click(); });
    $('copyReport').addEventListener('click', function () {
      var txt = $('reportOut').value;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(function () {
          $('copyReport').textContent = 'Copied';
          setTimeout(function () { $('copyReport').textContent = 'Copy report'; }, 1500);
        });
      } else {
        $('reportOut').select();
        document.execCommand('copy');
      }
    });
    $('downloadReport').addEventListener('click', function () {
      download('tokenmeter-report.md', $('reportOut').value, 'text/markdown');
    });
    $('downloadCsv').addEventListener('click', function () {
      var agg = C.computeAggregates(state.records, state.pricing);
      var lines = ['model,project,date,input_tokens,output_tokens,requests,cost_usd'];
      state.records.forEach(function (rec) {
        var c = C.costFor(rec, state.pricing);
        lines.push([rec.model, rec.project, rec.date || '', rec.input, rec.output, rec.requests, c.cost.toFixed(4)].join(','));
      });
      download('tokenmeter-costs.csv', lines.join('\n'), 'text/csv');
    });
    $('downloadSample').addEventListener('click', function () {
      download('sample-usage.csv', C.sampleRowsToCSV(C.generateSampleRows()), 'text/csv');
    });
    window.addEventListener('resize', function () {
      if (state.records.length) {
        var agg = C.computeAggregates(state.records, state.pricing);
        drawDailyChart(agg);
      }
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
