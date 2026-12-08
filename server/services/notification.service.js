'use strict';
const { pool } = require('../config/database');
const TYPES = require('../utils/notification-types');
const { jparse } = require('../utils/json');
const { ApiError } = require('../utils/response');

const list = async (userId, unreadOnly, limit = 50) => (await pool.query(
  `SELECT id, type, title, body, data, read_at, created_at FROM notifications WHERE user_id = ? ${unreadOnly ? 'AND read_at IS NULL' : ''} ORDER BY id DESC LIMIT ?`, [userId, Math.min(100, limit)]))[0].map((n) => ({ ...n, data: jparse(n.data) }));
const unreadCount = async (userId) => (await pool.query('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', [userId]))[0][0].n;
async function markRead(userId, id) {
  const [r] = await pool.query('UPDATE notifications SET read_at = COALESCE(read_at, UTC_TIMESTAMP()) WHERE id = ? AND user_id = ?', [id, userId]);
  if (!r.affectedRows) throw new ApiError(404, 'NOT_FOUND', 'Not found.'); return { id, read: true };
}
const markAllRead = async (userId) => ({ updated: (await pool.query('UPDATE notifications SET read_at = UTC_TIMESTAMP() WHERE user_id = ? AND read_at IS NULL', [userId]))[0].affectedRows });
async function preferences(userId) {
  const [rows] = await pool.query('SELECT type, in_app FROM notification_preferences WHERE user_id = ?', [userId]);
  return Object.entries(TYPES).map(([type, t]) => ({ type, label: t.label, required: !!t.required, in_app: t.required ? true : (rows.find((r) => r.type === type)?.in_app ?? 1) === 1 || rows.find((r) => r.type === type)?.in_app === true }));
}
async function setPreferences(userId, items) {
  for (const i of items) {
    if (!TYPES[i.type]) throw new ApiError(400, 'VALIDATION_FAILED', 'Unknown notification type.', { type: `Unknown type ${i.type}` });
    if (TYPES[i.type].required) continue;
    await pool.query('INSERT INTO notification_preferences (user_id, type, in_app) VALUES (?,?,?) ON DUPLICATE KEY UPDATE in_app = VALUES(in_app)', [userId, i.type, i.in_app ? 1 : 0]);
  }
  return preferences(userId);
}
module.exports = { list, unreadCount, markRead, markAllRead, preferences, setPreferences };
