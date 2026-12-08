'use strict';
const { z } = require('zod');
const { TYPES } = require('./consent');
const email = z.string().trim().toLowerCase().email().max(190);
module.exports = {
  token: z.object({ token: z.string().min(20).max(200) }),
  accept: z.object({ token: z.string().min(20).max(200), relationship: z.enum(['mother', 'father', 'guardian', 'other']),
    consents: z.object({ account: z.literal(true, { errorMap: () => ({ message: 'Consent to the child\'s account is required to link.' }) }), school_link: z.boolean().default(false), data_sharing: z.boolean().default(false), transfer: z.boolean().default(false) }) }),
  consent: z.object({ granted: z.boolean() }),
  consentType: z.enum(TYPES),
  invite: z.object({ email }),
  prefs: z.object({ preferences: z.array(z.object({ type: z.string().max(50), in_app: z.boolean() })).max(50) }),
};
