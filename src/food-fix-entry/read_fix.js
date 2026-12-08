// Pulls the entry number and your description out of the fix form.
const j = $input.first().json;
const find = (start) => {
  const e = Object.entries(j).find(([k]) => k.toLowerCase().startsWith(start));
  return e ? e[1] : undefined;
};
const id = parseInt(find('entry'), 10);
const text = String(find('what') || '').trim();
if (!Number.isInteger(id) || id < 1) throw new Error('No valid entry number given.');
if (!text) throw new Error('No description given.');
return [{ json: { id, text } }];
