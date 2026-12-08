// Marks each photo as new or a duplicate: the same file as an earlier reading,
// the same "date taken" to the second, or the same photo twice in this upload.
const existing = $('Load existing readings').all().map((i) => i.json).filter((r) => r && r.id);
const seen = new Set();
return $('Normalize upload').all().map((u) => {
  const j = u.json;
  let duplicateOf = null;
  const match = existing.find((r) =>
    (r.photo_hash && r.photo_hash === j.photoHash) ||
    (j.timeSource === 'photo' && r.time_source === 'photo' && Date.parse(r.taken_at) === Date.parse(j.takenAt)));
  if (match) duplicateOf = `reading #${match.id}`;
  else if (seen.has(j.photoHash)) duplicateOf = 'another photo in this same upload';
  seen.add(j.photoHash);
  return { json: { ...j, duplicateOf }, binary: u.binary };
});
