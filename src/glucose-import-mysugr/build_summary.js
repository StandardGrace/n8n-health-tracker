// Builds the Discord summary of the import.
const TZ = 'America/Toronto';
const all = $('Read CSV').all().map((i) => i.json);
const fresh = $('Find new readings').all().map((i) => i.json).filter((j) => !j.none);
const unreadable = all.length ? all[0].unreadable : 0;
const fmt = (t) => DateTime.fromISO(t).setZone(TZ).toFormat('ccc d LLL');
const range = (list) => (list.length ? `${fmt(list[0].measured_at)} to ${fmt(list[list.length - 1].measured_at)}` : '');

const lines = [
  `🩸 Glucose import: ${all.length} reading${all.length === 1 ? '' : 's'} in file (${range(all)})`,
  `**${fresh.length} new**, ${all.length - fresh.length} already recorded`,
];
if (fresh.length) lines.push(`New readings cover ${range(fresh)}`);
if (unreadable) lines.push(`⚠️ ${unreadable} row(s) had a glucose value but couldn't be read, so they were skipped`);
return [{ json: { discordText: lines.join('\n') } }];
