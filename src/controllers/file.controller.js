const path = require('path');
const fs = require('fs');
const Goal = require('../models/Goal');
const Leave = require('../models/LeaveApplication');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const access = require('../services/access.service');
const { UPLOAD_DIR } = require('../middleware/upload');

const NAME = /^[a-f0-9]{32}\.(pdf|png|jpg|webp)$/;
const TYPES = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

/** Authenticated download: only people in the goal owner's assignment scope can fetch the file. */
exports.download = asyncHandler(async (req, res) => {
  const { filename } = req.params;
  if (!NAME.test(filename)) throw new ApiError(404, 'File not found');
  const owner = (await Goal.findOne({ 'supportingAttachment.filename': filename }).select('student ownerRole').lean())
    || (await Leave.findOne({ 'supportingDocument.filename': filename }).select('student').lean());
  const canAccessOwner = owner?.ownerRole === 'mentor'
    ? await access.canAccessMentor(req.user, owner.student)
    : owner?.ownerRole === 'superMentor'
      ? access.canAccessSuperMentor(req.user, owner.student)
      : owner && await access.canAccessStudent(req.user, owner.student);
  if (!owner || !canAccessOwner) throw new ApiError(404, 'File not found');
  const full = path.join(UPLOAD_DIR, filename);
  if (!fs.existsSync(full)) throw new ApiError(404, 'File not found');
  res.setHeader('Content-Type', TYPES[filename.split('.').pop()]);
  res.setHeader('Content-Disposition', 'attachment');
  res.setHeader('Cache-Control', 'private, no-store');
  res.sendFile(full);
});
