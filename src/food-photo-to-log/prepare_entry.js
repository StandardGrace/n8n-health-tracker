// Works out when and where the photo was taken, fingerprints the file for
// duplicate checks, and gets the upload ready.

// ===== Settings you may want to change =====
const TZ = 'America/Toronto';
const PHOTO_DIR = '/home/node/.n8n-files/food-log/photos';             // the folder as n8n sees it
const PHOTO_DISPLAY_DIR = '\\\\your-nas\\health\\food-log\\photos'; // the same folder from your PC
// ===========================================

// ---- Minimal EXIF reader (JPEG only, no extra libraries needed) ----
// Returns { date: {value, offset} | null, lat, lon } or null if the photo has no EXIF.
function readExif(buf) {
  if (!buf || buf.length < 4 || buf[0] !== 0xFF || buf[1] !== 0xD8) return null; // not a JPEG
  let pos = 2;
  while (pos + 4 <= buf.length) {
    if (buf[pos] !== 0xFF) return null;
    const marker = buf[pos + 1];
    if (marker === 0xDA || marker === 0xD9) return null; // reached image data
    const len = buf.readUInt16BE(pos + 2);
    if (marker === 0xE1 && buf.toString('latin1', pos + 4, pos + 10) === 'Exif\0\0') {
      return parseTiff(buf, pos + 10, Math.min(pos + 2 + len, buf.length));
    }
    pos += 2 + len;
  }
  return null;
}

function parseTiff(buf, start, end) {
  const order = buf.toString('latin1', start, start + 2);
  const le = order === 'II';
  if (!le && order !== 'MM') return null;
  const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const inRange = (o, n) => o >= start && o + n <= end;

  function readIfd(offset) {
    const tags = {};
    const at = start + offset;
    if (!inRange(at, 2)) return tags;
    const count = u16(at);
    for (let i = 0; i < count; i++) {
      const e = at + 2 + i * 12;
      if (!inRange(e, 12)) break;
      const tag = u16(e);
      const type = u16(e + 2);
      const n = u32(e + 4);
      if (type === 2) { // text
        const vo = n <= 4 ? e + 8 : start + u32(e + 8);
        if (inRange(vo, n)) tags[tag] = buf.toString('latin1', vo, vo + n).replace(/\0+$/, '').trim();
      } else if (type === 4 || type === 13) { // pointer / long
        tags[tag] = u32(e + 8);
      } else if (type === 5) { // rational(s): used for GPS degrees / minutes / seconds
        const vo = start + u32(e + 8);
        if (inRange(vo, n * 8)) {
          const vals = [];
          for (let k = 0; k < n; k++) {
            const den = u32(vo + k * 8 + 4);
            vals.push(den ? u32(vo + k * 8) / den : 0);
          }
          tags[tag] = vals;
        }
      }
    }
    return tags;
  }

  if (!inRange(start, 8)) return null;
  const ifd0 = readIfd(u32(start + 4));
  const exif = ifd0[0x8769] ? readIfd(ifd0[0x8769]) : {};
  const value = exif[0x9003] || exif[0x9004] || ifd0[0x0132]; // DateTimeOriginal, Digitized, DateTime
  const date = value ? { value, offset: exif[0x9011] || exif[0x9010] || null } : null; // offset e.g. "-05:00"

  // GPS: 1 = N/S, 2 = latitude, 3 = E/W, 4 = longitude
  let lat = null;
  let lon = null;
  const gps = ifd0[0x8825] ? readIfd(ifd0[0x8825]) : {};
  const toDeg = (v) => (Array.isArray(v) && v.length >= 3 ? v[0] + v[1] / 60 + v[2] / 3600 : null);
  const la = toDeg(gps[2]);
  const lo = toDeg(gps[4]);
  if (la !== null && lo !== null && !(la === 0 && lo === 0)) {
    lat = Math.round((String(gps[1]).toUpperCase() === 'S' ? -la : la) * 1e6) / 1e6;
    lon = Math.round((String(gps[3]).toUpperCase() === 'W' ? -lo : lo) * 1e6) / 1e6;
  }
  return { date, lat, lon };
}
// ---------------------------------------------------------------------

// Fingerprint of the file's exact bytes (cyrb53 plus file size). The same photo
// uploaded twice gives the same fingerprint. No extra modules needed.
function fingerprint(buf) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < buf.length; i++) {
    const ch = buf[i];
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hash = (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
  return `${buf.length}-${hash}`;
}

const uploaded = DateTime.now().setZone(TZ).startOf('second');
const input = $input.first();
const binary = input.binary || {};
const key = Object.keys(binary)[0];
if (!key) throw new Error('No photo was uploaded.');

const buf = await this.helpers.getBinaryDataBuffer(0, key);
const photoHash = fingerprint(buf);

let taken = null;
let timeNote = '';
let latitude = null;
let longitude = null;
try {
  const exif = readExif(buf);
  if (exif) {
    latitude = exif.lat;
    longitude = exif.lon;
  }
  if (exif && exif.date) {
    const zone = /^[+-]\d{2}:\d{2}$/.test(exif.date.offset || '') ? `UTC${exif.date.offset}` : TZ;
    const dt = DateTime.fromFormat(exif.date.value, 'yyyy:MM:dd HH:mm:ss', { zone });
    if (!dt.isValid) {
      timeNote = 'Photo date unreadable; used upload time';
    } else if (dt > uploaded.plus({ minutes: 10 })) {
      timeNote = 'Photo date is in the future (camera clock?); used upload time';
    } else {
      taken = dt.setZone(TZ);
    }
  } else {
    timeNote = 'No date in photo; used upload time';
  }
} catch (e) {
  timeNote = 'Could not read photo date; used upload time';
}

const when = taken || uploaded;
const rand = Math.random().toString(36).slice(2, 6);
const fileName = `${when.toFormat('yyyy-MM-dd_HHmmss')}_${rand}.jpg`;

// The notes box: n8n names the field after its label ("Notes").
const noteEntry = Object.entries(input.json).find(([k]) => k.toLowerCase().startsWith('note'));
const note = noteEntry && typeof noteEntry[1] === 'string' ? noteEntry[1].trim() : '';

return [{
  json: {
    eatenAt: when.toISO({ suppressMilliseconds: true }),
    timeSource: taken ? 'photo' : 'upload',
    timeNote,
    note,
    photoHash,
    latitude,
    longitude,
    fileName,
    photoContainerPath: `${PHOTO_DIR}/${fileName}`,
    photoDisplayPath: `${PHOTO_DISPLAY_DIR}\\${fileName}`,
  },
  binary: { photo: binary[key] },
}];
