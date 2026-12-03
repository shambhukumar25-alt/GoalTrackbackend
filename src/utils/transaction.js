const mongoose = require('mongoose');
const env = require('../config/env');

/**
 * Runs fn(session) in a MongoDB transaction (Atlas = replica set, supported).
 * On a standalone dev mongod (no transactions) it falls back to non-transactional
 * execution -- NEVER in production.
 */
module.exports = async function withTransaction(fn) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => { result = await fn(session); });
    return result;
  } catch (err) {
    const unsupported = err.code === 20 || /Transaction numbers are only allowed/.test(err.message || '');
    if (unsupported && !env.isProd) return fn(null);
    throw err;
  } finally {
    session.endSession();
  }
};
