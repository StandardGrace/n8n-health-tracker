// Works out where this reading's photo lives, as n8n sees the folder.
const PHOTO_DIR = '/home/node/.n8n-files/bp-photos';
const row = $input.first().json;
if (!row || !row.id) throw new Error('Reading not found.');
const fileName = String(row.photo_path || '').split(/[\\/]/).pop();
return [{ json: { ...row, photoContainerPath: fileName ? `${PHOTO_DIR}/${fileName}` : '' } }];
