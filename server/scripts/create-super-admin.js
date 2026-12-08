'use strict';
// One-time CLI. Never exposed over HTTP. Usage: ADMIN_EMAIL=.. ADMIN_PASSWORD=.. npm run admin:create
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { pool, withTransaction } = require('../config/database');
const { schemas } = require('../utils/validators');

(async () => {
  const r = schemas.login.safeParse({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
  const strong = (process.env.ADMIN_PASSWORD || '').length >= 12 && /[A-Za-z]/.test(process.env.ADMIN_PASSWORD) && /\d/.test(process.env.ADMIN_PASSWORD);
  if (!r.success || !strong) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (12+ chars, letters and numbers).');
  const { email, password } = r.data;
  const hash = await bcrypt.hash(password, 12);
  await withTransaction(async (c) => {
    const [ex] = await c.query('SELECT id FROM users WHERE email = ?', [email]);
    if (ex.length) throw new Error('A user with that email already exists.');
    const [u] = await c.query("INSERT INTO users (public_id, email, password_hash, status, email_verified_at) VALUES (?,?,?, 'active', UTC_TIMESTAMP())", [crypto.randomUUID(), email, hash]);
    await c.query("INSERT INTO user_profiles (user_id, first_name, last_name) VALUES (?, 'Platform', 'Admin')", [u.insertId]);
    await c.query("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = 'super_admin'", [u.insertId]);
    await c.query("INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id) VALUES (NULL, 'super_admin.created_via_cli', 'user', ?)", [u.insertId]);
  });
  console.log(`Super admin created: ${email}. Now remove ADMIN_PASSWORD from your .env.`);
})().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => pool.end());
