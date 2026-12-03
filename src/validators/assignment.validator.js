const { z, id, idParam, date, pageQuery } = require('./common');
const { ASSIGNMENT_STATUS, ASSIGNMENT_TYPES } = require('../config/constants');
exports.studentMentor = { body: z.object({ studentId: id, mentorId: id, startDate: date.optional(), replace: z.boolean().optional() }) };
exports.mentorSuperMentor = { body: z.object({ mentorId: id, superMentorId: id, startDate: date.optional(), replace: z.boolean().optional() }) };
exports.update = { params: idParam, body: z.object({ status: z.literal('ended').optional(), startDate: date.optional(), endDate: date.optional() }).refine((o) => Object.keys(o).length, 'No fields to update') };
exports.list = { query: z.object({ ...pageQuery, status: z.enum(ASSIGNMENT_STATUS).optional(), type: z.enum(ASSIGNMENT_TYPES).optional(), studentId: id.optional(), mentorId: id.optional(), superMentorId: id.optional() }) };
