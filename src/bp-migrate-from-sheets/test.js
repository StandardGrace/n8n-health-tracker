const assert = require('node:assert');
const { runCode, test, done } = require('../test-harness/run');

test('maps sheet rows to bp_readings rows', async () => {
  const rows = [
    { Timestamp: '2026-11-12T23:15:25-05:00', Systolic: '126', Diastolic: '88', Pulse: 66, Status: 'OK', Photo: 'x.webp', Notes: 'OCR 80, reality 88' },
    { Timestamp: '2026-11-14T08:00:00-05:00', Systolic: '', Diastolic: '', Pulse: '', Status: 'CHECK', Notes: 'No date in photo; used upload time' },
    { Timestamp: '' },
  ];
  const out = await runCode('bp-migrate-from-sheets/map_rows.js', { input: rows.map((json) => ({ json })) });
  assert.strictEqual(out.length, 2);
  assert.deepStrictEqual(out[0].json, { taken_at: '2026-11-12T23:15:25-05:00', time_source: 'photo', systolic: 126, diastolic: 88, pulse: 66, status: 'ok', notes: 'OCR 80, reality 88', photo_path: 'x.webp' });
  assert.strictEqual(out[1].json.time_source, 'upload');
  assert.strictEqual(out[1].json.status, 'check');
  assert.strictEqual(out[1].json.systolic, null);
});

test('refuses to run against a table that already has readings', async () => {
  await assert.rejects(runCode('bp-migrate-from-sheets/stop_if_not_empty.js', { input: [{ json: { n: 58 } }] }), /already has 58/);
});

done();
