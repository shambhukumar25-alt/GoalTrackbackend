const { z, id, idParam, date, pageQuery, trimmed, opt } = require('./common');
const { GOAL_STATUS, GOAL_PRIORITY } = require('../config/constants');

const fields = {
  title: trimmed(200), description: trimmed(5000), category: trimmed(80),
  targetDate: date, estimatedTime: opt(100), priority: z.enum(GOAL_PRIORITY).optional(), additionalNotes: opt(3000),
};
exports.create = { body: z.object(fields) };
exports.update = { params: idParam, body: z.object(fields).partial().refine((o) => Object.keys(o).length, 'No fields to update') };
exports.list = { query: z.object({ ...pageQuery, status: z.enum(GOAL_STATUS).optional(), studentId: id.optional(), ownerRole: z.enum(['student', 'mentor', 'superMentor']).optional(), category: z.string().max(80).optional(), priority: z.enum(GOAL_PRIORITY).optional(), search: z.string().max(100).optional() }) };
exports.mentorReview = {
  params: idParam,
  body: z.object({
    action: z.enum(['approve', 'reject', 'request_changes', 'verify_completion', 'reject_completion']),
    comments: opt(3000), comment: opt(3000), reason: opt(3000),
  }),
};
exports.superMentorReview = {
  params: idParam,
  body: z.object({ action: z.enum(['approve', 'reject', 'request_changes', 'verify_completion', 'reject_completion']), comments: opt(3000), comment: opt(3000), reason: opt(3000) }),
};
exports.complete = {
  params: idParam,
  body: z.object({
    completionDescription: trimmed(5000), whatILearned: trimmed(5000),
    supportingLink: z.string().trim().url().max(500).refine((u) => /^https?:\/\//i.test(u), 'Must be http(s)').optional().or(z.literal('').transform(() => undefined)),
  }),
};
exports.idOnly = { params: idParam };
