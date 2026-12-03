const fs = require('fs');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');

exports.notFound = (req, res, next) => next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));

// eslint-disable-next-line no-unused-vars
exports.errorHandler = (err, req, res, next) => {
  if (req.file?.path) fs.unlink(req.file.path, () => {}); // discard upload on failed request

  let status = err.statusCode || 500;
  let message = err.message;
  let errors = err.errors;

  if (err.name === 'ValidationError' && err.errors) {
    status = 400; message = 'Validation failed';
    errors = Object.values(err.errors).map((e) => ({ path: e.path, message: e.message }));
  } else if (err.name === 'CastError') { status = 400; message = `Invalid ${err.path}`; }
  else if (err.code === 11000) { status = 409; message = 'Duplicate record'; errors = [{ fields: Object.keys(err.keyPattern || {}) }]; }
  else if (err.name === 'MulterError') {
    status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    message = err.code === 'LIMIT_FILE_SIZE' ? `File too large (max ${env.MAX_UPLOAD_MB}MB)` : err.message;
  } else if (err.type === 'entity.parse.failed') { status = 400; message = 'Malformed JSON body'; }
  else if (!err.isOperational && status === 500) {
    console.error(err);
    message = 'Internal server error';
    errors = undefined;
  }
  const body = { success: false, message };
  if (errors) body.errors = errors;
  if (!env.isProd && status === 500) body.stack = err.stack;
  res.status(status).json(body);
};
