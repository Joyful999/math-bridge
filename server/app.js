'use strict';
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const env = require('./config/environment');
const limiter = require('./middleware/rateLimiter');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', env.trustProxy);   // see TRUST_PROXY in .env.example

app.use(helmet());
// Browsers on another origin (for example Live Server on :5500) may call the API only if the origin is listed in CLIENT_ORIGIN.
// In development any localhost / 127.0.0.1 origin is accepted. In production only the listed origins are.
const localDev = (o) => !env.isProduction && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
app.use(cors({ origin: (origin, cb) => cb(null, !origin || env.clientOrigins.includes(origin) || localDev(origin)), credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
// Logs never include the query string: verification and reset links carry one-time tokens there.
morgan.token('safe-url', (req) => String(req.originalUrl || req.url).split('?')[0]);
if (env.nodeEnv !== 'test') app.use(morgan(env.isProduction ? ':remote-addr - :method :safe-url :status :res[content-length] - :response-time ms' : ':method :safe-url :status :response-time ms'));

// Versioned API
const api = express.Router();
api.use(limiter.general);
api.use('/health', require('./routes/health.routes'));
api.use('/auth', require('./routes/auth.routes'));
api.use('/learner', require('./routes/learner.routes'));
api.use('/admin', require('./routes/admin.routes'));
api.use('/me', require('./routes/account.routes'));
api.use('/guardian', require('./routes/guardian.routes'));
api.use('/notifications', require('./routes/notification.routes'));
api.use('/school', require('./routes/school.routes'));
api.use('/teacher', require('./routes/teacher.routes'));
api.use('/', require('./routes/institution.routes'));
api.use('/', require('./routes/catalog.routes'));
app.use('/api/v1', api);
app.use('/api', notFound); // unknown API paths get the JSON envelope, not HTML

// Static client (dev convenience; use a web server/CDN in production)
app.use(express.static(path.join(__dirname, '..', 'client'), {
  setHeaders: (res, file) => {
    if (file.endsWith('service-worker.js')) res.setHeader('Cache-Control', 'no-cache');   // browsers must always re-check the worker
    if (file.endsWith('manifest.json')) res.type('application/manifest+json');
  },
}));

app.use(notFound);
app.use(errorHandler);

module.exports = app;
