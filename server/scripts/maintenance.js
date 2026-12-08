'use strict';
// Housekeeping. Run daily (see deploy/crontab.example):  npm run maintenance
// Safe to run any time. It NEVER touches audit_logs or access_audit_logs.
const { pool } = require('../config/database');

const STEPS = [
  ['expired sessions removed', "DELETE FROM sessions WHERE expires_at < (UTC_TIMESTAMP() - INTERVAL 7 DAY)"],
  ['old email-verification tokens removed', "DELETE FROM email_verification_tokens WHERE expires_at < (UTC_TIMESTAMP() - INTERVAL 7 DAY)"],
  ['old password-reset tokens removed', "DELETE FROM password_reset_tokens WHERE expires_at < (UTC_TIMESTAMP() - INTERVAL 7 DAY)"],
  ['learner link requests expired', "UPDATE linking_requests SET status = 'expired' WHERE status = 'pending' AND expires_at < UTC_TIMESTAMP()"],
  ['transfer requests expired', "UPDATE transfer_requests SET status = 'expired' WHERE status IN ('awaiting_school','pending_approval') AND expires_at < UTC_TIMESTAMP()"],
  ['guardian invitations expired', "UPDATE guardian_invitations SET status = 'expired' WHERE status = 'pending' AND expires_at < UTC_TIMESTAMP()"],
  ['teacher invitations expired', "UPDATE teacher_invitations SET status = 'expired' WHERE status = 'pending' AND expires_at < UTC_TIMESTAMP()"],
  ['old unused linking codes removed', `DELETE lc FROM linking_codes lc WHERE lc.expires_at < (UTC_TIMESTAMP() - INTERVAL 7 DAY)
     AND NOT EXISTS (SELECT 1 FROM linking_requests lr WHERE lr.linking_code_id = lc.id) AND NOT EXISTS (SELECT 1 FROM transfer_requests t WHERE t.linking_code_id = lc.id)`],
  ['old read notifications removed', "DELETE FROM notifications WHERE read_at IS NOT NULL AND read_at < (UTC_TIMESTAMP() - INTERVAL 180 DAY)"],
  // The sync table is the memory that stops a very late offline retry being applied twice, so it is kept for six months.
  ['old offline-sync records removed', "DELETE FROM offline_sync_records WHERE received_at < (UTC_TIMESTAMP() - INTERVAL 180 DAY)"],
];
async function run(db = pool) { const out = {}; for (const [label, sql] of STEPS) out[label] = (await db.query(sql))[0].affectedRows; return out; }
module.exports = { run, STEPS };
if (require.main === module) {
  run().then((r) => { for (const [k, v] of Object.entries(r)) console.log(`${String(v).padStart(6)}  ${k}`); }).catch((e) => { console.error('maintenance failed:', e.message); process.exitCode = 1; }).finally(() => pool.end());
}
