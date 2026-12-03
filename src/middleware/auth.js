const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

const JWT_OPTS = { algorithms: ['HS256'], issuer: 'goaltrack', audience: 'goaltrack-api' };

exports.signToken = (user) =>
  jwt.sign({ sub: String(user._id) }, env.JWT_SECRET, {
    algorithm: 'HS256', issuer: 'goaltrack', audience: 'goaltrack-api',
    expiresIn: `${env.JWT_EXPIRES_HOURS}h`,
  });

exports.cookieOptions = () => ({
  httpOnly: true,
  secure: env.isProd,
  sameSite: env.COOKIE_SAME_SITE || (env.isProd ? 'none' : 'lax'),
  path: '/',
});

/** Verifies JWT, then loads the CURRENT user (role/status always come from the DB, never the token). */
exports.authenticate = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization;
  const token = req.cookies?.[env.COOKIE_NAME] || (header?.startsWith('Bearer ') ? header.slice(7) : null);
  if (!token) throw new ApiError(401, 'Authentication required');
  let decoded;
  try { decoded = jwt.verify(token, env.JWT_SECRET, JWT_OPTS); }
  catch { throw new ApiError(401, 'Invalid or expired session'); }
  const user = await User.findById(decoded.sub);
  if (!user) throw new ApiError(401, 'Invalid session');
  if (user.status !== 'active') throw new ApiError(403, 'Account is inactive');
  req.user = user;
  next();
});

exports.authorize = (...roles) => (req, res, next) =>
  roles.includes(req.user?.role) ? next() : next(new ApiError(403, 'You do not have permission to perform this action'));

/** CSRF defence for cookie auth: reject unsafe requests coming from a non-allowed Origin. */
exports.originGuard = (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && !env.ALLOWED_ORIGINS.includes(origin.replace(/\/$/, ''))) {
    return next(new ApiError(403, 'Origin not allowed'));
  }
  next();
};
