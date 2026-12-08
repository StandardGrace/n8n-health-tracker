const assert = require('node:assert');
const { runCode, test, done } = require('../test-harness/run');
const apply = (fix, row) => runCode('bp-fix-reading/apply_fix.js', { input: [{ json: row }], nodes: { 'Read fix': [{ json: fix }] } });
const row = { id: 61, taken_at: '2026-12-08T19:30:00.000Z', systolic: 128, diastolic: 80, pulse: 70,
  notes: 'Model said the display was hard to read; No date in photo; used upload time' };

test('a correction is saved as ok and records what the model read', async () => {
  const [o] = await apply({ id: 61, systolic: 128, diastolic: 88, pulse: 70 }, row);
  assert.strictEqual(o.json.status, 'ok');
  assert.strictEqual(o.json.notes, 'Corrected by hand (model read 128/80, pulse 70); No date in photo; used upload time');
  assert.match(o.json.discordText, /corrected\n\*\*128\/88\*\* · pulse 70 · High normal/);
});

test('an impossible correction is kept but flagged', async () => {
  const [o] = await apply({ id: 61, systolic: 80, diastolic: 120, pulse: 70 }, row);
  assert.strictEqual(o.json.status, 'check');
});

test('an unknown reading number stops with a clear error', async () => {
  await assert.rejects(apply({ id: 999, systolic: 120, diastolic: 80, pulse: 60 }, {}), /#999 was not found/);
});

done();
