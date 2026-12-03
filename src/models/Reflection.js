const { Schema, model } = require('mongoose');
const r = (max = 3000) => ({ type: String, trim: true, maxlength: max });

const s = new Schema({
  student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  date: { type: Date, required: true },
  whatILearned: { ...r(), required: true },
  whatICompleted: { ...r(), required: true },
  difficulties: r(),
  improvements: r(),
  tomorrowPlan: r(),
  selfRating: { type: Number, min: 1, max: 5 },
  mentorComments: r(),
  mentorCommentedAt: Date,
  superMentorComments: r(),
  superMentorCommentedAt: Date,
}, { timestamps: true });

s.index({ student: 1, date: -1 }, { unique: true }); // one reflection per student per day
s.set('toJSON', { transform: (d, x) => { delete x.__v; return x; } });
module.exports = model('Reflection', s);
