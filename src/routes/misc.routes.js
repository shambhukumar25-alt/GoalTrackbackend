const { Router } = require('express');
const validate = require('../middleware/validate');
const { authenticate, authorize } = require('../middleware/auth');
const { idParam } = require('../validators/common');
const { z } = require('zod');

const attendance = Router();
const ac = require('../controllers/attendance.controller');
const av = require('../validators/attendance.validator');
attendance.use(authenticate);
attendance.post('/', authorize('admin'), validate(av.mark), ac.mark);
attendance.get('/', validate(av.list), ac.list);

const notifications = Router();
const nc = require('../controllers/notification.controller');
notifications.use(authenticate);
notifications.get('/', validate({ query: z.object({ unread: z.enum(['true', 'false']).optional(), page: z.coerce.number().optional(), limit: z.coerce.number().optional() }) }), nc.list);
notifications.patch('/read-all', nc.markAllRead);
notifications.patch('/:id/read', validate({ params: idParam }), nc.markRead);

const dashboard = Router();
const dc = require('../controllers/dashboard.controller');
dashboard.use(authenticate);
dashboard.get('/student', authorize('student'), dc.student);
dashboard.get('/mentor', authorize('mentor'), dc.mentor);
dashboard.get('/super-mentor', authorize('superMentor'), dc.superMentor);
dashboard.get('/admin', authorize('admin'), dc.admin);

const reports = Router();
const rc = require('../controllers/report.controller');
const rv = require('../validators/report.validator');
reports.use(authenticate);
reports.get('/:type', validate(rv.report), rc.get); // role-scoped inside the service

const files = Router();
files.get('/:filename', authenticate, require('../controllers/file.controller').download);

module.exports = { attendance, notifications, dashboard, reports, files };
