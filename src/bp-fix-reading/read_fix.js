// Pulls the reading number and the three corrected numbers out of the fix form.
const j = $input.first().json;
const find = (start) => {
  const e = Object.entries(j).find(([k]) => k.toLowerCase().startsWith(start));
  return e ? e[1] : undefined;
};
const toInt = (v) => (v !== null && v !== undefined && String(v).trim() !== '' && Number.isInteger(Number(v)) ? Number(v) : null);
const id = toInt(find('reading'));
if (!id || id < 1) throw new Error('No valid reading number given.');
return [{ json: { id, systolic: toInt(find('systolic')), diastolic: toInt(find('diastolic')), pulse: toInt(find('pulse')) } }];
