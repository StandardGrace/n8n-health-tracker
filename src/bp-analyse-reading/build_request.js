// ===== Settings you may want to change =====
const OLLAMA_URL = 'http://your-server:11434';
const OLLAMA_MODEL = 'qwen3-vl:8b-instruct';
// ===========================================

const row = $input.first().json;

// Deliberately says nothing about blood pressure: the model otherwise tends to
// "correct" readings toward familiar values like 80. Instead it describes the
// display's layout, so the model knows each row is one multi-digit number.
const prompt = [
  'This photo shows a monochrome seven-segment LCD panel.',
  'On the left side of the panel there are three numbers, one per row:',
  'a large number on top, a large number in the middle, and a smaller number at the bottom.',
  '',
  'Each row is ONE number with two or three digits. The top number usually has three digits.',
  'The digits in a row are right-aligned and evenly spaced.',
  '',
  'Important: a digit 1 lights only the two segments on the right side of its digit position,',
  'so it looks like a thin vertical bar with empty space to its left. That empty space is part',
  'of the same digit position. A row such as "116" looks like two thin bars followed by a 6:',
  'it is still one three-digit number, 116.',
  '',
  'Read each row exactly as displayed, digit by digit. The numbers can be any value;',
  'do not assume or round to a typical number.',
  'In seven-segment digits an 8 has a middle horizontal bar and a 0 does not.',
  'Ignore printed labels, icons, coloured bars and small symbols.',
  'If you cannot read any of the three numbers with confidence, set "readable" to false.',
  'Respond only with JSON.',
].join('\n');

const schema = {
  type: 'object',
  properties: {
    top: { type: 'integer' },
    middle: { type: 'integer' },
    bottom: { type: 'integer' },
    readable: { type: 'boolean' },
  },
  required: ['top', 'middle', 'bottom', 'readable'],
};

return [{
  json: {
    ollamaUrl: OLLAMA_URL,
    model: OLLAMA_MODEL,
    skip: !row.imageBase64,
    body: {
      model: OLLAMA_MODEL,
      stream: false,
      format: schema,
      options: { temperature: 0 },
      messages: [{ role: 'user', content: prompt, images: row.imageBase64 ? [row.imageBase64] : [] }],
    },
  },
}];
