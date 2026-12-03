
const r = require('express').Router();
const c = require('../controllers/admin.controller');
const rc = require('../controllers/report.controller');
const dc = require('../controllers/dashboard.controller');
const gc = require('../controllers/goal.controller');
const v = require('../validators/admin.validator');
const gv = require('../validators/goal.validator');
const rv = require('../validators/report.validator');
const validate = require('../middleware/validate');
const { authenticate, authorize } = require('../middleware/auth');

r.use(authenticate, authorize('admin'));

r.post('/users', validate(v.createUser), c.createUser);
r.get('/users', validate(v.listUsers), c.listUsers);
r.put('/users/:id', validate(v.updateUser), c.updateUser);
r.patch('/users/:id/status', validate(v.status), c.setStatus);
r.patch('/users/:id/role', validate(v.role), c.setRole);

r.get('/dashboard', dc.admin);
r.get('/goals', validate(v.goals), c.goals);
r.post('/goals/:id/review', validate(gv.superMentorReview), gc.adminReview);
r.get('/leaves', validate(v.leaves), c.leaves);

r.get('/reports', validate({ query: rv.report.query }), rc.adminReports);
r.get('/reports/:type', validate(rv.report), rc.adminReports);

r.get('/settings', c.listSettings);
r.put('/settings/:key', validate(v.setting), c.putSetting);

r.get('/audit-logs', validate(v.audit), c.auditLogs);

module.exports = r;
