const Notification = require('../models/Notification');

/** notify(recipientIds, { title, message, type, kind, id }, session) -- skips empty/duplicate recipients. */
exports.notify = async (recipients, { title, message, type, kind, id }, session) => {
  const unique = [...new Set([].concat(recipients).filter(Boolean).map(String))];
  if (!unique.length) return [];
  return Notification.insertMany(
    unique.map((r) => ({ recipient: r, title, message, type, relatedEntity: kind ? { kind, id } : undefined })),
    { session: session || undefined },
  );
};
