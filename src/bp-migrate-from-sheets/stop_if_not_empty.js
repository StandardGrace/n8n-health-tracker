// Safety check: only run against an empty table, so running this twice
// can't create duplicate readings.
const n = Number($input.first().json.n || 0);
if (n > 0) {
  throw new Error(`bp_readings already has ${n} row(s). The migration looks like it has already been run, so nothing was imported.`);
}
return [{ json: { ok: true } }];
