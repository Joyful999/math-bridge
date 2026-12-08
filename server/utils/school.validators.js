'use strict';
const { z } = require('zod');
const { schemas } = require('./validators');
const str = (n) => z.string().trim().min(1).max(n);
const opt = (n) => z.string().trim().max(n).optional();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const TYPES = ['primary_school', 'secondary_school', 'university', 'polytechnic', 'college_of_education', 'other_higher'];
const institutionFields = { name: str(190), type: z.enum(TYPES), email: z.string().trim().toLowerCase().email().max(190), phone: opt(30), country: z.string().trim().max(80).default('Nigeria'),
  state: str(80), lga: opt(100), address: opt(255), website: z.string().trim().url().max(255).optional() };
const registerInstitution = z.object({
  ...institutionFields,
  admin: z.object({ first_name: str(80), last_name: str(80), email: schemas.login.shape.email, password: schemas.reset.shape.password, phone: opt(30) }),
});
const updateInstitution = z.object({ ...institutionFields }).partial().omit({ type: true, email: true }).refine((o) => Object.keys(o).length > 0, 'Nothing to update.');
const session = z.object({ name: str(60), starts_on: date, ends_on: date }).refine((s) => s.starts_on < s.ends_on, { message: 'End date must be after start date.', path: ['ends_on'] });
const department = z.object({ name: str(120) });
const programme = z.object({ name: str(150), department_id: z.number().int().positive().optional() });
const klass = z.object({ name: str(80), academic_session_id: z.number().int().positive(), class_code: z.string().max(20).optional(), department_id: z.number().int().positive().optional(), programme_id: z.number().int().positive().optional() });
const classSubject = z.object({ subject_slug: str(80) });
const invite = z.object({ email: z.string().trim().toLowerCase().email().max(190), first_name: str(80), last_name: str(80) });
const assignment = z.object({ membership_id: z.number().int().positive(), class_id: z.number().int().positive(), subject_slug: str(80) });
const accept = z.object({ token: z.string().min(20).max(200), password: schemas.reset.shape.password.optional() });
const reason = z.object({ reason: str(500) });
module.exports = { TYPES, registerInstitution, updateInstitution, session, department, programme, klass, classSubject, invite, assignment, accept, reason };
