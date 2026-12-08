const assert = require('node:assert');
const { runCode, test, done } = require('../test-harness/run');
const F = 'food-fix-entry/read_fix.js';

test('reads the entry number and description', async () => {
  const [o] = await runCode(F, { input: [{ json: { Entry: '12', 'What it actually was': " shepherd's pie " } }] });
  assert.deepStrictEqual(o.json, { id: 12, text: "shepherd's pie" });
});

test('refuses a missing entry number', async () => {
  await assert.rejects(runCode(F, { input: [{ json: { Entry: '', 'What it actually was': 'tea' } }] }), /entry number/);
});

done();
