const assert = require('node:assert');
const { runCode, fixture, test, done } = require('../test-harness/run');
const F = 'food-photo-to-log/prepare_entry.js';
const upload = (file, notes) => ({ json: notes === undefined ? {} : { Notes: notes }, binary: { Photo: { buffer: fixture(file) } } });

test('reads date and GPS location from the photo', async () => {
  const [o] = await runCode(F, { input: [upload('photo-with-gps.jpg', '  tea  ')] });
  assert.strictEqual(o.json.timeSource, 'photo');
  assert.strictEqual(o.json.eatenAt, '2026-12-08T12:30:00-05:00');
  assert.strictEqual(o.json.latitude, 45.4236);
  assert.strictEqual(o.json.longitude, -75.7009);
  assert.strictEqual(o.json.note, 'tea');
});

test('falls back to the upload time with no EXIF, and no location', async () => {
  const [o] = await runCode(F, { input: [upload('photo-no-exif.jpg')] });
  assert.strictEqual(o.json.timeSource, 'upload');
  assert.match(o.json.timeNote, /used upload time/);
  assert.strictEqual(o.json.latitude, null);
  assert.strictEqual(o.json.note, '');
});

test('the same file always gets the same fingerprint, different files differ', async () => {
  const [a] = await runCode(F, { input: [upload('photo-with-gps.jpg')] });
  const [b] = await runCode(F, { input: [upload('photo-with-gps.jpg')] });
  const [c] = await runCode(F, { input: [upload('photo-no-exif.jpg')] });
  assert.strictEqual(a.json.photoHash, b.json.photoHash);
  assert.notStrictEqual(a.json.photoHash, c.json.photoHash);
});

test('keeps the photo for the next steps', async () => {
  const [o] = await runCode(F, { input: [upload('photo-with-gps.jpg')] });
  assert.ok(o.binary.photo);
  assert.match(o.json.photoContainerPath, /^\/home\/node\/\.n8n-files\/food-log\/photos\/2026-12-08_123000_\w{4}\.jpg$/);
});

done();
