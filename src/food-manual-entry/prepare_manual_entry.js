// Turns the manual form into an entry: works out the date and time you picked
// and checks them before anything is saved.

// ===== Settings you may want to change =====
const TZ = 'America/Toronto';
// ===========================================

// n8n names each field after its label, so find them by how the label starts.
const j = $input.first().json;
const find = (start) => {
  const e = Object.entries(j).find(([k]) => k.toLowerCase().startsWith(start));
  return e ? e[1] : undefined;
};

const note = String(find('what') || '').trim();
const dateRaw = String(find('date') || '').trim();
const timeRaw = String(find('time') || '').trim();

const problems = [];
if (!note) problems.push('no description given');

const day = DateTime.fromFormat(dateRaw.slice(0, 10), 'yyyy-MM-dd', { zone: TZ });
if (!day.isValid) problems.push(`date not understood ("${dateRaw}")`);

const t = timeRaw.match(/^(\d{2}):(\d{2})$/);
if (!t) problems.push(`time not understood ("${timeRaw}")`);

let eatenAt = null;
if (day.isValid && t) {
  const eaten = day.set({ hour: Number(t[1]), minute: Number(t[2]), second: 0, millisecond: 0 });
  // Same 10-minute allowance the photo workflow gives the camera clock.
  if (eaten > DateTime.now().setZone(TZ).plus({ minutes: 10 })) {
    problems.push(`${eaten.toFormat('ccc d LLL, HH:mm')} is in the future`);
  } else {
    eatenAt = eaten.toISO({ suppressMilliseconds: true });
  }
}

return [{
  json: {
    ok: problems.length === 0,
    eatenAt,
    note,
    problemText: problems.join('; '),
  },
}];
