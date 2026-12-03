const asyncHandler = require('../utils/asyncHandler');
const { ok } = require('../utils/response');
const svc = require('../services/dashboard.service');
exports.student = asyncHandler(async (req, res) => ok(res, await svc.student(req.user)));
exports.mentor = asyncHandler(async (req, res) => ok(res, await svc.mentor(req.user)));
exports.superMentor = asyncHandler(async (req, res) => ok(res, await svc.superMentor(req.user)));
exports.admin = asyncHandler(async (req, res) => ok(res, await svc.admin(req.user)));
