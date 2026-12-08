'use strict';
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/environment');

const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
// Opaque random token: raw goes to the user, only the hash is stored.
const newToken = () => { const raw = crypto.randomBytes(32).toString('base64url'); return { raw, hash: sha256(raw) }; };
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L
const newPlatformId = () => 'MB-' + Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
const signAccess = (user) => jwt.sign({ roles: user.roles }, env.jwt.accessSecret,
  { subject: String(user.id), expiresIn: env.jwt.accessTtl, algorithm: 'HS256' });
const verifyAccess = (t) => jwt.verify(t, env.jwt.accessSecret, { algorithms: ['HS256'] });

module.exports = { sha256, newToken, newPlatformId, signAccess, verifyAccess };
