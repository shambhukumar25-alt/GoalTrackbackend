const asyncHandler = require('../utils/asyncHandler');
const { ok, created } = require('../utils/response');
const svc = require('../services/assignment.service');

exports.studentMentor = asyncHandler(async (req, res) => created(res, await svc.assignStudentMentor(req.user, req.body), 'Student assigned to mentor'));
exports.mentorSuperMentor = asyncHandler(async (req, res) => created(res, await svc.assignMentorSuperMentor(req.user, req.body), 'Mentor assigned to Super Mentor'));
exports.list = asyncHandler(async (req, res) => { const { items, meta } = await svc.list(req.user, req.query); ok(res, items, 'Assignments fetched', 200, meta); });
exports.history = asyncHandler(async (req, res) => { const { items, meta } = await svc.list(req.user, req.query, true); ok(res, items, 'Assignment history fetched', 200, meta); });
exports.mine = asyncHandler(async (req, res) => ok(res, await svc.mine(req.user), 'Current assignments fetched'));
exports.update = asyncHandler(async (req, res) => ok(res, await svc.update(req.user, req.params.id, req.body), 'Assignment updated'));
