// Reads the mySugr CSV and keeps only the time and glucose value of each reading.
// Rows without a glucose value (notes, other entry types) are ignored.

// Column names in the mySugr export
const COL_DATE = 'Date';
const COL_TIME = 'Time';
const COL_GLUCOSE = 'Blood Sugar Measurement (mmol/L)';
const COL_TZ = 'Timezone';
const DEFAULT_TZ = 'America/Toronto';

// Small CSV reader: handles quoted fields, commas inside quotes and "" escapes.
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

const input = $input.first();
const key = Object.keys(input.binary || {})[0];
if (!key) throw new Error('No CSV file was uploaded.');
let text = (await this.helpers.getBinaryDataBuffer(0, key)).toString('utf8');
text = text.replace(/^﻿/, ''); // byte-order mark

const table = parseCsv(text);
if (table.length < 2) throw new Error('The CSV has no data rows.');
const header = table[0].map((h) => h.trim());
const idx = (name) => header.indexOf(name);
const iDate = idx(COL_DATE), iTime = idx(COL_TIME), iGlu = idx(COL_GLUCOSE), iTz = idx(COL_TZ);
if (iDate < 0 || iTime < 0 || iGlu < 0) {
  throw new Error(`This doesn't look like a mySugr export: missing ${[iDate < 0 && COL_DATE, iTime < 0 && COL_TIME, iGlu < 0 && COL_GLUCOSE].filter(Boolean).join(', ')}.`);
}

const FORMATS = ['MMM d, yyyy h:mm:ss a', 'MMM d, yyyy H:mm:ss', 'd MMM yyyy H:mm:ss', 'd MMM yyyy h:mm:ss a', 'yyyy-MM-dd H:mm:ss'];
const seen = new Set();
const out = [];
let unreadable = 0;
for (const r of table.slice(1)) {
  const raw = String(r[iGlu] ?? '').trim().replace(',', '.');
  if (!raw) continue; // not a glucose entry
  const mmol = Number(raw);
  const clean = (s) => String(s ?? '').replace(/[  ]/g, ' ').trim();
  const time = clean(r[iTime]).replace(/a\.\s?m\./i, 'AM').replace(/p\.\s?m\./i, 'PM');
  const tz = iTz >= 0 && clean(r[iTz]) ? clean(r[iTz]).replace(/^GMT/i, 'UTC') : DEFAULT_TZ;
  let dt = null;
  for (const f of FORMATS) {
    const d = DateTime.fromFormat(`${clean(r[iDate])} ${time}`, f, { zone: tz, locale: 'en' });
    if (d.isValid) { dt = d; break; }
  }
  if (!dt || !Number.isFinite(mmol) || mmol <= 0 || mmol >= 40) { unreadable++; continue; }
  const at = dt.toUTC().toISO({ suppressMilliseconds: true });
  if (seen.has(at)) continue; // same reading listed twice in the file
  seen.add(at);
  out.push({ json: { measured_at: at, mmol_l: Math.round(mmol * 10) / 10, unreadable } });
}
if (!out.length) throw new Error(`No glucose readings found in the file${unreadable ? ` (${unreadable} row(s) could not be read)` : ''}.`);
// Every item carries the final unreadable count, for the summary.
for (const o of out) o.json.unreadable = unreadable;
out.sort((a, b) => a.json.measured_at.localeCompare(b.json.measured_at));
return out;
