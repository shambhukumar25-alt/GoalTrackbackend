/** Removes keys beginning with "$" or containing "." (NoSQL operator injection) from body/query/params. */
function clean(obj) {
  if (!obj || typeof obj !== 'object') return;
  for (const k of Object.keys(obj)) {
    if (k.startsWith('$') || k.includes('.')) delete obj[k];
    else clean(obj[k]);
  }
}
module.exports = (req, res, next) => {
  clean(req.body); clean(req.query); clean(req.params);
  next();
};
