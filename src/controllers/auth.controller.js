const env = require('../config/env');
const asyncHandler = require('../utils/asyncHandler');
const { ok } = require('../utils/response');
const { loginWithGoogle } = require('../services/auth.service');
const { signToken, cookieOptions } = require('../middleware/auth');

const publicUser = (u) => {
  const result = {
    id: u._id,
    name: u.name,
    email: u.email,
    profilePhoto: u.profilePhoto,
    role: u.role,
    status: u.status,
    joiningDate: u.joiningDate,
    lastLogin: u.lastLogin,
  };
  if (['mentor', 'superMentor'].includes(u.role)) {
    Object.assign(result, {
      phone: u.phone,
      campus: u.campus,
      studentType: u.studentType,
      about: u.about,
      bio: u.about,
    });
  }
  return result;
};
exports.publicUser = publicUser;

exports.googleLogin = asyncHandler(async (req, res) => {
  const user = await loginWithGoogle(req.body.idToken);
  const token = signToken(user);
  res.cookie(env.COOKIE_NAME, token, { ...cookieOptions(), maxAge: env.JWT_EXPIRES_HOURS * 3600 * 1000 });
  ok(res, { user: publicUser(user), token, expiresInHours: env.JWT_EXPIRES_HOURS }, 'Login successful');
});
exports.me = asyncHandler(async (req, res) => ok(res, { user: publicUser(req.user) }));
exports.updateMe = asyncHandler(async (req, res) => {
  const { phone, campus, studentType, about, bio } = req.body;
  if (phone !== undefined) req.user.phone = phone;
  if (campus !== undefined) req.user.campus = campus;
  if (studentType !== undefined) req.user.studentType = studentType || undefined;
  if (about !== undefined || bio !== undefined) req.user.about = about ?? bio;
  await req.user.save();
  ok(res, { user: publicUser(req.user) }, 'Profile updated');
});
exports.logout = asyncHandler(async (req, res) => {
  res.clearCookie(env.COOKIE_NAME, cookieOptions());
  ok(res, null, 'Logged out');
});
