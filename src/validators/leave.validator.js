const { z, id, idParam, date, pageQuery, trimmed, opt } = require('./common');
const { LEAVE_CATEGORIES, LEAVE_STATUS } = require('../config/constants');
exports.create = { body: z.object({ leaveType: z.enum(LEAVE_CATEGORIES), startDate: date, endDate: date, reason: trimmed(2000), additionalDetails: opt(3000) }) };
exports.list = { query: z.object({ ...pageQuery, status: z.enum(LEAVE_STATUS).optional(), leaveType: z.enum(LEAVE_CATEGORIES).optional(), studentId: id.optional(), from: date.optional(), to: date.optional() }) };
exports.review = { params: idParam, body: z.object({ action: z.enum(['approve', 'reject']), comments: opt(3000), comment: opt(3000), reason: opt(3000) }) };
exports.idOnly = { params: idParam };
