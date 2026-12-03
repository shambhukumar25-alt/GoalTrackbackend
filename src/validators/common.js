const { z } = require('zod');
exports.z = z;
exports.id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
exports.idParam = z.object({ id: exports.id });
exports.date = z.coerce.date();
exports.pageQuery = { page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional() };
const trimmed = (max) => z.string().trim().min(1).max(max);
exports.trimmed = trimmed;
exports.opt = (max) => z.string().trim().max(max).optional();
