'use strict';
const rateLimit = require('express-rate-limit');
const env = require('../config/environment');

const W = 15 * 60 * 1000;
const respond = (message) => (req, res) => res.status(429).json({ success: false, error: { code: 'RATE_LIMITED', message } });
const build = (limit, message, extra = {}) => rateLimit({ windowMs: W, limit, standardHeaders: 'draft-7', legacyHeaders: false, handler: respond(message), ...extra });

// Failed linking-code guesses are limited per institution (not per IP), so rotating IPs does not help an attacker.
const codeSubmit = build(env.nodeEnv === 'test' ? 10000 : 5, 'Too many invalid codes. Wait 15 minutes before trying again.', { skipSuccessfulRequests: true, keyGenerator: (req) => `inst:${req.inst ? req.inst.id : 'none'}`, validate: false });
const account = (req) => `${req.ip}|${String((req.body && req.body.email) || '').trim().toLowerCase().slice(0, 190)}`;

module.exports = {
  codeSubmit,
  general: build(env.rate.general, 'Too many requests. Please try again shortly.'),
  // Login: a cap per IP + email stops password guessing on one account, while a whole class behind one school IP can still sign in.
  loginIp: build(env.rate.loginIp, 'Too many sign-in attempts from this network. Please wait a few minutes.'),
  loginAccount: build(env.rate.loginAccount, 'Too many attempts for this account. Wait 15 minutes or reset your password.', { keyGenerator: account, validate: false }),
  // Public sensitive endpoints (register, verify, reset, invitations): per IP.
  strict: build(env.rate.sensitive, 'Too many attempts. Please wait before trying again.'),
  // Signed-in sensitive actions (codes, invitations, transfers): per user, so one learner cannot use up a whole school's allowance.
  perUser: build(env.rate.perUser, 'Too many attempts. Please wait before trying again.', { keyGenerator: (req) => `u:${req.user ? req.user.id : req.ip}`, validate: false }),
};
