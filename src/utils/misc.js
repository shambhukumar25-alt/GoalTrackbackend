const mongoose = require('mongoose');
exports.escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
exports.isId = (v) => mongoose.Types.ObjectId.isValid(String(v)) && String(v).length === 24;
exports.sameId = (a, b) => a != null && b != null && String(a._id || a) === String(b._id || b);
