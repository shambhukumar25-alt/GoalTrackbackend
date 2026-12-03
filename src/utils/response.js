exports.ok = (res, data = null, message = 'Success', status = 200, meta) => {
  const body = { success: true, message, data };
  if (meta) body.meta = meta;
  return res.status(status).json(body);
};
exports.created = (res, data, message = 'Created') => exports.ok(res, data, message, 201);
