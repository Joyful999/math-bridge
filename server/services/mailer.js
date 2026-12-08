'use strict';
const env = require('../config/environment');

const outbox = []; // test hook: captured messages when NODE_ENV=test
let transport = null;

async function send({ to, subject, text }) {
  if (env.nodeEnv === 'test') { outbox.push({ to, subject, text }); return; }
  if (!env.smtp.host) { // development: print instead of sending
    console.log(`\n[mail:dev] To: ${to}\n[mail:dev] Subject: ${subject}\n${text}\n`);
    return;
  }
  if (!transport) {
    let nodemailer; try { nodemailer = require('nodemailer'); } catch { throw new Error('SMTP_HOST is set but nodemailer is not installed. Run: npm install nodemailer'); }
    transport = nodemailer.createTransport({ host: env.smtp.host, port: env.smtp.port, secure: env.smtp.port === 465,
      auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined });
  }
  await transport.sendMail({ from: env.smtp.from, to, subject, text });
}
// Never let a mail failure break a request: log and move on.
const safeSend = (m) => send(m).catch((e) => console.error('[mail] failed:', e.message));

const link = (page, token) => `${env.clientOrigin}/${page}?token=${encodeURIComponent(token)}`;
module.exports = {
  outbox,
  welcome: (to, name) => safeSend({ to, subject: 'Welcome to MATHBRIDGE', text: `Hello ${name},\n\nWelcome to MATHBRIDGE! Your account is ready, and you can log in now:\n${env.clientOrigin}/\n\nWe are glad to have you with us.` }),
  verifyEmail: (to, name, token) => safeSend({ to, subject: 'Verify your MATHBRIDGE email', text: `Hello ${name},\n\nConfirm your email to activate your account:\n${link('verify-email.html', token)}\n\nThis link expires in 24 hours. If you did not sign up, ignore this email.` }),
  alreadyRegistered: (to) => safeSend({ to, subject: 'MATHBRIDGE sign-up attempt', text: `Someone tried to register with this email, but an account already exists.\nIf it was you, log in or reset your password:\n${env.clientOrigin}/\n\nIf not, you can ignore this email.` }),
  resetPassword: (to, token) => safeSend({ to, subject: 'Reset your MATHBRIDGE password', text: `Reset your password here:\n${link('reset-password.html', token)}\n\nThis link expires in 1 hour and works once. If you did not ask for this, ignore this email.` }),
  teacherInvite: (to, inst, token) => safeSend({ to, subject: `${inst} invited you to MATHBRIDGE`, text: `${inst} has invited you to join MATHBRIDGE as a teacher.\nAccept here:\n${link('accept-invite.html', token)}\n\nThe link expires in 7 days.` }),
  institutionDecision: (to, inst, approved, reason) => safeSend({ to, subject: `MATHBRIDGE: ${inst} ${approved ? 'approved' : 'not approved'}`, text: approved ? `${inst} is now verified on MATHBRIDGE. You can set up classes and invite teachers.` : `${inst} could not be verified yet.\nReason: ${reason}\nYou can update your documents and contact support.` }),
  guardianInvite: (to, childName, token) => safeSend({ to, subject: `${childName} listed you as a parent or guardian on MATHBRIDGE`, text: `${childName} registered on MATHBRIDGE and listed you as their parent or guardian.\n\n1. Register at ${env.clientOrigin}/ using THIS email address and choose "Parent or guardian" (skip if you already have an account).\n2. Log in, then open this link to review and give your consent:\n${link('accept-guardian.html', token)}\n\nThe link expires in 14 days. If you do not know this child, ignore this email.` }),
};
