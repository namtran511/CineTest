// Vietnam uses UTC+07:00 throughout the year. Keep the week independent of browser time zones.
const dayMs = 86400000;
export const localDay = (ms = Date.now()) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10);
export function weekOf(date) {
  const midnight = Date.parse(date + "T00:00:00+07:00");
  const index = (new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7;
  const monday = midnight - index * dayMs;
  return Array.from({ length: 7 }, (_, i) => localDay(monday + i * dayMs));
}
export const midnightOf = (date, offset = 0) => Date.parse(date + "T00:00:00+07:00") + offset * dayMs;

// Intersect shifts with the selected service window. Adjacent handovers have no gap.
export function coverageGaps(rows, duty, minimum, from, to) {
  const events = new Map([
    [from, 0],
    [to, 0],
  ]);
  for (const r of rows) {
    if (duty !== r.duty || r.unavailable) continue;
    const start = Math.max(from, Date.parse(r.start)),
      end = Math.min(to, Date.parse(r.finish));
    if (!(start < end)) continue;
    events.set(start, (events.get(start) || 0) + 1);
    events.set(end, (events.get(end) || 0) - 1);
  }
  const gaps = [];
  let count = 0,
    last = from;
  for (const [time, delta] of [...events].sort(([a], [b]) => a - b)) {
    if (!delta && time !== to) continue;
    if (last < time && count < minimum) gaps.push({ from: last, to: time, count });
    count += delta;
    last = time;
  }
  return gaps;
}
