// The database step dropped the photo; bring it back for the Discord message.
const enc = $('Encode image').first();
return [{ json: $('Parse reading').first().json, binary: enc.binary }];
