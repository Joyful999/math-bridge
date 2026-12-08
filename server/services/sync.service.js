'use strict';
// Batch endpoint for work done offline. Each item has its own client_uuid, so a retry (or two tabs syncing at once) can never
// apply the same work twice, and one bad item never blocks the rest. Grading and score maths stay on the server.
const { z } = require('zod');
const { pool } = require('../config/database');
const { ApiError } = require('../utils/response');
const L = require('./learning.service');
const Q = require('./quiz.service');
const A = require('./assessment.service');
const cv = require('../utils/content.validators');
const av = require('../utils/assessment.validators');

const KIND = { progress: 'lesson_progress', quiz_attempt: 'quiz_attempt', assignment: 'assignment_submission' };
const uuid = z.string().uuid();
const bad = (field, message) => new ApiError(400, 'VALIDATION_FAILED', message, { [field]: message });
const parse = (schema, data) => { const r = schema.safeParse(data); if (!r.success) throw new ApiError(400, 'VALIDATION_FAILED', r.error.issues[0].message, { [r.error.issues[0].path.join('.') || '_']: r.error.issues[0].message }); return r.data; };
const record = (userId, id, kind, status, message, item) => pool.query('INSERT IGNORE INTO offline_sync_records (user_id, client_uuid, kind, payload, status, error_message) VALUES (?,?,?,?,?,?)',
  [userId, id, KIND[kind], JSON.stringify(item).slice(0, 60000), status, message ? String(message).slice(0, 250) : null]);

async function one(learner, userId, it) {
  const id = it.client_uuid;
  if (!uuid.safeParse(id).success) return { client_uuid: String(id ?? ''), status: 'rejected', error: { code: 'VALIDATION_FAILED', message: 'A valid client_uuid is required.' } };
  if (!KIND[it.kind]) return { client_uuid: id, status: 'rejected', error: { code: 'VALIDATION_FAILED', message: 'Unknown item kind.' } };
  try {
    let out;
    if (it.kind === 'progress') {
      const d = parse(cv.progress, { client_uuid: id, last_section_position: it.last_section_position, time_spent_delta: it.time_spent_delta ?? 0, completed: it.completed, client_updated_at: it.client_updated_at });
      const r = await L.saveProgress(learner.id, userId, String(it.slug || ''), d); out = { status: r.duplicate ? 'duplicate' : 'applied' };
    } else if (it.kind === 'quiz_attempt') {
      const d = parse(cv.attempt, { client_uuid: id, answers: it.answers });
      const r = await Q.submit(learner.id, Number(it.quiz_id) || 0, d); out = { status: r.duplicate ? 'duplicate' : 'applied', result: r };
    } else {
      const d = parse(av.submit, { client_uuid: id, body: it.body });
      const r = await A.submit(learner.id, Number(it.assignment_id) || 0, d); out = { status: r.duplicate ? 'duplicate' : 'applied', result: { status: r.status, late: r.late } };
    }
    await record(userId, id, it.kind, out.status === 'duplicate' ? 'duplicate' : 'applied', null, it);
    return { client_uuid: id, ...out };
  } catch (e) {
    if (e instanceof ApiError) { await record(userId, id, it.kind, 'rejected', e.message, it); return { client_uuid: id, status: 'rejected', error: { code: e.code, message: e.message } }; }
    console.error('[sync]', e); // unexpected: report as retryable and record nothing, so the client tries again
    return { client_uuid: id, status: 'rejected', error: { code: 'INTERNAL_ERROR', message: 'Temporary problem. Will retry.' } };
  }
}
async function processBatch(learner, userId, items) {
  const results = []; for (const it of items) results.push(await one(learner, userId, it)); // in order: a progress item can depend on an earlier one
  return results;
}
module.exports = { processBatch };
