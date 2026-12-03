const { z, id, date, pageQuery, opt } = require('./common');
exports.mark = {
  body: z.object({
    entries: z.array(z.object({ studentId: id, date, status: z.enum(['present', 'absent', 'holiday']), remarks: opt(500) })).min(1).max(200),
  }),
};
exports.list = { query: z.object({ ...pageQuery, studentId: id.optional(), status: z.enum(['present', 'absent', 'approved_leave', 'pending_leave', 'holiday']).optional(), from: date.optional(), to: date.optional() }) };
