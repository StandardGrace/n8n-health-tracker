const assert = require('node:assert');
const { runCode, test, done } = require('../test-harness/run');
const check = (v) => runCode('weight-log-entry/check_weight.js', { input: [{ json: { 'Weight (lb)': v } }] }).then((o) => o[0].json);

test('accepts pounds, with a comma or a point, and converts to kg', async () => {
  for (const v of ['212.4', '212,4']) {
    const o = await check(v);
    assert.strictEqual(o.valid, true);
    assert.strictEqual(o.weight_lb, 212.4);
    assert.strictEqual(o.kg, 96.3);
  }
});

test('refuses blanks and typos', async () => {
  for (const v of ['', '21', '2124', 'abc']) assert.strictEqual((await check(v)).valid, false, v);
});

done();
