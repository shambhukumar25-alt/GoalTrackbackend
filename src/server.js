const mongoose = require('mongoose');
const env = require('./config/env');
const connectDB = require('./config/db');
const redis = require('./config/redis');
const app = require('./app');

(async () => {
  await connectDB(env.MONGODB_URI);
  // Make sure unique / partial indexes exist before serving traffic.
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  redis.connect();
  const server = app.listen(env.PORT, () => console.log(`GoalTrack API listening on :${env.PORT} (${env.NODE_ENV})`));

  const shutdown = (sig) => {
    console.log(`${sig} received, shutting down`);
    server.close(async () => {
      await Promise.all([mongoose.disconnect(), redis.disconnect()]);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  ['SIGTERM', 'SIGINT'].forEach((s) => process.on(s, () => shutdown(s)));
})().catch((e) => { console.error('Startup failed:', e); process.exit(1); });

process.on('unhandledRejection', (e) => { console.error('Unhandled rejection:', e); });
