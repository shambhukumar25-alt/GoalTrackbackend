const r = require('express').Router();
const c = require('../controllers/reflection.controller');
const v = require('../validators/reflection.validator');
const validate = require('../middleware/validate');
const { authenticate, authorize } = require('../middleware/auth');

r.use(authenticate);
r.post('/', authorize('student'), validate(v.create), c.create);
r.get('/', validate(v.list), c.list);
r.get('/:id', validate(v.idOnly), c.get);
r.put('/:id', authorize('student'), validate(v.update), c.update);
r.post('/:id/mentor-feedback', authorize('mentor'), validate(v.feedback), c.mentorFeedback);
r.post('/:id/super-mentor-feedback', authorize('superMentor'), validate(v.feedback), c.superMentorFeedback);
module.exports = r;
