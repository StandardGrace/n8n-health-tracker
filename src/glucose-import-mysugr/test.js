const assert = require('node:assert');
const { runCode, fixture, test, done } = require('../test-harness/run');

const readCsv = () => runCode('glucose-import-mysugr/read_csv.js', { input: [{ json: {}, binary: { CSV_file: { buffer: fixture('sample-mysugr.csv') } } }] });

test('keeps only glucose rows, with correct times across summer and winter', async () => {
  const out = await readCsv();
  assert.deepStrictEqual(out.map((o) => [o.json.measured_at, o.json.mmol_l]), [
    ['2026-01-02T14:15:00Z', 8.4],
    ['2026-01-04T03:46:01Z', 7.2],   // 10:46 pm EST on Jan 3
    ['2026-07-05T12:02:16Z', 5.4],   // 8:02 am EDT
    ['2026-07-05T23:43:54Z', 6.1],
  ]);
});

test('finds only readings not already saved, and summarises', async () => {
  const csv = await readCsv();
  const fresh = await runCode('glucose-import-mysugr/find_new.js', {
    nodes: { 'Read CSV': csv, 'Load existing readings': [{ json: { measured_at: '2026-01-02T14:15:00.000Z' } }, { json: { measured_at: '2026-01-04T03:46:01.000Z' } }] },
  });
  assert.strictEqual(fresh.length, 2);
  const [s] = await runCode('glucose-import-mysugr/build_summary.js', { nodes: { 'Read CSV': csv, 'Find new readings': fresh } });
  assert.match(s.json.discordText, /4 readings in file/);
  assert.match(s.json.discordText, /\*\*2 new\*\*, 2 already recorded/);
});

test('nothing new gives a single "none" item', async () => {
  const csv = await readCsv();
  const out = await runCode('glucose-import-mysugr/find_new.js', {
    nodes: { 'Read CSV': csv, 'Load existing readings': csv.map((c) => ({ json: { measured_at: c.json.measured_at } })) },
  });
  assert.deepStrictEqual(out, [{ json: { none: true } }]);
});

test('refuses a file that is not a mySugr export', async () => {
  await assert.rejects(runCode('glucose-import-mysugr/read_csv.js', { input: [{ json: {}, binary: { f: { buffer: Buffer.from('a,b\n1,2\n') } } }] }), /mySugr export/);
});

done();
