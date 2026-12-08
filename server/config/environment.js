'use strict';
require('dotenv').config();

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 3000,
  // CLIENT_ORIGIN may list several origins separated by commas. The first one is used in email links.
  clientOrigins: (process.env.CLIENT_ORIGIN || 'http://localhost:3000').split(',').map((x) => x.trim().replace(/\/$/, '')).filter(Boolean),
  db: {
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME || 'mathbridge',
    port: Number(process.env.DB_PORT) || 3306,
    connectionLimit: Number(process.env.DB_POOL_LIMIT) || 10,
  },
};
env.isProduction = env.nodeEnv === 'production';
env.clientOrigin = env.clientOrigins[0];
const crypto = require('crypto');
env.jwt = {
  accessSecret: process.env.JWT_ACCESS_SECRET || '',
  accessTtl: process.env.JWT_ACCESS_TTL || '15m',
  refreshDays: Number(process.env.REFRESH_TOKEN_DAYS) || 30,
};
env.auth = {
  rateLimitMax: Number(process.env.RATE_LIMIT_AUTH_MAX) || (env.nodeEnv === 'test' ? 10000 : 10),
};
const num = (v, d) => (Number.isFinite(Number(v)) && String(v).trim() !== '' ? Number(v) : d);
const T = env.nodeEnv === 'test';
// Rate limits. Schools often share ONE public IP address across a whole classroom, so limits that matter for security
// (login) are per account, and the per-IP caps are generous. Tune with the RATE_LIMIT_* variables.
env.rate = {
  general: num(process.env.RATE_LIMIT_GENERAL_MAX, T ? 100000 : 1500),     // all API requests, per IP, per 15 minutes
  loginIp: num(process.env.RATE_LIMIT_LOGIN_IP_MAX, T ? 100000 : 300),    // login attempts per IP
  loginAccount: num(process.env.RATE_LIMIT_LOGIN_MAX, T ? 100000 : 10),   // failed-or-not login attempts per IP + email
  sensitive: num(process.env.RATE_LIMIT_SENSITIVE_MAX, T ? 100000 : 30),  // register / reset / verify, per IP
  perUser: num(process.env.RATE_LIMIT_USER_MAX, T ? 100000 : 30),         // sensitive actions by a signed-in user
};
// How many reverse proxies sit in front of Node (0 = none). Wrong values let clients fake their IP and dodge rate limits.
env.trustProxy = /^\d+$/.test(process.env.TRUST_PROXY || '') ? Number(process.env.TRUST_PROXY) : (process.env.TRUST_PROXY || 0);
env.smtp = { host: process.env.SMTP_HOST || '', port: Number(process.env.SMTP_PORT) || 587,
  user: process.env.SMTP_USER || '', pass: process.env.SMTP_PASS || '', from: process.env.MAIL_FROM || 'MATHBRIDGE <no-reply@mathbridge.local>' };
if (!env.jwt.accessSecret) {
  if (env.isProduction) throw new Error('JWT_ACCESS_SECRET is required in production.');
  env.jwt.accessSecret = crypto.randomBytes(48).toString('hex'); // dev only: sessions reset on restart
  if (env.nodeEnv !== 'test') console.warn('[auth] JWT_ACCESS_SECRET not set: using a temporary secret (logins reset on restart).');
}

if (env.isProduction && !env.db.password) {
  throw new Error('Refusing to start in production with an empty DB_PASSWORD. Use a restricted DB account.');
}

module.exports = env;
