'use strict';
const crypto = require('crypto');
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L
const newCode = () => Array.from({ length: 8 }, () => ALPHA[crypto.randomInt(ALPHA.length)]).join('');
const normalise = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const display = (c) => `${c.slice(0, 4)}-${c.slice(4)}`;
const hashCode = (c) => crypto.createHash('sha256').update(normalise(c)).digest('hex');
const SCOPES = ['progress', 'assessment_results', 'lesson_history', 'transfer_summary']; // profile_basic is implied by a link and cannot be toggled
module.exports = { newCode, normalise, display, hashCode, SCOPES };
