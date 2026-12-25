/* DOM smoke test: runs app.js against a minimal DOM stub in Node and
   drives the demo-data flow end to end. Run: node tools/dom-smoke-test.js
   Exits non-zero on any failure. */
'use strict';
var fs = require('fs');
var path = require('path');
var C = require('../core.js');

var passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('PASS  ' + name); }
  else { failed++; console.log('FAIL  ' + name + (detail ? '  -> ' + detail : '')); }
}

function makeCtx() {
  return {
    scale: function () {}, clearRect: function () {}, fillRect: function () {},
    beginPath: function () {}, roundRect: function () {}, fill: function () {},
    fillText: function () {}, set fillStyle(v) {}, set font(v) {}, set textAlign(v) {}
  };
}

function makeEl(id) {
  var el = {
    id: id,
    style: {},
    textContent: '',
    innerHTML: '',
    value: '',
    clientWidth: 640,
    classList: { add: function () {}, remove: function () {} },
    _handlers: {},
    addEventListener: function (ev, fn) { (el._handlers[ev] = el._handlers[ev] || []).push(fn); },
    click: function () { (el._handlers.click || []).forEach(function (fn) { fn({ preventDefault: function () {}, target: el }); }); },
    querySelectorAll: function () { return []; },
    getContext: function () { return makeCtx(); },
    appendChild: function () {}, remove: function () {}, select: function () {}
  };
  return el;
}

var elements = {};
function getEl(id) {
  if (!elements[id]) elements[id] = makeEl(id);
  return elements[id];
}

var domReady = null;
var stubWindow = {
  TokenMeterCore: C,
  devicePixelRatio: 1,
  addEventListener: function () {}
};
var stubDocument = {
  getElementById: getEl,
  createElement: function () { return makeEl('created'); },
  addEventListener: function (ev, fn) { if (ev === 'DOMContentLoaded') domReady = fn; },
  querySelectorAll: function () { return []; },
  execCommand: function () { return true; },
  body: makeEl('body')
};
var stubNavigator = {};
function StubBlob() {}
var stubURL = { createObjectURL: function () { return 'blob:x'; }, revokeObjectURL: function () {} };
function StubFileReader() {}

/* Load app.js in this stubbed environment. */
var appSrc = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
var runApp = new Function('window', 'document', 'navigator', 'Blob', 'URL', 'FileReader', appSrc);
runApp(stubWindow, stubDocument, stubNavigator, StubBlob, stubURL, StubFileReader);

check('DOMContentLoaded handler registered', typeof domReady === 'function');
domReady();

/* Drive the demo flow: click "Load demo data". */
getEl('demoBtn').click();

check('results section shown after demo load', getEl('results').style.display === 'block',
  'display=' + getEl('results').style.display);
check('empty state hidden after demo load', getEl('emptyState').style.display === 'none');
check('KPI total spend is $24.54', getEl('kpiSpend').textContent === '$24.54',
  'got ' + getEl('kpiSpend').textContent);
check('KPI requests is 4,773', getEl('kpiRequests').textContent === '4,773',
  'got ' + getEl('kpiRequests').textContent);
check('KPI projected 30d is $52.59', getEl('kpiProjected').textContent === '$52.59',
  'got ' + getEl('kpiProjected').textContent);
check('model table rendered', getEl('modelTable').innerHTML.indexOf('claude-opus') !== -1);
check('project table rendered', getEl('projectTable').innerHTML.indexOf('deploy-agent') !== -1);
check('waste flags rendered', getEl('flagsList').innerHTML.indexOf('retry storm') !== -1);
check('flag summary mentions saving', getEl('flagSummary').textContent.indexOf('potential saving') !== -1,
  'got ' + getEl('flagSummary').textContent);
check('report contains retry flag', getEl('reportOut').value.indexOf('retry') !== -1);
check('status line reports row count', getEl('statusLine').textContent.indexOf('57 usage rows') !== -1,
  'got ' + getEl('statusLine').textContent);

/* Budget flow: set $50 and confirm the bar appears. */
getEl('budgetInput').value = '50';
(getEl('budgetInput')._handlers.change || []).forEach(function (fn) { fn(); });
check('budget bar shown', getEl('budgetWrap').style.display === 'block');
check('budget text mentions $50.00', getEl('budgetText').textContent.indexOf('$50.00') !== -1,
  'got ' + getEl('budgetText').textContent);

/* Failure path: paste garbage, expect an error status and no results. */
getEl('pasteBox').value = 'hello world this is not an export';
getEl('analyzePaste').click();
check('garbage paste shows error status', getEl('statusLine').className === 'status err',
  'class=' + getEl('statusLine').className);

/* Clear flow restores the empty state. */
getEl('clearBtn').click();
check('clear restores empty state', getEl('emptyState').style.display === 'block'
  && getEl('results').style.display === 'none');

console.log('\n' + passed + ' passed, ' + failed + ' failed.');
process.exit(failed ? 1 : 0);
