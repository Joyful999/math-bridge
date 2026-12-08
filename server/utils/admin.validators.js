'use strict';
const { z } = require('zod');
const { ageOn } = require('./validators');
const str = (n) => z.string().trim().min(1).max(n);
const email = z.string().trim().toLowerCase().email().max(190);
const emptyOptional = (schema) => z.preprocess((v) => v === '' ? undefined : v, schema.optional());
const learnerCreate = z.object({
  role: z.literal('learner'), first_name: str(80), last_name: str(80), email,
  date_of_birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  level: z.enum(['primary', 'secondary', 'tertiary']),
  class_code: emptyOptional(z.string().trim().max(20)),
  country: z.string().trim().max(80).default('Nigeria'),
  state: emptyOptional(z.string().trim().max(80)),
  guardian_email: emptyOptional(email),
}).superRefine((v, ctx) => {
  const age = ageOn(v.date_of_birth);
  if (Number.isNaN(age) || age < 3 || age > 110) ctx.addIssue({ code: 'custom', path: ['date_of_birth'], message: 'Enter a valid date of birth.' });
  else if (age < 18 && !v.guardian_email) ctx.addIssue({ code: 'custom', path: ['guardian_email'], message: 'A parent or guardian email is required for learners under 18.' });
});
const SETTINGS = {
  linking_code_ttl_minutes: { schema: z.number().int().min(5).max(60), description: 'Minutes a learner linking or transfer code stays valid (5 to 60).' },
  guardian_consent_policy_version: { schema: z.string().trim().min(1).max(20), description: 'Version label recorded with every guardian consent. Change it when the consent wording changes.' },
  registration_open: { schema: z.boolean(), description: 'When off, new learner, guardian and institution sign-ups are paused. Existing users are unaffected.' },
};
const READONLY = { minor_age_threshold: 'Age below which a learner needs a guardian. Fixed at 18 by the Nigeria Data Protection Act approach and built into the code.' };
module.exports = {
  SETTINGS, READONLY,
  reason: z.object({ reason: str(500) }),
  userCreate: z.discriminatedUnion('role', [
    learnerCreate,
    z.object({ role: z.literal('guardian'), first_name: str(80), last_name: str(80), email, phone: emptyOptional(z.string().trim().max(30)) }),
    z.object({
      role: z.enum(['teacher', 'school_admin']), first_name: str(80), last_name: str(80), email,
      phone: emptyOptional(z.string().trim().max(30)), institution_id: z.coerce.number().int().positive(),
    }),
  ]),
  userProfile: z.object({
    first_name: str(80), last_name: str(80),
    phone: z.string().trim().max(30).optional(),
    country: z.string().trim().max(80).optional(),
    state: z.string().trim().max(80).optional(),
  }).refine((o) => Object.keys(o).length, 'Nothing to update.'),
  institutionProfile: z.object({
    name: str(190), email, phone: z.string().trim().max(30).optional(),
    country: str(80), state: str(80), lga: z.string().trim().max(100).optional(),
    address: z.string().trim().max(255).optional(), website: z.string().trim().max(255).optional(),
  }).refine((o) => Object.keys(o).length, 'Nothing to update.'),
  institutionMember: z.object({ email, member_role: z.enum(['admin', 'teacher']) }),
  subject: z.object({ name: str(120) }), subjectPatch: z.object({ name: str(120).optional(), is_active: z.boolean().optional() }).refine((o) => Object.keys(o).length, 'Nothing to update.'),
  category: z.object({ name: str(120), kind: z.enum(['academic', 'technical']).default('technical'), availability: z.enum(['planned', 'available']).default('planned') }),
  categoryPatch: z.object({ name: str(120).optional(), kind: z.enum(['academic', 'technical']).optional(), availability: z.enum(['planned', 'available']).optional(), sort_order: z.number().int().min(0).max(1000).optional(),
    is_accredited: z.boolean().optional(), confirm_accreditation: z.boolean().optional() }).refine((o) => Object.keys(o).length, 'Nothing to update.'),
  levelPatch: z.object({ name: str(80) }), classCreate: z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,20}$/, 'Use 2 to 20 letters or digits.'), name: str(80) }), classPatch: z.object({ name: str(80) }),
  announcement: z.object({ title: str(120), body: str(1000), audience: z.enum(['all', 'learner', 'teacher', 'guardian', 'school_admin']) }),
  setting: (key) => z.object({ value: SETTINGS[key].schema }),
};
