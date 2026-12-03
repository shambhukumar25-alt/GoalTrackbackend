const { Schema, model } = require('mongoose');
const { LEAVE_CATEGORIES, LEAVE_STATUS } = require('../config/constants');

const s = new Schema({
  student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  leaveType: { type: String, enum: LEAVE_CATEGORIES, required: true },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  totalDays: { type: Number, required: true, min: 1 },
  reason: { type: String, required: true, trim: true, maxlength: 2000 },
  additionalDetails: { type: String, trim: true, maxlength: 3000 },
  supportingDocument: { _id: false, filename: String, originalName: String, mimeType: String, size: Number },
  status: { type: String, enum: LEAVE_STATUS, default: 'pending_mentor_approval' },
  reviews: [{                       // append-only review trail
    _id: false,
    reviewer: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewerRole: String, action: String, comments: String, rejectionReason: String,
    reviewedAt: { type: Date, default: Date.now },
  }],
}, { timestamps: true });

s.index({ student: 1, startDate: -1 });
s.index({ student: 1, createdAt: -1 });
s.index({ status: 1, createdAt: -1 });
s.index({ 'supportingDocument.filename': 1 }, { sparse: true });
s.set('toJSON', { transform: (d, r) => { delete r.__v; return r; } });
module.exports = model('LeaveApplication', s);
