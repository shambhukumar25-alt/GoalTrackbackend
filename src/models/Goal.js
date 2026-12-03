const { Schema, model } = require('mongoose');
const { GOAL_STATUS, GOAL_PRIORITY } = require('../config/constants');

const attachment = new Schema({ filename: String, originalName: String, mimeType: String, size: Number }, { _id: false });

const goalSchema = new Schema({
  student: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  ownerRole: { type: String, enum: ['student', 'mentor', 'superMentor'], default: 'student', index: true },
  title: { type: String, required: true, trim: true, maxlength: 200 },
  description: { type: String, required: true, trim: true, maxlength: 5000 },
  category: { type: String, required: true, trim: true, maxlength: 80 },
  targetDate: { type: Date, required: true },
  estimatedTime: { type: String, trim: true, maxlength: 100 },
  priority: { type: String, enum: GOAL_PRIORITY, default: 'medium' },
  additionalNotes: { type: String, trim: true, maxlength: 3000 },
  status: { type: String, enum: GOAL_STATUS, default: 'draft', index: true },
  statusHistory: [{
    _id: false,
    from: String, to: String,
    changedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    note: String,
    changedAt: { type: Date, default: Date.now },
  }],
  // completion (separate from approval)
  completionDescription: { type: String, trim: true, maxlength: 5000 },
  whatILearned: { type: String, trim: true, maxlength: 5000 },
  supportingLink: { type: String, trim: true, maxlength: 500 },
  supportingAttachment: attachment,
  completionVerification: { type: String, enum: ['none', 'pending', 'verified', 'rejected'], default: 'none' },
  completionSubmittedAt: Date,
  verifiedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  completionDate: Date,
}, { timestamps: true });

goalSchema.index({ student: 1, ownerRole: 1, status: 1, createdAt: -1 });
goalSchema.index({ 'supportingAttachment.filename': 1 }, { sparse: true });
goalSchema.set('toJSON', { transform: (d, r) => { delete r.__v; return r; } });
module.exports = model('Goal', goalSchema);
