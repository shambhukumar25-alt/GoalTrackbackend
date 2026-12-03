const r = require('express').Router();
const c = require('../controllers/people.controller');
const v = require('../validators/people.validator');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');

r.use(authenticate);
r.get('/', validate(v.listAssigned), c.listAssigned);
r.get('/:id', validate(v.person), c.getAssigned);

module.exports = r;
