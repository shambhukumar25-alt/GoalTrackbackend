const { Schema, model } = require('mongoose');
const { ASSIGNMENT_TYPES, ASSIGNMENT_STATUS } = require('../config/constants');

const s = new Schema({
  type: { type: String, enum: ASSIGNMENT_TYPES, required: true },
  student: { type: Schema.Types.ObjectId, ref: 'User' },          // student_mentor only
  mentor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  superMentor: { type: Schema.Types.ObjectId, ref: 'User' },      // mentor_supermentor only
  assignedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  startDate: { type: Date, required: true, default: Date.now },
  endDate: Date,
  status: { type: String, enum: ASSIGNMENT_STATUS, default: 'active' },
}, { timestamps: { createdAt: true, updatedAt: true } });

// DB-level guarantees: one ACTIVE mentor per student, one ACTIVE super mentor per mentor.
s.index({ student: 1 }, { unique: true, partialFilterExpression: { type: 'student_mentor', status: 'active' } });
s.index({ mentor: 1 }, { unique: true, partialFilterExpression: { type: 'mentor_supermentor', status: 'active' } });
s.index({ mentor: 1, type: 1, status: 1 });
s.index({ superMentor: 1, type: 1, status: 1 });
s.index({ status: 1, startDate: -1 });
s.index({ startDate: -1 });
module.exports = model('Assignment', s);
