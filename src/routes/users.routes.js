const r = require('express').Router();
const c = require('../controllers/auth.controller');
const v = require('../validators/auth.validator');
const validate = require('../middleware/validate');
const { authenticate, authorize } = require('../middleware/auth');

r.patch('/me', authenticate, authorize('mentor', 'superMentor'), validate(v.updateProfile), c.updateMe);

module.exports = r;
