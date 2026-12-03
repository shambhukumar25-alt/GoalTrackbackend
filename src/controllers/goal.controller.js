const asyncHandler = require('../utils/asyncHandler');
const { ok, created } = require('../utils/response');
const svc = require('../services/goal.service');
const { fileMeta } = require('../middleware/upload');

exports.create = asyncHandler(async (req, res) => created(res, await svc.create(req.user, req.body), 'Goal created'));
exports.list = asyncHandler(async (req, res) => { const { items, meta } = await svc.list(req.user, req.query); ok(res, items, 'Goals fetched', 200, meta); });
exports.get = asyncHandler(async (req, res) => ok(res, await svc.get(req.user, req.params.id)));
exports.update = asyncHandler(async (req, res) => ok(res, await svc.update(req.user, req.params.id, req.body), 'Goal updated'));
exports.remove = asyncHandler(async (req, res) => { await svc.removeDraft(req.user, req.params.id); ok(res, null, 'Draft deleted'); });
exports.submit = asyncHandler(async (req, res) => ok(res, await svc.submit(req.user, req.params.id), 'Goal submitted for approval'));
exports.start = asyncHandler(async (req, res) => ok(res, await svc.start(req.user, req.params.id), 'Goal started'));
exports.mentorReview = asyncHandler(async (req, res) => ok(res, await svc.mentorReview(req.user, req.params.id, req.body), 'Review recorded'));
exports.superMentorReview = asyncHandler(async (req, res) => ok(res, await svc.superMentorReview(req.user, req.params.id, req.body), 'Review recorded'));
exports.adminReview = asyncHandler(async (req, res) => ok(res, await svc.adminReview(req.user, req.params.id, req.body), 'Review recorded'));
exports.complete = asyncHandler(async (req, res) => ok(res, await svc.complete(req.user, req.params.id, req.body, fileMeta(req.file)), 'Completion submitted for reviewer verification'));
