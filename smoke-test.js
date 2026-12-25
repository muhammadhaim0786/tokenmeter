/* TokenMeter smoke test: run with `node smoke-test.js`. Exits non-zero on
   any failure. Covers parsing (OpenAI CSV, Anthropic CSV, JSONL), pricing
   math against hand-computed values, waste detection, and failure cases. */
'use strict';
var C = require('./core.js');
var fs = require('fs');

var passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('PASS  ' + name); }
  else { failed++; console.log('FAIL  ' + name + (detail ? '  -> ' + detail : '')); }
}
function approx(a, b, tol) { return Math.abs(a - b) <= (tol || 0.01); }

/* --- 1. Hand-computed pricing: 1M in + 1M out of GPT-4o-mini --- */
var mini = C.parseInput(
  'timestamp,model,project_id,input_tokens,output_tokens,num_model_requests\n' +
  '2026-11-20T10:00:00Z,gpt-4o-mini,bot,1000000,1000000,10'
);
check('mini CSV parses to 1 record', mini.records.length === 1, 'got ' + mini.records.length);
var aggMini = C.computeAggregates(mini.records, C.defaultPricing());
check('gpt-4o-mini 1M/1M costs $0.75', approx(aggMini.totals.cost, 0.75),
  'got ' + aggMini.totals.cost);
check('mini totals tokens correct', aggMini.totals.input === 1000000 && aggMini.totals.output === 1000000);

/* --- 2. Anthropic-style CSV with cache tokens --- */
var anth = C.parseInput(
  'date,model,api_key_id,input_tokens,output_tokens,cache_read_input_tokens,cache_creation_input_tokens\n' +
  '2026-11-20,claude-sonnet-4-5,key-9,1000000,100000,900000,50000\n'
);
check('anthropic CSV parses to 1 record', anth.records.length === 1);
var aggAnth = C.computeAggregates(anth.records, C.defaultPricing());
/* input: (1M - 900k) * $3 + 900k * $3 * 0.10 + 50k * $3 * 1.25 + 100k * $15
   = 0.30 + 0.27 + 0.1875 + 1.50 = $2.2575 */
check('sonnet with cache costs $2.2575', approx(aggAnth.totals.cost, 2.2575, 0.001),
  'got ' + aggAnth.totals.cost);

/* --- 3. JSONL input --- */
var jsonl = C.parseInput(
  '{"timestamp":"2026-11-21T08:00:00Z","model":"gpt-5","project":"x","prompt_tokens":2000000,"completion_tokens":500000,"requests":4}\n' +
  '{"timestamp":"2026-11-21T09:00:00Z","model":"gpt-5","project":"x","prompt_tokens":1000000,"completion_tokens":100000,"requests":2}\n'
);
check('JSONL parses to 2 records', jsonl.records.length === 2, 'got ' + jsonl.records.length);
var aggJson = C.computeAggregates(jsonl.records, C.defaultPricing());
/* input 3M * $1.25 = $3.75; output 600k * $10 = $6.00; total $9.75 */
check('gpt-5 JSONL costs $9.75', approx(aggJson.totals.cost, 9.75), 'got ' + aggJson.totals.cost);

/* --- 4. Provider-reported cost is respected --- */
var reported = C.parseInput(
  'date,model,input_tokens,output_tokens,cost_usd\n2026-11-22,gpt-4o,100,100,42.50\n'
);
var aggRep = C.computeAggregates(reported.records, C.defaultPricing());
check('provider cost_usd used as-is', approx(aggRep.totals.cost, 42.50), 'got ' + aggRep.totals.cost);

/* --- 5. Demo dataset: all expected waste flags fire --- */
var demoCsv = C.sampleRowsToCSV(C.generateSampleRows());
var demo = C.parseInput(demoCsv);
check('demo CSV parses', demo.records.length === 14 * 3 + 1 + 14,
  'got ' + demo.records.length + ' records');
