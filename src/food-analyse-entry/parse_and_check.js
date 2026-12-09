// Reads the model's answer, adds up the totals, decides ok / check / failed,
// and writes the Discord message.

// ===== Settings you may want to change =====
const TZ = 'America/Toronto';
const FIX_FORM_URL = 'http://your-server:5678/form/food-fix';  // production URL of "Food - fix entry"
// ===========================================

const row = $('Encode image').first().json;
const model = $('Build Ollama request').first().json.model;
const resp = $input.first().json || {};
const note = (row.user_note || '').trim();
const isUpdate = !!row.food_name;  // it had results before, so this run is a fix

const problems = [];
let parsed = null;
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
if (row.photo_path && !row.imageBase64) problems.push('Photo could not be loaded');

const NUTRIENTS = ['calories_kcal', 'carbs_g', 'fibre_g', 'sugars_g', 'protein_g',
  'fat_g', 'sat_fat_g', 'cholesterol_mg', 'sodium_mg'];
const WHOLE = new Set(['calories_kcal', 'cholesterol_mg', 'sodium_mg']); // whole-number columns
const toNum = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const round = (k, v) => (v === null ? null : WHOLE.has(k) ? Math.round(v) : Math.round(v * 10) / 10);

let eaten = DateTime.fromISO(String(row.eaten_at));
if (!eaten.isValid) eaten = DateTime.fromJSDate(new Date(row.eaten_at));
const timeLabel = eaten.setZone(TZ).toFormat('ccc d LLL, HH:mm');
const timeExtra = row.time_source === 'upload' ? ' (upload time; the photo had no date)'
  : row.time_source === 'manual' ? ' (entered manually)'
  : '';
const fixLine = `✏️ Wrong? Fix it: <${FIX_FORM_URL}?Entry=${row.id}>`;
const heading = `${isUpdate ? '🔁 Updated entry' : '🍽️ Entry'} #${row.id} · ${timeLabel}${timeExtra}`;

const base = {
  id: row.id,
  description_source: note ? 'user' : 'model',
  model,
};

// No usable answer: mark failed. The photo, time and note are already saved.
if (!parsed) {
  const reason = problems.join('; ');
  const empty = Object.fromEntries(NUTRIENTS.map((k) => [k, null]));
  return [{
    json: {
      ...base,
      food_name: null,
      entry_type: null,
      items_json: null,
      ...empty,
      status: 'failed',
      check_reason: reason,
      discordText: `❌ ${heading}\n\nCouldn't analyse this one: ${reason}.\nThe photo and time are saved.\n\n${fixLine}`,
    },
  }];
}

const items = (Array.isArray(parsed.items) ? parsed.items : []).map((it) => {
  const clean = {
    name: String((it && it.name) || '').trim() || 'item',
    portion: String((it && it.portion) || '').trim(),
    grams: toNum(it && it.grams),
  };
  for (const k of NUTRIENTS) clean[k] = round(k, toNum(it && it[k]));
  return clean;
});

// Totals are added up here rather than asked of the model, so they always match the items.
const totals = {};
for (const k of NUTRIENTS) {
  const vals = items.map((it) => it[k]).filter((v) => v !== null);
  totals[k] = vals.length ? round(k, vals.reduce((a, b) => a + b, 0)) : null;
}

const entryType = ['meal', 'snack', 'drink'].includes(parsed.entry_type) ? parsed.entry_type : null;
const foodName = String(parsed.food_name || '').trim() || null;

// If you described the food in your note, trust that over the model's view of the photo.
if (parsed.is_food === false && !note) problems.push('Model did not see food or drink in the photo');
if (parsed.confidence === 'low') problems.push('Model was unsure (low confidence)');
if (!items.length) problems.push('No items identified');
if (items.some((it) => it.carbs_g === null)) problems.push('Some items have no carb estimate');
if (totals.carbs_g !== null && totals.carbs_g > 300) problems.push('Carbs unusually high');
if (totals.calories_kcal !== null && totals.calories_kcal > 3000) problems.push('Calories unusually high');
if (!entryType) problems.push('Entry type missing');

const status = problems.length ? 'check' : 'ok';

// ---- Discord message ----
// Blank lines between the sections keep it easy to scan.
const fmt = (v, unit) => (v === null ? '?' : `${v}${unit}`);
const net = totals.carbs_g !== null ? Math.round((totals.carbs_g - (totals.fibre_g || 0)) * 10) / 10 : null;
const sections = [];
if (status === 'check') sections.push(`⚠️ Check: ${problems.join('; ')}`);
sections.push([
  heading,
  `**${foodName || 'Unnamed'}**${entryType ? ` (${entryType})` : ''}${note ? ' · from your note' : ''}`,
  `Carbs **${fmt(totals.carbs_g, ' g')}** (net ${fmt(net, ' g')}) · ${fmt(totals.calories_kcal, ' kcal')}`,
].join('\n'));
const itemLines = items.slice(0, 10).map((it) => `• ${it.name}${it.portion ? ` — ${it.portion}` : ''}: ${fmt(it.carbs_g, ' g')} carbs`);
if (items.length > 10) itemLines.push(`• …and ${items.length - 10} more`);
if (itemLines.length) sections.push(itemLines.join('\n'));
let discordText = sections.join('\n\n');
if (discordText.length > 1800) discordText = `${discordText.slice(0, 1800)}…`;
discordText += `\n\n${fixLine}`;

return [{
  json: {
    ...base,
    food_name: foodName,
    entry_type: entryType,
    items_json: JSON.stringify(items),
    ...totals,
    status,
    check_reason: problems.length ? problems.join('; ') : null,
    discordText,
  },
}];
