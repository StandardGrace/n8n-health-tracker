const assert = require('node:assert');
const { runCode, test, done } = require('../test-harness/run');

const row = { id: 7, eaten_at: '2026-12-08T17:30:00.000Z', time_source: 'photo', user_note: null, food_name: null, imageBase64: 'x' };
const answer = (obj) => ({ message: { content: JSON.stringify(obj) } });
const sandwich = {
  food_name: 'turkey sandwich and chips', entry_type: 'meal', is_food: true, confidence: 'medium',
  items: [
    { name: 'turkey sandwich', portion: '1 sandwich', grams: 200, calories_kcal: 400, carbs_g: 35.24, fibre_g: 4, sugars_g: 5, protein_g: 25, fat_g: 15, sat_fat_g: 3, cholesterol_mg: 50, sodium_mg: 900 },
    { name: 'chips', portion: 'small bag', grams: 28, calories_kcal: 150, carbs_g: 15, fibre_g: 1, sugars_g: 0, protein_g: 2, fat_g: 10, sat_fat_g: 1, cholesterol_mg: 0, sodium_mg: 170 },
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
  assert.match(prompt, /portion: just the amount, short/);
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

done();
