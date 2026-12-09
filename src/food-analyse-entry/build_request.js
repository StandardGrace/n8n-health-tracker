// ===== Settings you may want to change =====
const OLLAMA_URL = 'http://your-server:11434';
const OLLAMA_MODEL = 'qwen3-vl:8b-instruct';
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
  '1. THE NOTE, if there is one, is the final word on WHAT the food or drink is. Never contradict it. If the note says "tea", it is tea, whatever the photo looks like.',
  '2. WHAT THE PHOTO CLEARLY SHOWS comes next. If you can plainly see something the note did not mention (for example, bacon in a sandwich), include it. If the photo clearly shows a restaurant or store (branded packaging, cups, wrappers, trays), do not apply the home defaults to that food.',
  '3. THE DEFAULTS describe how this person usually has certain items. Use them to fill in what a photo cannot show (what is in a coffee, which kind of bagel), unless the note, the photo or the location clearly says otherwise. When the note or the photo names an item that has a default (for example the note says "iced tea" and the defaults have ICED TEA), use that default\'s details unless the note says otherwise.',
  '4. For portion sizes, judge from the photo.',
  '',
  'List each separate item: the main food, sides, sauces and dressings, drinks, and add-ins like cream, milk or sweetener.',
  'Give each item an estimated portion and its nutrition. Include cooking oil or butter you would reasonably expect.',
  'portion: just the amount, short, like "10 oz", "1 cup" or "2 slices". No descriptions.',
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
const itemFields = ['name', 'portion', 'grams', 'calories_kcal', 'carbs_g', 'fibre_g', 'sugars_g',
  'protein_g', 'fat_g', 'sat_fat_g', 'cholesterol_mg', 'sodium_mg'];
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
        properties: {
          name: { type: 'string' },
          portion: { type: 'string' },
          grams: num,
          calories_kcal: num,
          carbs_g: num,
          fibre_g: num,
          sugars_g: num,
          protein_g: num,
          fat_g: num,
          sat_fat_g: num,
          cholesterol_mg: num,
          sodium_mg: num,
        },
        required: itemFields,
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
      options: { temperature: 0 },
      messages: [entry.imageBase64
        ? { role: 'user', content: prompt, images: [entry.imageBase64] }
        : { role: 'user', content: prompt }],
    },
  },
}];
