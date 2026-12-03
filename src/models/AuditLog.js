const { Schema, model } = require('mongoose');

const s = new Schema({
  performedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  action: { type: String, required: true },
  entityType: { type: String, required: true },
  entityId: { type: Schema.Types.ObjectId },
  previousValue: Schema.Types.Mixed,
  newValue: Schema.Types.Mixed,
  timestamp: { type: Date, default: Date.now },
}, { versionKey: false });

s.index({ entityType: 1, entityId: 1, timestamp: -1 });
s.index({ performedBy: 1, timestamp: -1 });
s.index({ action: 1, timestamp: -1 });
s.index({ timestamp: -1 });
module.exports = model('AuditLog', s);
