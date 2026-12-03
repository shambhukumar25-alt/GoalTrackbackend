const r = require('express').Router();
const misc = require('./misc.routes');

r.use('/auth', require('./auth.routes'));
r.use('/users', require('./users.routes'));
r.use('/goals', require('./goal.routes'));
r.use('/reflections', require('./reflection.routes'));
r.use('/', require('./rating.routes'));              // /ratings, /mentor-ratings
r.use('/assignments', require('./assignment.routes'));
r.use('/leaves', require('./leave.routes'));
r.use('/attendance', misc.attendance);
r.use('/notifications', misc.notifications);
r.use('/dashboard', misc.dashboard);
r.use('/reports', misc.reports);
r.use('/files', misc.files);
r.use('/people', require('./people.routes'));
r.use('/admin', require('./admin.routes'));
module.exports = r;
