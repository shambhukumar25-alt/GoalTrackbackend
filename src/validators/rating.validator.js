const { z, id, date, pageQuery, opt } = require('./common');
const { RATING_TYPES } = require('../config/constants');
const star = z.coerce.number().int().min(1).max(5);
exports.createRating = { body: z.object({ studentId: id.optional(), ratingType: z.enum(RATING_TYPES), rating: star, feedback: opt(3000), date: date.optional() }) };
exports.listRatings = { query: z.object({ ...pageQuery, studentId: id.optional(), ratingType: z.enum(RATING_TYPES).optional(), from: date.optional(), to: date.optional() }) };
exports.createMentorRating = {
  body: z.object({
    mentorId: id, monitoringConsistency: star, goalReviewConsistency: star, feedbackQuality: star,
    studentProgressMonitoring: star, timelyApprovals: star, studentSupport: star,
    overallRating: star.optional(), feedback: opt(3000), date: date.optional(),
  }),
};
exports.listMentorRatings = { query: z.object({ ...pageQuery, mentorId: id.optional(), from: date.optional(), to: date.optional() }) };
