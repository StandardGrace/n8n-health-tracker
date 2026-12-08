const assert = require('node:assert');
const { runCode, fixture, test, done } = require('../test-harness/run');

test('splits an upload into one item per photo, oldest first', async () => {
  const out = await runCode('bp-photo-to-readings/normalize_upload.js', {
    input: [{ json: {}, binary: { Photos_0: { buffer: fixture('photo-with-gps.jpg') }, Photos_1: { buffer: fixture('photo-date-only.jpg') } } }],
  });
  assert.strictEqual(out.length, 2);
  assert.ok(out[0].json.takenAt < out[1].json.takenAt);
  assert.match(out[0].json.photoContainerPath, /\.jpg$/); // JPEG: Ollama can't read WebP
});

const sort = (uploads, existing) => runCode('bp-photo-to-readings/sort_uploads.js', {
  nodes: { 'Normalize upload': uploads.map((json) => ({ json, binary: {} })), 'Load existing readings': existing.map((json) => ({ json })) },
});
const up = (hash, at, src = 'photo') => ({ photoHash: hash, takenAt: at, timeSource: src });

test('catches the same file, the same photo time, and a repeat within one upload', async () => {
  const out = await sort(
    [up('h1', '2026-12-08T07:00:00-05:00'), up('h2', '2026-12-08T07:03:00-05:00'), up('h3', '2026-12-08T07:06:00-05:00'), up('h3', '2026-12-08T07:06:00-05:00')],
    [{ id: 40, photo_hash: 'h1', taken_at: '2026-12-01T12:00:00Z', time_source: 'photo' },
     { id: 41, photo_hash: null, taken_at: '2026-12-08T12:03:00.000Z', time_source: 'photo' }],
  );
  assert.deepStrictEqual(out.map((o) => o.json.duplicateOf), ['reading #40', 'reading #41', null, 'another photo in this same upload']);
});

test('upload-time readings are only matched by fingerprint', async () => {
  const out = await sort([up('new', '2026-12-08T07:03:00-05:00', 'upload')],
    [{ id: 41, photo_hash: null, taken_at: '2026-12-08T12:03:00.000Z', time_source: 'upload' }]);
  assert.strictEqual(out[0].json.duplicateOf, null);
});

done();
