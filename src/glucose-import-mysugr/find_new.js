// Keeps only readings that aren't already in the database.
const have = new Set(
  $('Load existing readings').all()
    .map((i) => i.json && i.json.measured_at)
    .filter(Boolean)
    .map((t) => Date.parse(t))
);
const fresh = $('Read CSV').all().filter((i) => !have.has(Date.parse(i.json.measured_at)));
if (!fresh.length) return [{ json: { none: true } }];
return fresh.map((i) => ({ json: { measured_at: i.json.measured_at, mmol_l: i.json.mmol_l } }));
