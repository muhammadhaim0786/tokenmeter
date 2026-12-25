/* Regenerates sample-data.csv from the same deterministic generator the
   demo button uses (core.js). Run: node tools/make-sample-csv.js */
'use strict';
var C = require('../core.js');
var fs = require('fs');
var path = require('path');
var csv = C.sampleRowsToCSV(C.generateSampleRows());
fs.writeFileSync(path.join(__dirname, '..', 'sample-data.csv'), csv + '\n');
console.log('wrote sample-data.csv (' + csv.split('\n').length + ' lines)');
