'use strict';
const { z } = require('zod');

const email = z.string().trim().toLowerCase().email().max(190);
const password = z.string().min(8, 'Use at least 8 characters.').max(72, 'Use at most 72 characters.')
  .regex(/[A-Za-z]/, 'Include at least one letter.').regex(/\d/, 'Include at least one number.');
const name = z.string().trim().min(1).max(80);

const ageOn = (iso, now = new Date()) => {
  const d = new Date(iso + 'T00:00:00Z'); let a = now.getUTCFullYear() - d.getUTCFullYear();
  const m = now.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < d.getUTCDate())) a--;
  return a;
};

const learner = z.object({
  role: z.literal('learner'), first_name: name, last_name: name, email, password,
  date_of_birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), level: z.enum(['primary', 'secondary', 'tertiary']),
  class_code: z.string().max(20).optional(), country: z.string().trim().max(80).default('Nigeria'),
  state: z.string().trim().max(80).optional(), interests: z.array(z.string().trim().max(60)).max(10).optional(),
  guardian_email: email.optional(),
}).superRefine((v, ctx) => {
  const age = ageOn(v.date_of_birth);
  if (Number.isNaN(age) || age < 3 || age > 110) ctx.addIssue({ code: 'custom', path: ['date_of_birth'], message: 'Enter a valid date of birth.' });
  else if (age < 18 && !v.guardian_email) ctx.addIssue({ code: 'custom', path: ['guardian_email'], message: 'A parent or guardian email is required for learners under 18.' });
});
const guardian = z.object({ role: z.literal('guardian'), first_name: name, last_name: name, email, password, phone: z.string().trim().max(30).optional() });

const schemas = {
  registerLearner: learner, registerGuardian: guardian,
  login: z.object({ email, password: z.string().min(1).max(72) }),
  email: z.object({ email }),
  token: z.object({ token: z.string().min(20).max(200) }),
  reset: z.object({ token: z.string().min(20).max(200), password }),
};
// Role is whitelisted here: only learner/guardian can self-register. Staff roles come via invitation (Stage 5), admin via CLI.
const pickRegister = (body) => (body && body.role === 'guardian' ? schemas.registerGuardian : schemas.registerLearner);

module.exports = { schemas, pickRegister, ageOn };
