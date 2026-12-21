const assert = require('node:assert');
const { runCode, test, done } = require('../test-harness/run');

const row = { id: 7, eaten_at: '2026-12-08T17:30:00.000Z', time_source: 'photo', user_note: null, food_name: null, imageBase64: 'x' };
const answer = (obj) => ({ message: { content: JSON.stringify(obj) } });
// The model answers like a nutrition label: per-100 g values, the weight of one unit and a count.
const label = (name, unit, count, gramsPerUnit, per100) => ({
  name, unit, count, grams_per_unit: gramsPerUnit,
  ...Object.fromEntries(Object.entries(per100).map(([k, v]) => [`${k}_per_100g`, v])),
});
const sandwich = {
  food_name: 'turkey sandwich and chips', entry_type: 'meal', is_food: true, confidence: 'medium',
  items: [
    label('turkey sandwich', 'sandwich', 1, 200, { calories_kcal: 200, carbs_g: 17.62, fibre_g: 2, sugars_g: 2.5, protein_g: 12.5, fat_g: 7.5, sat_fat_g: 1.5, cholesterol_mg: 25, sodium_mg: 450 }),
    label('chips', 'serving', 1, 50, { calories_kcal: 300, carbs_g: 30, fibre_g: 2, sugars_g: 0, protein_g: 4, fat_g: 20, sat_fat_g: 2, cholesterol_mg: 0, sodium_mg: 340 }),
  ],
};
const parse = (resp, r = row) => runCode('food-analyse-entry/parse_and_check.js', {
  input: [{ json: resp }], nodes: { 'Encode image': [{ json: r }], 'Build Ollama request': [{ json: { model: 'test-model' } }] },
});

test('adds up totals from the items, rounded', async () => {
  const [o] = await parse(answer(sandwich));
  assert.strictEqual(o.json.status, 'ok');
  assert.strictEqual(o.json.carbs_g, 50.2);
  assert.strictEqual(o.json.calories_kcal, 550);
  assert.strictEqual(o.json.description_source, 'model');
  assert.match(o.json.discordText, /Carbs \*\*50\.2 g\*\* \(net 45\.2 g\)/);
  assert.match(o.json.discordText, /food-fix\?Entry=7/);
});

test('no model answer is saved as failed, with the reason', async () => {
  const [o] = await parse({ error: { message: 'timeout' } });
  assert.strictEqual(o.json.status, 'failed');
  assert.match(o.json.check_reason, /timeout/);
  assert.strictEqual(o.json.carbs_g, null);
});

test('flags "no food seen" without a note, but not when the note describes it', async () => {
  const drink = { ...sandwich, is_food: false };
  const [a] = await parse(answer(drink));
  assert.strictEqual(a.json.status, 'check');
  const [b] = await parse(answer(drink), { ...row, user_note: 'sugar-free chocolate milk' });
  assert.strictEqual(b.json.status, 'ok');
  assert.strictEqual(b.json.description_source, 'user');
});

