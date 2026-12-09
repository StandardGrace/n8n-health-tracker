const assert = require('node:assert');
const { DateTime } = require('luxon');
const { runCode, test, done } = require('../test-harness/run');
const F = 'food-manual-entry/prepare_manual_entry.js';
const prep = async (json) => (await runCode(F, { input: [{ json }] }))[0].json;

test('turns the date and time into a Toronto timestamp', async () => {
  const o = await prep({ 'What you had': ' 1 slice toast ', Date: '2026-12-09', Time: '10:00' });
  assert.deepStrictEqual(o, { ok: true, eatenAt: '2026-12-09T10:00:00-05:00', note: '1 slice toast', problemText: '' });
});

test('uses summer time in summer', async () => {
  const o = await prep({ 'What you had': 'iced tea', Date: '2026-07-01', Time: '23:30' });
  assert.strictEqual(o.eatenAt, '2026-07-01T23:30:00-04:00');
});

test('refuses a time more than 10 minutes in the future', async () => {
  const later = DateTime.now().setZone('America/Toronto').plus({ days: 1 });
  const o = await prep({ 'What you had': 'toast', Date: later.toFormat('yyyy-MM-dd'), Time: '10:00' });
  assert.strictEqual(o.ok, false);
  assert.strictEqual(o.eatenAt, null);
  assert.match(o.problemText, /is in the future/);
});

test('lists every problem with an empty form', async () => {
  const o = await prep({ 'What you had': '', Date: '', Time: '' });
  assert.strictEqual(o.ok, false);
  assert.match(o.problemText, /no description given; date not understood .*; time not understood/);
});

done();
