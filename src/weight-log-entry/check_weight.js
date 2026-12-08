// Reads the weight from the form and checks it's a sensible number.
const TZ = 'America/Toronto';
const j = $input.first().json;
const entry = Object.entries(j).find(([k]) => k.toLowerCase().startsWith('weight'));
const raw = entry ? String(entry[1]).trim().replace(',', '.') : '';
const lb = Number(raw);
const valid = raw !== '' && Number.isFinite(lb) && lb >= 50 && lb <= 600;
const rounded = Math.round(lb * 10) / 10;
return [{
  json: {
    valid,
    weight_lb: valid ? rounded : null,
    kg: valid ? Math.round(rounded * 0.45359237 * 10) / 10 : null,
    entered: raw,
    when: DateTime.now().setZone(TZ).toFormat('ccc d LLL, HH:mm'),
  },
}];
