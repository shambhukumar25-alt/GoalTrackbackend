const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');

const UPLOAD_DIR = path.resolve(env.UPLOAD_DIR);
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const EXT = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => cb(null, `${crypto.randomBytes(16).toString('hex')}.${EXT[file.mimetype]}`),
});

const upload = multer({
  storage,
  limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) =>
    EXT[file.mimetype] ? cb(null, true) : cb(new ApiError(400, 'Only PDF, PNG, JPEG or WEBP files are allowed')),
});

/** Verify magic bytes so a spoofed Content-Type is rejected. */
function magicOk(file) {
  const fd = fs.openSync(file.path, 'r');
  const buf = Buffer.alloc(12);
  fs.readSync(fd, buf, 0, 12, 0);
  fs.closeSync(fd);
  const hex = buf.toString('hex');
  if (file.mimetype === 'application/pdf') return buf.toString('latin1', 0, 4) === '%PDF';
  if (file.mimetype === 'image/png') return hex.startsWith('89504e47');
  if (file.mimetype === 'image/jpeg') return hex.startsWith('ffd8ff');
  if (file.mimetype === 'image/webp') return buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP';
  return false;
}

exports.single = (field) => (req, res, next) =>
  upload.single(field)(req, res, (err) => {
    if (err) return next(err);
    if (req.file && !magicOk(req.file)) {
      fs.unlink(req.file.path, () => {});
      return next(new ApiError(400, 'File content does not match its type'));
    }
    next();
  });

exports.fileMeta = (file) => file && ({
  filename: file.filename, originalName: file.originalname.slice(0, 200),
  mimeType: file.mimetype, size: file.size,
});
exports.UPLOAD_DIR = UPLOAD_DIR;
exports.removeFile = (file) => file && fs.unlink(file.path, () => {});
