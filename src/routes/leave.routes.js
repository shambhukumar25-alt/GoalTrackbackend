const r = require('express').Router();
const c = require('../controllers/leave.controller');
const v = require('../validators/leave.validator');
const validate = require('../middleware/validate');
const upload = require('../middleware/upload');
const { authenticate, authorize } = require('../middleware/auth');

r.use(authenticate);
r.post('/', authorize('student'), upload.single('document'), validate(v.create), c.create);
r.get('/', validate(v.list), c.list);
r.get('/:id', validate(v.idOnly), c.get);
r.post('/:id/mentor-review', authorize('mentor'), validate(v.review), c.mentorReview);
r.post('/:id/super-mentor-review', authorize('superMentor'), validate(v.review), c.superMentorReview);
r.post('/:id/cancel', authorize('student'), validate(v.idOnly), c.cancel);
module.exports = r;
