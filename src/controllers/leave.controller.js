const asyncHandler = require('../utils/asyncHandler');
const { ok, created } = require('../utils/response');
const svc = require('../services/leave.service');
const { fileMeta } = require('../middleware/upload');

exports.create = asyncHandler(async (req, res) => created(res, await svc.apply(req.user, req.body, fileMeta(req.file)), 'Leave application submitted'));
exports.list = asyncHandler(async (req, res) => { const { items, meta } = await svc.list(req.user, req.query); ok(res, items, 'Leaves fetched', 200, meta); });
exports.get = asyncHandler(async (req, res) => ok(res, await svc.get(req.user, req.params.id)));
exports.mentorReview = asyncHandler(async (req, res) => ok(res, await svc.mentorReview(req.user, req.params.id, req.body), 'Review recorded'));
exports.superMentorReview = asyncHandler(async (req, res) => ok(res, await svc.superMentorReview(req.user, req.params.id, req.body), 'Review recorded'));
exports.cancel = asyncHandler(async (req, res) => ok(res, await svc.cancel(req.user, req.params.id), 'Leave cancelled'));
