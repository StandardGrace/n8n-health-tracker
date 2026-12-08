// Turns the saved photo into text the model can receive, and keeps the photo
// itself for the Discord message.
const row = $('Locate photo').first().json;
const item = $input.first();
let imageBase64 = null;
try {
  if (item.binary && item.binary.data) {
    imageBase64 = (await this.helpers.getBinaryDataBuffer(0, 'data')).toString('base64');
  }
} catch (e) {
  imageBase64 = null;
}
return [{ json: { ...row, imageBase64 }, binary: imageBase64 ? item.binary : undefined }];
