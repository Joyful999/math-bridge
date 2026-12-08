'use strict';
const app = require('./app');
const env = require('./config/environment');
const { ping, pool } = require('./config/database');

const server = app.listen(env.port, async () => {
  console.log(`MATHBRIDGE is running: http://localhost:${env.port}   (connection check: http://localhost:${env.port}/connect.html)`);
  try { await ping(); console.log(`Database "${env.db.database}" connected.`); }
  catch (e) { console.warn(`Database not reachable (${e.code || e.message}). Start MySQL in XAMPP and run: npm run db:init`); }
});

const shutdown = () => server.close(() => pool.end().then(() => process.exit(0)));
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
