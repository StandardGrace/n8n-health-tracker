const assert = require('node:assert');
const { runCode, test, done } = require('../test-harness/run');

const row = { id: 61, taken_at: '2026-12-08T19:30:00.000Z', time_source: 'photo', notes: null, imageBase64: 'x' };
const parse = (resp, r = row) => runCode('bp-analyse-reading/parse_reading.js', {
  input: [{ json: resp }], nodes: { 'Encode image': [{ json: r }], 'Build Ollama request': [{ json: { model: 'test-model' } }] },
});
const read = (top, middle, bottom, readable = true) => ({ message: { content: JSON.stringify({ top, middle, bottom, readable }) } });

test('a clean reading is ok, with its category and a pre-filled fix link', async () => {
  const [o] = await parse(read(128, 84, 70));
  assert.strictEqual(o.json.status, 'ok');
  assert.match(o.json.discordText, /\*\*128\/84\*\* · pulse 70 · Normal/);
  assert.match(o.json.discordText, /bp-fix\?Reading=61&Systolic=128&Diastolic=84&Pulse=70/);
});

test('out-of-range numbers are flagged for checking', async () => {
  const [o] = await parse(read(128, 30, 70));
  assert.strictEqual(o.json.status, 'check');
  assert.match(o.json.notes, /Diastolic missing or out of range/);
});

test('an unreadable photo fails, keeps the upload time note, and leaves the link blank', async () => {
  const [o] = await parse({ error: { message: 'Failed to load image' } }, { ...row, time_source: 'upload', notes: 'No date in photo; used upload time' });
  assert.strictEqual(o.json.status, 'failed');
  assert.match(o.json.notes, /Failed to load image; No date in photo; used upload time/);
  assert.match(o.json.discordText, /Systolic=&Diastolic=&Pulse=>/);
});

test('the prompt never mentions blood pressure', async () => {
  const [o] = await runCode('bp-analyse-reading/build_request.js', { input: [{ json: row }] });
  assert.doesNotMatch(o.json.body.messages[0].content, /blood|pressure|systolic|diastolic/i);
});

done();
