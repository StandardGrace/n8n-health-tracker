// ===== Settings you may want to change =====
const OLLAMA_URL = 'http://your-server:11434';
const OLLAMA_MODEL = 'qwen3-vl:8b-instruct';
// Room for the photo, the prompt, your defaults and the answer, in tokens. Ollama's
// default (4096) is too small: a photo alone is about 2500, so a meal's answer got cut off.
const CONTEXT_TOKENS = 8192;
// Your home's location, for telling home meals from meals out. Copy the numbers
// from Google Maps (right-click your house; the first line is latitude, longitude).
// Leave as null to switch the home/away check off.
const HOME_LAT = null;
const HOME_LON = null;
const HOME_RADIUS_M = 150;   // photos within this many metres count as "at home"
// ===========================================

const entry = $('Encode image').first().json;
const note = (entry.user_note || '').trim();

// Your defaults file (food-log/defaults.txt). Missing or empty is fine.
let defaults = '';
try {
  const bin = $input.first().binary;
  if (bin && bin.data) {
    defaults = (await this.helpers.getBinaryDataBuffer(0, 'data')).toString('utf8').trim();
  }
} catch (e) {
  defaults = '';
}

// Home or away, from the photo's GPS position (if it had one).
let whereLine = '';
const lat = entry.latitude === null || entry.latitude === undefined ? null : Number(entry.latitude);
const lon = entry.longitude === null || entry.longitude === undefined ? null : Number(entry.longitude);
if (HOME_LAT !== null && HOME_LON !== null && Number.isFinite(lat) && Number.isFinite(lon)) {
  const rad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat - HOME_LAT) / 2) ** 2
    + Math.cos(rad(HOME_LAT)) * Math.cos(rad(lat)) * Math.sin(rad(lon - HOME_LON) / 2) ** 2;
  const metres = 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  whereLine = metres <= HOME_RADIUS_M
    ? 'WHERE: The photo was taken at home, so the defaults apply as usual.'
    : `WHERE: The photo was taken away from home (about ${(metres / 1000).toFixed(1)} km away). Food is probably not homemade, so do not apply the defaults for home-made food (like the bagel or breakfast sandwich) unless the note says otherwise. Drinks in the person's own mug or cup still follow the defaults.`;
}

const prompt = [
  'You are estimating nutrition for ONE food log entry. You get a photo, and possibly a note and a list of defaults from the person who ate it.',
  '',
  'Sources of truth, in this order:',
  '1. THE NOTE, if there is one, is the final word on WHAT the food or drink is and HOW MUCH there was. Never contradict it. If the note says "tea", it is tea, whatever the photo looks like. If the note gives a number or amount ("2 sandwiches", "3 cookies", "a large bowl"), use exactly that, even if the photo shows less.',
  '2. WHAT THE PHOTO CLEARLY SHOWS comes next. If you can plainly see something the note did not mention (for example, bacon in a sandwich), include it. If the photo clearly shows a restaurant or store (branded packaging, cups, wrappers, trays), do not apply the home defaults to that food.',
  '3. THE DEFAULTS describe how this person usually has certain items. Use them to fill in what a photo cannot show (what is in a coffee, which kind of bagel), unless the note, the photo or the location clearly says otherwise. When the note or the photo names an item that has a default (for example the note says "iced tea" and the defaults have ICED TEA), use that default\'s details unless the note says otherwise.',
  '4. For amounts the note does not give, judge from the photo.',
  '',
  'List each separate item: the main food, sides, sauces and dressings, drinks, and add-ins like cream, milk or sweetener.',
  'Break dishes that are built from parts into their parts. A sandwich is made with 2 slices of bread unless the note or photo shows otherwise (open-faced, a wrap, a bun).',
  'Include cooking oil or butter you would reasonably expect.',
  'For each item give:',
  '- unit: ONE WHOLE standard measure or piece, singular, like "cup", "tbsp", "tsp", "oz", "slice", "egg" or "cookie". Never put an amount or fraction in the unit: for half a cup, the unit is "cup" and the count is 0.5. Use "slice" only for things cut in thin standard slices (bread, cheese, deli meat); measure steak, chicken, fish and other meat in "oz".',
  '- count: how many of that unit there are IN TOTAL for the whole entry; fractions are fine. Multiply out repeats: 2 sandwiches with 2 slices of bread each is count 4 for the bread; 2 sandwiches with 1 tsp of mayo each is count 2 for the mayo.',
  '- grams_per_unit: the weight of ONE WHOLE unit (one full cup, one slice, one oz is 28), as eaten. Not the weight of the amount eaten.',
  '- the nutrition values PER 100 GRAMS of the food as eaten (cooked, if it was cooked), like on a nutrition label. Not for the amount eaten.',
  'The workflow works out the amounts from these. Example: 1/2 cup of cooked basmati rice is unit "cup", count 0.5, grams_per_unit 160, carbs_g_per_100g 25 (the workflow works out 80 g and 20 g of carbs).',
  'Use typical Canadian nutrition values. Give your best realistic estimate; do not return zeros just because you are unsure. But when an item really has none (water, black coffee, tea, sweetener, sugar-free drinks), zero is the right answer.',
  '',
  'entry_type: "meal" for a meal, "snack" for a small item between meals, "drink" if it is only a beverage.',
  'food_name: a short name for the whole entry, like "turkey sandwich and chips".',
  'confidence: "low" if you are guessing what the food is or how much there is, otherwise "medium" or "high".',
  'is_food: false if the photo does not show any food or drink.',
  'Respond only with JSON.',
  '',
  `NOTE FROM THE PERSON: ${note || '(none)'}`,
  whereLine,
  !entry.photo_path
    ? '(This entry has no photo; it was entered by hand. Estimate from the note and defaults alone.)'
    : entry.imageBase64 ? '' : '(The photo could not be loaded this time. Estimate from the note and defaults alone.)',
  '',
  'DEFAULTS:',
  defaults || '(none)',
].join('\n');

const num = { type: 'number' };
// Nutrients the model gives per 100 g; "Parse & check" turns them into amounts.
const NUTRIENTS = ['calories_kcal', 'carbs_g', 'fibre_g', 'sugars_g', 'protein_g',
  'fat_g', 'sat_fat_g', 'cholesterol_mg', 'sodium_mg'];
const itemProps = { name: { type: 'string' }, unit: { type: 'string' }, count: num, grams_per_unit: num };
for (const k of NUTRIENTS) itemProps[`${k}_per_100g`] = num;
const schema = {
  type: 'object',
  properties: {
    food_name: { type: 'string' },
    entry_type: { type: 'string', enum: ['meal', 'snack', 'drink'] },
    is_food: { type: 'boolean' },
    confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: itemProps,
        required: Object.keys(itemProps),
      },
    },
  },
  required: ['food_name', 'entry_type', 'is_food', 'confidence', 'items'],
};

return [{
  json: {
    ollamaUrl: OLLAMA_URL,
    model: OLLAMA_MODEL,
    body: {
      model: OLLAMA_MODEL,
      stream: false,
      format: schema,
      options: { temperature: 0, num_ctx: CONTEXT_TOKENS },
      messages: [entry.imageBase64
        ? { role: 'user', content: prompt, images: [entry.imageBase64] }
        : { role: 'user', content: prompt }],
    },
  },
}];
