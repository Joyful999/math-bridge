'use strict';
const authenticate = require('./authenticate');

module.exports = (req, res, next) => req.headers.authorization ? authenticate(req, res, next) : next();
