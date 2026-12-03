const r = require('express').Router();
const c = require('../controllers/rating.controller');
const v = require('../validators/rating.validator');
const validate = require('../middleware/validate');
const { authenticate, authorize } = require('../middleware/auth');

r.use(authenticate);
r.post('/ratings', authorize('student', 'mentor', 'superMentor'), validate(v.createRating), c.create);
r.get('/ratings', validate(v.listRatings), c.list);
r.post('/mentor-ratings', authorize('superMentor'), validate(v.createMentorRating), c.createMentorRating);
r.get('/mentor-ratings', authorize('mentor', 'superMentor', 'admin'), validate(v.listMentorRatings), c.listMentorRatings);
module.exports = r;
