const ApiError = require('../utils/ApiError');

/** validate({ body, query, params }) with zod schemas. Unknown keys are stripped (anti mass-assignment). */
module.exports = (schemas) => (req, res, next) => {
  for (const key of ['params', 'query', 'body']) {
    if (!schemas[key]) continue;
    const r = schemas[key].safeParse(req[key] ?? {});
    if (!r.success) {
      return next(new ApiError(400, 'Validation failed',
        r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))));
    }
    req[key] = r.data;
  }
  next();
};
