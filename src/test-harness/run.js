// A tiny stand-in for n8n's Code node, so the node scripts can be tested offline.
//
//   const out = await runCode('food-analyse-entry/parse_and_check.js', {
//     input: [{ json: {...}, binary: { data: { buffer: Buffer } } }],   // what $input sees
//     nodes: { 'Encode image': [{ json: {...} }] },                     // what $('Node name') sees
//     replace: { 'const HOME_LAT = null;': 'const HOME_LAT = 45.42;' }, // edit settings for a test
//   });
//
// Supports $input.first()/all(), $('Name').first()/all(), DateTime (Luxon) and
// this.helpers.getBinaryDataBuffer(), which is all these scripts use.
const fs = require('fs');
const path = require('path');
const { DateTime } = require('luxon');

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

async function runCode(file, { input = [], nodes = {}, replace = {} } = {}) {
  let src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  for (const [from, to] of Object.entries(replace)) {
    if (!src.includes(from)) throw new Error(`replace target not found in ${file}: ${from}`);
    src = src.replace(from, to);
  }
  const wrap = (items) => ({ first: () => items[0], all: () => items });
  const $input = wrap(input);
  const $ = (name) => {
    if (!(name in nodes)) throw new Error(`test didn't provide node "${name}"`);
    return wrap(nodes[name]);
  };
  const helpers = {
    async getBinaryDataBuffer(index, key) {
      const bin = input[index] && input[index].binary && input[index].binary[key];
      if (!bin || !bin.buffer) throw new Error(`no binary "${key}" on input item ${index}`);
      return bin.buffer;
    },
  };
  const fn = new AsyncFunction('$input', '$', 'DateTime', src);
  return fn.call({ helpers }, $input, $, DateTime);
}

const fixture = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name));

module.exports = { runCode, fixture };

// Minimal test runner: test('name', async () => {...}); then await done();
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }
async function done() {
  let failed = 0;
  for (const t of tests) {
    try { await t.fn(); console.log(`  ok    ${t.name}`); }
    catch (e) { failed++; console.log(`  FAIL  ${t.name}\n        ${e.message}`); }
  }
  console.log(failed ? `${failed} of ${tests.length} failed` : `all ${tests.length} passed`);
  if (failed) process.exitCode = 1;
}
module.exports.test = test;
module.exports.done = done;
