const r = require('express').Router();
const c = require('../controllers/auth.controller');
const v = require('../validators/auth.validator');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimit');
const noCache = require('../middleware/noCache');

r.use(noCache);
r.post('/google', authLimiter, validate(v.googleLogin), c.googleLogin);
r.post('/logout', c.logout);
r.get('/me', authenticate, c.me);
module.exports = r;
