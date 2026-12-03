const rateLimit = require('express-rate-limit');
const mk = (windowMs, limit, message) => rateLimit({
  windowMs, limit, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { success: false, message },
});
exports.globalLimiter = mk(15 * 60 * 1000, 600, 'Too many requests, please try again later');
exports.authLimiter = mk(15 * 60 * 1000, 20, 'Too many login attempts, please try again later');
