// The database check above dropped the photo from the item; bring it back.
const p = $('Prepare entry').first();
return [{ json: p.json, binary: p.binary }];
