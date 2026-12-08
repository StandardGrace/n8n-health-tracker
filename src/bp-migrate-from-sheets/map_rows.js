// Turns each sheet row into a bp_readings row.
const toInt = (v) => {
  const s = String(v ?? '').trim();
  return /^\d+$/.test(s) ? Number(s) : null;
};

const out = [];
let skipped = 0;
for (const item of $input.all()) {
  const r = item.json;
  const ts = String(r.Timestamp || '').trim();
  if (!ts || !DateTime.fromISO(ts, { setZone: true }).isValid) { skipped++; continue; }
  const notes = String(r.Notes || '').trim();
  out.push({
    json: {
      taken_at: ts,
      // The BP workflow wrote "...used upload time" in Notes when the photo had no date.
      time_source: /used upload time/i.test(notes) ? 'upload' : 'photo',
      systolic: toInt(r.Systolic),
      diastolic: toInt(r.Diastolic),
      pulse: toInt(r.Pulse),
      status: String(r.Status || '').trim().toUpperCase() === 'OK' ? 'ok' : 'check',
      notes: notes || null,
      photo_path: String(r.Photo || '').trim() || null,
    },
  });
}
if (!out.length) throw new Error('No readings found in the sheet.');
if (skipped) console.log(`Skipped ${skipped} row(s) with no valid timestamp.`);
return out;
