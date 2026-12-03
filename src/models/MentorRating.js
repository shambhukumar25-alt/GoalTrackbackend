const { Schema, model } = require('mongoose');
const c = { type: Number, required: true, min: 1, max: 5 };

const s = new Schema({
  mentor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  superMentor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  monitoringConsistency: c, goalReviewConsistency: c, feedbackQuality: c,
  studentProgressMonitoring: c, timelyApprovals: c, studentSupport: c,
  overallRating: { type: Number, min: 1, max: 5 },
  feedback: { type: String, trim: true, maxlength: 3000 },
  date: { type: Date, required: true },
}, { timestamps: { createdAt: true, updatedAt: false } });

s.index({ mentor: 1, superMentor: 1, date: 1 }, { unique: true });
module.exports = model('MentorRating', s);
