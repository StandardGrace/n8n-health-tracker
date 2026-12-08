// Turns the saved photo into text the model can receive.
// If the photo can't be read, carries on without it (your note can still be used).
const row = $('Locate photo').first().json;
let imageBase64 = null;
try {
  const bin = $input.first().binary;
  if (bin && bin.data) imageBase64 = (await this.helpers.getBinaryDataBuffer(0, 'data')).toString('base64');
} catch (e) {
  imageBase64 = null;
}
return [{ json: { ...row, imageBase64 } }];
