const asyncHandler = require('../utils/asyncHandler');
const { ok } = require('../utils/response');
const svc = require('../services/report.service');
exports.get = asyncHandler(async (req, res) => ok(res, await svc.build(req.user, req.params.type, req.query), 'Report generated'));
exports.adminReports = asyncHandler(async (req, res) => ok(res, await svc.build(req.user, req.params.type || 'overview', req.query), 'Report generated'));