var aggDemo = C.computeAggregates(demo.records, C.defaultPricing());
var flagsDemo = C.detectWaste(demo.records, aggDemo, C.defaultPricing());
var ids = flagsDemo.map(function (f) { return f.id; });
check('demo flags retry storm', ids.indexOf('retry-storm') !== -1, ids.join(','));
check('demo flags oversized context', ids.indexOf('oversized-context') !== -1, ids.join(','));
check('demo flags wrong model', ids.indexOf('wrong-model') !== -1, ids.join(','));
check('demo flags cost spike', ids.indexOf('cost-spike') !== -1, ids.join(','));
check('demo total spend is positive and sane', aggDemo.totals.cost > 20 && aggDemo.totals.cost < 200,
  'got ' + aggDemo.totals.cost);
check('demo has 14 days', aggDemo.days.length === 14, 'got ' + aggDemo.days.length);
var report = C.buildReport(aggDemo, flagsDemo, { budgetUsd: 50 });
check('report contains totals and flags', report.indexOf('Total spend') !== -1 && report.indexOf('retry') !== -1);
var proj = C.projectMonth(aggDemo, 50);
check('projection is positive', proj.projected30 > 0 && proj.budgetUsedPct > 0);

/* --- 6. Clean dataset: no false waste flags --- */
var clean = C.parseInput(
  'date,model,project,input_tokens,output_tokens,cache_read_input_tokens,num_model_requests\n' +
  '2026-11-20,gpt-4o-mini,bot,5000,2000,4000,10\n' +
  '2026-11-21,gpt-4o-mini,bot,5200,2100,4100,10\n' +
  '2026-11-22,gpt-4o-mini,bot,4800,1900,3900,10\n'
);
var aggClean = C.computeAggregates(clean.records, C.defaultPricing());
var flagsClean = C.detectWaste(clean.records, aggClean, C.defaultPricing());
check('clean data raises no flags', flagsClean.length === 0, flagsClean.map(function (f) { return f.id; }).join(','));

/* --- 7. Failure cases --- */
var garbage = C.parseInput('hello world this is not an export\njust some words\n');
check('garbage input yields 0 records', garbage.records.length === 0);
check('garbage input reports an error', garbage.errors.length > 0);
var empty = C.parseInput('');
check('empty input yields 0 records and an error', empty.records.length === 0 && empty.errors.length > 0);
var badJson = C.parseInput('{"model": "gpt-4o", broken');
check('broken JSON reports an error, no crash', badJson.records.length === 0 && badJson.errors.length > 0);
var unknown = C.parseInput(
  'date,model,input_tokens,output_tokens\n2026-11-20,some-future-model-99,1000000,1000000\n'
);
var aggUnknown = C.computeAggregates(unknown.records, C.defaultPricing());
check('unknown model costs $0 and is counted unpriced',
  aggUnknown.totals.cost === 0 && aggUnknown.totals.unpricedRows === 1);
var flagsUnknown = C.detectWaste(unknown.records, aggUnknown, C.defaultPricing());
check('unknown model raises unpriced flag', flagsUnknown.some(function (f) { return f.id === 'unknown-model'; }));

/* --- 8. Sample CSV file on disk matches the generator --- */
var onDisk = fs.readFileSync('./sample-data.csv', 'utf8').trim();
check('sample-data.csv matches generated demo CSV', onDisk === demoCsv,
  'disk bytes ' + onDisk.length + ' vs generated ' + demoCsv.length);

/* --- 9. Formatting helpers --- */
check('formatUsd', C.formatUsd(12.5) === '$12.50' && C.formatUsd(0) === '$0.00');
check('formatTokens', C.formatTokens(1500000) === '1.50M' && C.formatTokens(2500) === '2.5K');

console.log('\n' + passed + ' passed, ' + failed + ' failed.');
process.exit(failed ? 1 : 0);
