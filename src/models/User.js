const { Schema, model } = require('mongoose');
const { ROLES, USER_STATUS, STUDENT_TYPES } = require('../config/constants');

const userSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  googleId: { type: String, unique: true, sparse: true, default: undefined },
  profilePhoto: { type: String, maxlength: 500 },
  phone: { type: String, trim: true, maxlength: 32 },
  campus: { type: String, trim: true, maxlength: 120 },
  studentType: { type: String, enum: STUDENT_TYPES, trim: true },
  about: { type: String, trim: true, maxlength: 2000 },
  role: { type: String, enum: ROLES, required: true, default: 'student' },
  status: { type: String, enum: USER_STATUS, required: true, default: 'active' },
  joiningDate: { type: Date, default: Date.now },
  lastLogin: Date,
}, { timestamps: true });

userSchema.index({ role: 1, status: 1, createdAt: -1 });
userSchema.set('toJSON', { transform: (d, r) => { delete r.__v; return r; } });
module.exports = model('User', userSchema);
