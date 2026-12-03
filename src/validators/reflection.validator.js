const { z, id, idParam, date, pageQuery, trimmed, opt } = require('./common');
const base = {
  date: date.optional(), whatILearned: trimmed(3000), whatICompleted: trimmed(3000),
  difficulties: opt(3000), improvements: opt(3000), tomorrowPlan: opt(3000),
  selfRating: z.coerce.number().int().min(1).max(5).optional(),
};
exports.create = { body: z.object(base) };
exports.update = { params: idParam, body: z.object(base).omit({ date: true }).partial().refine((o) => Object.keys(o).length, 'No fields to update') };
exports.list = { query: z.object({ ...pageQuery, studentId: id.optional(), from: date.optional(), to: date.optional() }) };
exports.feedback = { params: idParam, body: z.object({ comments: trimmed(3000) }) };
exports.idOnly = { params: idParam };
