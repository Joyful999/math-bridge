'use strict';
// XAMPP ships MariaDB, which returns JSON columns as strings; MySQL returns parsed values. Handle both.
exports.jparse = (v, fallback = null) => { if (v == null) return fallback; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return fallback; } };
exports.sqlDate = (d) => new Date(d).toISOString().slice(0, 19).replace('T', ' ');
exports.slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 150) || 'lesson';
