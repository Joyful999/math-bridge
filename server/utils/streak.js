'use strict';
const LAGOS_OFFSET_H = 1; // streak days are counted in Nigerian local time (UTC+1)
const dayKey = (d) => new Date(new Date(d).getTime() + LAGOS_OFFSET_H * 3600000).toISOString().slice(0, 10);

// Pure: consecutive active days ending today, or yesterday (so a streak isn't lost before you study today).
function computeStreak(activeDays, now = new Date()) {
  const set = new Set(activeDays); const d = new Date(dayKey(now) + 'T00:00:00Z');
  const key = (x) => x.toISOString().slice(0, 10);
  if (!set.has(key(d))) d.setUTCDate(d.getUTCDate() - 1);
  let n = 0; while (set.has(key(d))) { n++; d.setUTCDate(d.getUTCDate() - 1); }
  return n;
}

module.exports = { computeStreak, dayKey };
