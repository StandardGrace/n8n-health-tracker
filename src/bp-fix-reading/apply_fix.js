// Checks the corrected numbers and builds the update plus a Discord confirmation.
const TZ = 'America/Toronto';
// WHO/ISH classification. When systolic and diastolic fall in different
// bands, the higher band wins. (The database has the same rule as bp_category().)
function whoCategory(sys, dia) {
  const names = ['Optimal', 'Normal', 'High normal',
    'Mild hypertension', 'Moderate hypertension', 'Severe hypertension'];
  const sysBand = sys < 120 ? 0 : sys < 130 ? 1 : sys < 140 ? 2 : sys < 160 ? 3 : sys < 180 ? 4 : 5;
  const diaBand = dia < 80 ? 0 : dia < 85 ? 1 : dia < 90 ? 2 : dia < 100 ? 3 : dia < 110 ? 4 : 5;
  return names[Math.max(sysBand, diaBand)];
}
// The UA-651's own measurement limits.
function rangeProblems(sys, dia, pul) {
  const p = [];
  if (sys === null || sys < 60 || sys > 279) p.push('Systolic missing or out of range');
  if (dia === null || dia < 40 || dia > 200) p.push('Diastolic missing or out of range');
  if (pul === null || pul < 40 || pul > 180) p.push('Pulse missing or out of range');
  if (sys !== null && dia !== null && sys <= dia) p.push('Systolic is not higher than diastolic');
  return p;
}

const fix = $('Read fix').first().json;
const row = $input.first().json;
if (!row || !row.id) throw new Error(`Reading #${fix.id} was not found.`);

const { systolic: sys, diastolic: dia, pulse: pul } = fix;
const problems = rangeProblems(sys, dia, pul);
const status = problems.length ? 'check' : 'ok';

const was = `${row.systolic ?? '?'}/${row.diastolic ?? '?'}, pulse ${row.pulse ?? '?'}`;
// Earlier notes from the model are about a reading that's now been replaced, so
// keep only the upload time note and record the correction.
const timeNote = String(row.notes || '').split('; ').filter((n) => /photo date|no date in photo|upload time|camera clock/i.test(n));
const notes = [...problems, `Corrected by hand (model read ${was})`, ...timeNote].join('; ');

let taken = DateTime.fromISO(String(row.taken_at));
if (!taken.isValid) taken = DateTime.fromJSDate(new Date(row.taken_at));
const timeLabel = taken.setZone(TZ).toFormat('ccc d LLL, HH:mm');
const discordText = status === 'ok'
  ? `✅ Reading #${row.id} · ${timeLabel} corrected\n**${sys}/${dia}** · pulse ${pul} · ${whoCategory(sys, dia)}\n(was ${was})`
  : `⚠️ Reading #${row.id} · ${timeLabel} saved but still needs checking: ${problems.join('; ')}`;

return [{ json: { id: row.id, systolic: sys, diastolic: dia, pulse: pul, status, notes, discordText } }];
