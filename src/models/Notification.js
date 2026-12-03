const { Schema, model } = require('mongoose');
const { NOTIFICATION_TYPES } = require('../config/constants');

const s = new Schema({
  recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, required: true, maxlength: 200 },
  message: { type: String, required: true, maxlength: 1000 },
  type: { type: String, enum: NOTIFICATION_TYPES, required: true },
  relatedEntity: { _id: false, kind: String, id: Schema.Types.ObjectId },
  isRead: { type: Boolean, default: false },
}, { timestamps: { createdAt: true, updatedAt: false } });

s.index({ recipient: 1, isRead: 1, createdAt: -1 });
module.exports = model('Notification', s);
