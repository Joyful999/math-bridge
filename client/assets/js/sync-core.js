// Pure helpers for the offline queue (no browser APIs), so they can be unit tested in Node.
export const MAX_BATCH = 20;
export const RETRYABLE_CODES = ['INTERNAL_ERROR', 'RATE_LIMITED'];

export function chunk(arr, n = MAX_BATCH) { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; }

// What to do with one server result: remove it from the queue, keep it for the user to look at, or try again later.
export function classify(result) {
  if (!result) return 'retry';
  if (result.status === 'applied' || result.status === 'duplicate') return 'done';
  if (result.status === 'rejected') return RETRYABLE_CODES.includes(result.error?.code) ? 'retry' : 'conflict';
  return 'retry';
}

const FRIENDLY = {
  MAX_ATTEMPTS: 'You had already used all attempts for this quiz, so this one was not counted.',
  ASSIGNMENT_CLOSED: 'The assignment was closed before this could be sent.',
  ALREADY_GRADED: 'This work had already been graded, so it was not changed.',
  NOT_FOUND: 'This item is no longer available.',
  QUIZ_ASSIGNMENT: 'This assignment is completed by taking its quiz.',
};
export const describeConflict = (error) => FRIENDLY[error?.code] || error?.message || 'This could not be saved.';

// Merge progress kept on the device with a newer local action. Time adds up, completion never reverts,
// and position follows the most recent action: the same rules the server applies.
export function mergeLocalProgress(local, next) {
  const cur = local || { last_section_position: 0, completed: false, time_pending: 0, updated_at: null };
  const newer = !cur.updated_at || (next.client_updated_at && next.client_updated_at >= cur.updated_at);
  return {
    last_section_position: newer ? next.last_section_position : cur.last_section_position,
    completed: !!(cur.completed || next.completed),
    time_pending: (cur.time_pending || 0) + (next.time_spent_delta || 0),
    updated_at: newer ? (next.client_updated_at || cur.updated_at) : cur.updated_at,
  };
}

// Build the server batch item from a queue entry.
export function toBatchItem(q) { return { client_uuid: q.id, kind: q.kind, ...q.payload }; }

export function summarise(items) {
  return { pending: items.filter((i) => i.status === 'pending').length, conflicts: items.filter((i) => i.status === 'conflict').length };
}
