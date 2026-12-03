const env = require('../config/env');
const DAY = 86400000;

/** Normalise any date to 00:00:00 UTC of its calendar day (as written). */
exports.toDay = (d) => {
  const x = new Date(d);
  return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()));
};
/** "Today" in the platform timezone (default IST), as a UTC-midnight date. */
exports.today = () => exports.toDay(new Date(Date.now() + env.UTC_OFFSET_MINUTES * 60000));
exports.daysBetweenInclusive = (a, b) => Math.round((exports.toDay(b) - exports.toDay(a)) / DAY) + 1;
exports.eachDay = (a, b) => {
  const out = [];
  for (let t = exports.toDay(a).getTime(); t <= exports.toDay(b).getTime(); t += DAY) out.push(new Date(t));
  return out;
};
exports.DAY = DAY;
