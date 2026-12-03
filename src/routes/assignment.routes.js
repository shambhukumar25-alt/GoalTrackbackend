const r = require('express').Router();
const c = require('../controllers/assignment.controller');
const v = require('../validators/assignment.validator');
const validate = require('../middleware/validate');
const { authenticate, authorize } = require('../middleware/auth');

r.use(authenticate);
r.post('/student-mentor', authorize('admin'), validate(v.studentMentor), c.studentMentor);
r.post('/mentor-supermentor', authorize('admin'), validate(v.mentorSuperMentor), c.mentorSuperMentor);
r.get('/me', c.mine);
r.get('/', validate(v.list), c.list);
r.get('/history', validate(v.list), c.history);       // must precede '/:id'
r.put('/:id', authorize('admin'), validate(v.update), c.update);
module.exports = r;
