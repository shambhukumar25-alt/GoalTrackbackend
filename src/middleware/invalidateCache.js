const cache = require('../utils/cache');

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

module.exports = (req, res, next) => {
  if (!MUTATING_METHODS.has(req.method)) return next();

  let invalidated = false;
  const invalidate = () => {
    if (invalidated) return;
    if (res.statusCode < 200 || res.statusCode >= 300) return;
    invalidated = true;
    cache.clear().catch((error) => console.error('Cache invalidation failed:', error));
  };
  res.once('finish', invalidate);
  res.once('close', invalidate);
  next();
};
