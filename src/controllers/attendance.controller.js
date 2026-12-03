const Attendance = require('../models/Attendance');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const { ok } = require('../utils/response');
const access = require('../services/access.service');
const { audit } = require('../services/audit.service');
const withTransaction = require('../utils/transaction');
const { parsePage, pageMeta } = require('../utils/pagination');
const { toDay, today } = require('../utils/dates');
const { ROLES } = require('../config/constants');
const { sameId } = require('../utils/misc');

exports.mark = asyncHandler(async (req, res) => {
  const results = await withTransaction(async (s) => {
    const out = [];
    const entries = req.body.entries.map((entry) => ({ ...entry, date: toDay(entry.date) }));
    const userIds = [...new Set(entries.map((entry) => String(entry.studentId)))];
    const eligibleRoles = ROLES.filter((role) => role !== 'admin');
    const eligibleUsers = await User.find({
      _id: { $in: userIds },
      role: { $in: eligibleRoles },
      status: 'active',
    }).select('_id').session(s || null).lean();
    const eligibleIds = new Set(eligibleUsers.map((user) => String(user._id)));
    for (const entry of entries) {
      if (!eligibleIds.has(String(entry.studentId))) {
        throw new ApiError(400, 'Attendance can only be marked for active non-admin users');
      }
      if (entry.date > today()) throw new ApiError(400, 'Cannot mark attendance for a future date');
    }

    const filters = [...new Map(entries.map((entry) => [
      `${entry.studentId}:${entry.date.getTime()}`,
      { student: entry.studentId, date: entry.date },
    ])).values()];
    const existing = await Attendance.find({ $or: filters }).session(s || null);
    const byStudentDate = new Map(existing.map((record) => [
      `${record.student}:${record.date.getTime()}`,
      record,
    ]));

    for (const e of entries) {
      const key = `${e.studentId}:${e.date.getTime()}`;
      const ex = byStudentDate.get(key);
      if (ex && ['approved_leave', 'pending_leave'].includes(ex.status)) throw new ApiError(409, `Attendance for ${e.date.toISOString().slice(0, 10)} is controlled by a leave application`);
      if (ex) {
        if (ex.status === e.status && (ex.remarks || '') === (e.remarks || '')) { out.push(ex); continue; }
        const prev = { status: ex.status, remarks: ex.remarks };
        ex.status = e.status; ex.remarks = e.remarks; ex.markedBy = req.user._id;
        await ex.save({ session: s || undefined });
        await audit({ user: req.user, action: 'ATTENDANCE_CHANGED', entityType: 'Attendance', entityId: ex._id, previousValue: prev, newValue: { status: ex.status, remarks: ex.remarks } }, s);
        out.push(ex);
      } else {
        const [d] = await Attendance.create([{ student: e.studentId, date: e.date, status: e.status, remarks: e.remarks, markedBy: req.user._id }], { session: s || undefined });
        await audit({ user: req.user, action: 'ATTENDANCE_MARKED', entityType: 'Attendance', entityId: d._id, newValue: { status: d.status } }, s);
        byStudentDate.set(key, d);
        out.push(d);
      }
    }
    return out;
  });
  ok(res, results, 'Attendance saved');
});

exports.list = asyncHandler(async (req, res) => {
  const filter = await access.scopeFilter(req.user);
  const q = req.query;
  if (q.studentId && req.user.role !== 'student') {
    const isSelf = sameId(req.user._id, q.studentId);
    if (!isSelf && !(await access.canAccessStudent(req.user, q.studentId))) {
      return ok(res, [], 'Attendance fetched', 200, pageMeta(1, 20, 0));
    }
    filter.student = q.studentId;
  }
  if (q.status) filter.status = q.status;
  if (q.from || q.to) filter.date = { ...(q.from && { $gte: toDay(q.from) }), ...(q.to && { $lte: toDay(q.to) }) };
  const { page, limit, skip } = parsePage({ limit: 50, ...q });
  const [items, total] = await Promise.all([
    Attendance.find(filter).sort({ date: -1 }).skip(skip).limit(limit).populate('student', 'name').lean(),
    Attendance.countDocuments(filter),
  ]);
  ok(res, items, 'Attendance fetched', 200, pageMeta(page, limit, total));
});
