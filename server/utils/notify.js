'use strict';
const { pool } = require('../config/database');
const TYPES = require('./notification-types');

// In-app notification. Respects the user's preference for that type unless the type is required.
async function notify(conn, userId, type, title, body, data) {
  const db = conn || pool;
  if (!TYPES[type]?.required) { const [p] = await db.query('SELECT in_app FROM notification_preferences WHERE user_id = ? AND type = ?', [userId, type]); if (p.length && !p[0].in_app) return; }
  await db.query('INSERT INTO notifications (user_id, type, title, body, data) VALUES (?,?,?,?,?)', [userId, type, title, body || null, data ? JSON.stringify(data) : null]);
}
// Tell every verified guardian of a learner. "{name}" in the title is replaced by the child's first name. Never throws.
async function notifyGuardians(learnerId, type, title, body, data) {
  try {
    const [[l]] = await pool.query('SELECT p.first_name FROM learners l JOIN user_profiles p ON p.user_id = l.user_id WHERE l.id = ?', [learnerId]);
    const [gs] = await pool.query("SELECT g.user_id FROM learner_guardians lg JOIN guardians g ON g.id = lg.guardian_id WHERE lg.learner_id = ? AND lg.status = 'verified'", [learnerId]);
    for (const g of gs) await notify(null, g.user_id, type, title.replace('{name}', l?.first_name || 'Your child'), body, data);
  } catch (e) { console.error('[notifyGuardians]', e.message); }
}
module.exports = { notify, notifyGuardians };
