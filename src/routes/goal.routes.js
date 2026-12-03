const r = require('express').Router();
const c = require('../controllers/goal.controller');
const v = require('../validators/goal.validator');
const validate = require('../middleware/validate');
const upload = require('../middleware/upload');
const { authenticate, authorize } = require('../middleware/auth');

r.use(authenticate);
r.post('/', authorize('student', 'mentor', 'superMentor'), validate(v.create), c.create);
r.get('/', validate(v.list), c.list);
r.get('/:id', validate(v.idOnly), c.get);
r.put('/:id', authorize('student', 'mentor', 'superMentor'), validate(v.update), c.update);
r.delete('/:id', authorize('student', 'mentor', 'superMentor'), validate(v.idOnly), c.remove);
r.post('/:id/submit', authorize('student', 'mentor', 'superMentor'), validate(v.idOnly), c.submit);
r.post('/:id/start', authorize('student', 'mentor', 'superMentor'), validate(v.idOnly), c.start);
r.post('/:id/mentor-review', authorize('mentor'), validate(v.mentorReview), c.mentorReview);
r.post('/:id/super-mentor-review', authorize('superMentor'), validate(v.superMentorReview), c.superMentorReview);
r.post('/:id/complete', authorize('student', 'mentor', 'superMentor'), upload.single('attachment'), validate(v.complete), c.complete);
module.exports = r;
