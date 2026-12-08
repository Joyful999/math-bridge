'use strict';
const TYPES = ['account', 'school_link', 'data_sharing', 'transfer'];
// rows: every consent row for ONE learner from VERIFIED guardians only, each {id, guardian_id, consent_type, status}.
// Consent is append-only; the newest row per guardian and type is that guardian's current position.
// A type is effectively granted only if at least one guardian has granted it and none has withdrawn it:
// any guardian can withdraw (protects the child), and a newly added guardian with no opinion does not cancel it.
function effectiveConsent(rows) {
  const latest = new Map();
  for (const r of rows) { const k = `${r.guardian_id}:${r.consent_type}`; if (!latest.has(k) || latest.get(k).id < r.id) latest.set(k, r); }
  const out = Object.fromEntries(TYPES.map((t) => [t, false])); const revoked = new Set();
  for (const r of latest.values()) { if (r.status === 'revoked') revoked.add(r.consent_type); else if (r.status === 'granted') out[r.consent_type] = true; }
  for (const t of revoked) out[t] = false;
  return out;
}
module.exports = { TYPES, effectiveConsent };
