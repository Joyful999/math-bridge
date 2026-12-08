'use strict';
const router = require('express').Router();
const env = require('../config/environment');
const svc = require('../services/auth.service');
const validate = require('../middleware/validate');
const authenticate = require('../middleware/authenticate');
const { strict, loginIp, loginAccount } = require('../middleware/rateLimiter');
const { schemas, pickRegister } = require('../utils/validators');
const { ok, ApiError } = require('../utils/response');

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const COOKIE = 'mb_rt';
const cookieOpts = { httpOnly: true, sameSite: 'strict', secure: env.isProduction, path: '/api/v1/auth' };
const ctx = (req) => ({ ip: req.ip, userAgent: req.get('user-agent') });
const setRt = (res, t) => res.cookie(COOKIE, t, { ...cookieOpts, maxAge: env.jwt.refreshDays * 86400000 });

// CSRF defence for cookie-based endpoints: SameSite=Strict plus a custom header that cross-site forms cannot send.
const requireClientHeader = (req, res, next) =>
  req.get('x-mb-client') === 'web' ? next() : next(new ApiError(403, 'FORBIDDEN', 'Missing client header.'));

const GENERIC = 'If that email can be used, we have sent instructions to it.';

router.post('/register', strict, require('../middleware/registrationOpen'), validate((req) => pickRegister(req.body)), wrap(async (req, res) => {
  await svc.register(req.body);
  ok(res, { message: 'If this email is available, a welcome email has been sent. You can log in once your account is registered.' }, undefined, 201); // identical for new and existing emails
}));
router.post('/verify-email', strict, validate(schemas.token), wrap(async (req, res) => { await svc.verifyEmail(req.body.token); ok(res, { message: 'Email verified. You can log in now.' }); }));
router.post('/resend-verification', strict, validate(schemas.email), wrap(async (req, res) => { await svc.resendVerification(req.body.email); ok(res, { message: GENERIC }); }));
router.post('/login', loginIp, loginAccount, validate(schemas.login), wrap(async (req, res) => {
  const r = await svc.login(req.body.email, req.body.password, ctx(req));
  setRt(res, r.refreshToken); ok(res, { access_token: r.accessToken, user: r.user });
}));
router.post('/refresh', requireClientHeader, wrap(async (req, res) => {
  try { const r = await svc.refresh(req.cookies[COOKIE], ctx(req)); setRt(res, r.refreshToken); ok(res, { access_token: r.accessToken, user: r.user }); }
  catch (e) { res.clearCookie(COOKIE, cookieOpts); throw e; }
}));
router.post('/logout', requireClientHeader, wrap(async (req, res) => { await svc.logout(req.cookies[COOKIE]); res.clearCookie(COOKIE, cookieOpts); ok(res, { message: 'Logged out.' }); }));
router.post('/forgot-password', strict, validate(schemas.email), wrap(async (req, res) => { await svc.forgotPassword(req.body.email); ok(res, { message: GENERIC }); }));
router.post('/reset-password', strict, validate(schemas.reset), wrap(async (req, res) => { await svc.resetPassword(req.body.token, req.body.password); ok(res, { message: 'Password updated. Log in with your new password.' }); }));
router.get('/me', authenticate, wrap(async (req, res) => ok(res, await svc.me(req.user.id))));

module.exports = router;
