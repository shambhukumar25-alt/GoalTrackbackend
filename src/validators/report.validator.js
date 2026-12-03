const { z, id, date } = require('./common');
exports.TYPES = ['overview', 'goal-completion', 'reflections', 'student-ratings', 'mentor-performance', 'leaves', 'attendance', 'assignment-history'];
exports.report = {
  params: z.object({ type: z.enum(exports.TYPES) }),
  query: z.object({ period: z.enum(['daily', 'weekly', 'monthly']).optional(), from: date.optional(), to: date.optional(), studentId: id.optional(), mentorId: id.optional() }),
};
