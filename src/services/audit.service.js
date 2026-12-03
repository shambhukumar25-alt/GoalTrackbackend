const AuditLog = require('../models/AuditLog');

exports.audit = async ({ user, action, entityType, entityId, previousValue, newValue }, session) => {
  await AuditLog.create([{
    performedBy: user._id || user, action, entityType, entityId, previousValue, newValue,
  }], { session: session || undefined });
};