test('a re-run after a fix is labelled as an update', async () => {
  const [o] = await parse(answer(sandwich), { ...row, food_name: 'lasagna' });
  assert.match(o.json.discordText, /Updated entry #7/);
});

const build = (lat, lon, home) => runCode('food-analyse-entry/build_request.js', {
  input: [{ json: {}, binary: null }],
  nodes: { 'Encode image': [{ json: { user_note: '', imageBase64: 'x', latitude: lat, longitude: lon } }] },
  replace: home ? { 'const HOME_LAT = null;': 'const HOME_LAT = 45.4236;', 'const HOME_LON = null;': 'const HOME_LON = -75.7009;' } : {},
});
const whereLine = (out) => out[0].json.body.messages[0].content.split('\n').find((l) => l.startsWith('WHERE')) || null;

test('tells the model "at home" or "away" from the GPS position', async () => {
  assert.match(whereLine(await build(45.4237, -75.7010, true)), /taken at home/);
  assert.match(whereLine(await build(45.5017, -73.5673, true)), /away from home \(about 1\d\d\.\d km/);
});

test('no WHERE line without a location, or with the home check switched off', async () => {
  assert.strictEqual(whereLine(await build(null, null, true)), null);
  assert.strictEqual(whereLine(await build(45.4237, -75.7010, false)), null);
});

test('tells the model to match the note to a default, and that real zeros are fine', async () => {
  const prompt = (await build(null, null, false))[0].json.body.messages[0].content;
  assert.match(prompt, /names an item that has a default/);
  assert.match(prompt, /zero is the right answer/);
  assert.match(prompt, /grams_per_unit: the weight of ONE WHOLE unit/);
});

test('asks Ollama for a context big enough for the photo and the answer', async () => {
  const out = await build(null, null, false);
  assert.strictEqual(out[0].json.body.options.num_ctx, 8192);
});

test('an entry with no photo is not flagged for a missing photo, and says it was entered manually', async () => {
  const manual = { ...row, time_source: 'manual', photo_path: null, imageBase64: null, user_note: '1 slice toast' };
  const [o] = await parse(answer(sandwich), manual);
  assert.strictEqual(o.json.status, 'ok');
  assert.match(o.json.discordText, /Entry #7 · .* \(entered manually\)/);
});

test('a photo that could not be read back is still flagged', async () => {
  const [o] = await parse(answer(sandwich), { ...row, photo_path: '2026-12-08_123000_ab12.jpg', imageBase64: null });
  assert.strictEqual(o.json.status, 'check');
  assert.match(o.json.check_reason, /Photo could not be loaded/);
});

test('tells the model when an entry has no photo, and when a photo failed to load', async () => {
  const prompt = async (entry) => (await runCode('food-analyse-entry/build_request.js', {
    input: [{ json: {}, binary: null }], nodes: { 'Encode image': [{ json: { user_note: 'toast', ...entry } }] },
  }))[0].json.body.messages[0];
  const manual = await prompt({ photo_path: null, imageBase64: null });
  assert.match(manual.content, /This entry has no photo; it was entered by hand/);
  assert.strictEqual(manual.images, undefined);
  const broken = await prompt({ photo_path: 'x.jpg', imageBase64: null });
  assert.match(broken.content, /The photo could not be loaded this time/);
});

const meal = (items) => answer({ food_name: 'roast beef dinner', entry_type: 'meal', is_food: true, confidence: 'medium', items });
const beef = (gramsPerUnit) => label('roast beef', 'oz', 8, gramsPerUnit, { calories_kcal: 165, carbs_g: 0.3, fibre_g: 0, sugars_g: 0, protein_g: 28, fat_g: 9, sat_fat_g: 4, cholesterol_mg: 75, sodium_mg: 280 });
const mash = (unit, gramsPerUnit) => label('mashed potatoes', unit, 0.5, gramsPerUnit, { calories_kcal: 92, carbs_g: 15, fibre_g: 1, sugars_g: 1, protein_g: 2, fat_g: 0.5, sat_fat_g: 0.2, cholesterol_mg: 3, sodium_mg: 27 });

test('works out amounts from per-100 g values, a unit weight and a count', async () => {
  const [o] = await parse(meal([mash('cup', 210)]));
  const [item] = JSON.parse(o.json.items_json);
  assert.strictEqual(item.grams, 105);
  assert.strictEqual(item.carbs_g, 15.8);
  assert.strictEqual(item.portion, '0.5 cups');
  assert.strictEqual(o.json.status, 'ok');
});

test('weight units use their real weight, not the model\'s (8 oz of beef once came out as 1816 g)', async () => {
  const [o] = await parse(meal([beef(227)]));
  const [item] = JSON.parse(o.json.items_json);
  assert.strictEqual(item.grams, 227);
  assert.strictEqual(item.calories_kcal, 374);
  assert.strictEqual(o.json.status, 'ok');
  for (const [unit, grams] of [['ounces', 227], ['lb', 3629], ['g', 8]]) {
    const [p] = await parse(meal([{ ...beef(999), unit }]));
    assert.strictEqual(JSON.parse(p.json.items_json)[0].grams, grams, unit);
  }
});

test('flags a volume unit heavier than any food could be', async () => {
  const [o] = await parse(meal([beef(28), mash('cups', 480)]));
  assert.strictEqual(o.json.status, 'check');
  assert.match(o.json.check_reason, /Weight looks too high for: mashed potatoes \(480 g per cup\)/);
  const [ok] = await parse(meal([mash('tbsp', 21)]));
  assert.strictEqual(ok.json.status, 'ok');
});

test('flags items with no count or no weight', async () => {
  const [o] = await parse(meal([{ ...mash('cup', null), count: null }]));
  assert.match(o.json.check_reason, /counted as 1/);
  assert.match(o.json.check_reason, /no weight, so no nutrition/);
});

test('says when the model ran out of room for its answer', async () => {
  const [o] = await parse({ message: { content: '{"food_name": "roast' }, done_reason: 'length' });
  assert.strictEqual(o.json.status, 'failed');
  assert.match(o.json.check_reason, /cut off/);
});

done();
