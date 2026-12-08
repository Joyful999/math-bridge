'use strict';
// Turns sparse "rows per day" query results into a gap-free list for charts: [{day:'YYYY-MM-DD', n}], oldest first.
function fillDays(rows, days, now = new Date()) {
  const by = new Map(rows.map((r) => [String(r.day).slice(0, 10), Number(r.n)]));
  const out = []; const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - (days - 1));
  for (let i = 0; i < days; i++) { const k = d.toISOString().slice(0, 10); out.push({ day: k, n: by.get(k) || 0 }); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}
module.exports = { fillDays };
