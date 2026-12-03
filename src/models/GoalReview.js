const { Schema, model } = require('mongoose');
const { REVIEW_ACTIONS } = require('../config/constants');

// Append-only: no update/delete code paths exist; hooks below block accidental overwrites.
const s = new Schema({
  goal: { type: Schema.Types.ObjectId, ref: 'Goal', required: true },
  reviewer: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  reviewerRole: { type: String, enum: ['mentor', 'superMentor', 'admin'], required: true },
  action: { type: String, enum: REVIEW_ACTIONS, required: true },
  comments: { type: String, trim: true, maxlength: 3000 },
  rejectionReason: { type: String, trim: true, maxlength: 3000 },
  reviewedAt: { type: Date, default: Date.now },
}, { versionKey: false });

s.index({ goal: 1, reviewedAt: 1 });

for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
  s.pre(op, function () { throw new Error('GoalReview records are immutable'); });
}
s.pre('save', function (next) { if (!this.isNew) return next(new Error('GoalReview records are immutable')); next(); });
module.exports = model('GoalReview', s);
