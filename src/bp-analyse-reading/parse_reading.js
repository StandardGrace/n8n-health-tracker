// Reads the model's answer, checks it, decides ok / check / failed, and
// writes the Discord message (with a fix link that has the numbers filled in).

// ===== Settings you may want to change =====
const TZ = 'America/Toronto';
const FIX_FORM_URL = 'http://your-server:5678/form/bp-fix';   // production URL of "BP - fix reading"
// ===========================================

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

const row = $('Encode image').first().json;
const model = $('Build Ollama request').first().json.model;
const resp = $input.first().json || {};
const toInt = (v) => (v !== null && v !== undefined && v !== '' && Number.isInteger(Number(v)) ? Number(v) : null);

const problems = [];
let parsed = null;
if (!row.imageBase64) {
  problems.push('Photo could not be loaded');
} else {
  const raw = resp.message && typeof resp.message.content === 'string' ? resp.message.content : '';
  if (!raw) {
    problems.push(resp.error ? `Model request failed: ${String(resp.error.message || resp.error)}` : 'No answer from model');
  } else {
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      const m = raw.match(/\{[\s\S]*\}/);
      if (m) { try { parsed = JSON.parse(m[0]); } catch (e2) { /* handled below */ } }
      if (!parsed) problems.push('Model answer was not valid JSON');
    }
  }
}

const sys = parsed ? toInt(parsed.top) : null;
const dia = parsed ? toInt(parsed.middle) : null;
const pul = parsed ? toInt(parsed.bottom) : null;
if (parsed) {
  if (parsed.readable === false) problems.push('Model said the display was hard to read');
  problems.push(...rangeProblems(sys, dia, pul));
}
const status = !parsed ? 'failed' : problems.length ? 'check' : 'ok';

// Keep the time note written at upload (e.g. "No date in photo; used upload time").
const uploadNote = String(row.notes || '').trim();
const notes = [...problems, uploadNote].filter(Boolean).join('; ') || null;

let taken = DateTime.fromISO(String(row.taken_at));
if (!taken.isValid) taken = DateTime.fromJSDate(new Date(row.taken_at));
const timeLabel = taken.setZone(TZ).toFormat('ccc d LLL, HH:mm');
const timeExtra = row.time_source === 'upload' ? ' (upload time; the photo had no date)' : '';
const q = (v) => (v === null ? '' : String(v));
const fixLink = `${FIX_FORM_URL}?Reading=${row.id}&Systolic=${q(sys)}&Diastolic=${q(dia)}&Pulse=${q(pul)}`;

const sections = [];
if (status === 'check') sections.push(`⚠️ Check: ${problems.join('; ')}`);
if (status === 'failed') sections.push(`❌ Couldn't read this one: ${problems.join('; ')}`);
const reading = status === 'failed'
  ? 'No numbers read. Enter them with the link below.'
  : `**${sys ?? '?'}/${dia ?? '?'}** · pulse ${pul ?? '?'}${status === 'ok' ? ` · ${whoCategory(sys, dia)}` : ''}`;
sections.push([`🩺 Reading #${row.id} · ${timeLabel}${timeExtra}`, reading].join('\n'));
sections.push(`✏️ Wrong? Fix it: <${fixLink}>`);

return [{
  json: {
    id: row.id,
    systolic: sys,
    diastolic: dia,
    pulse: pul,
    status,
    notes,
    model,
    discordText: sections.join('\n\n'),
  },
}];
