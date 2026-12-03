const { z, opt } = require('./common');
const { STUDENT_TYPES } = require('../config/constants');
exports.googleLogin = { body: z.object({ idToken: z.string().min(20).max(4096) }) };
exports.updateProfile = {
  body: z.object({
    phone: opt(32),
    campus: opt(120),
    studentType: z.enum(STUDENT_TYPES).or(z.literal('')).optional(),
    about: opt(2000),
    bio: opt(2000),
  }).refine((fields) => Object.keys(fields).length > 0, 'No fields to update'),
};
