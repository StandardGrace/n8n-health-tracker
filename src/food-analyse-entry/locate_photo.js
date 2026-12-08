// Works out where this entry's photo lives, as n8n sees the folder.
const PHOTO_DIR = '/home/node/.n8n-files/food-log/photos';
const row = $input.first().json;
if (!row || !row.id) throw new Error('Entry not found.');
const fileName = String(row.photo_path || '').split(/[\\/]/).pop();
return [{ json: { ...row, photoContainerPath: fileName ? `${PHOTO_DIR}/${fileName}` : '' } }];
