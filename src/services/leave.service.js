const Leave = require('../models/LeaveApplication');
const Attendance = require('../models/Attendance');
const ApiError = require('../utils/ApiError');
const withTransaction = require('../utils/transaction');
const { notify } = require('./notification.service');
const { audit } = require('./audit.service');
const access = require('./access.service');
const { parsePage, pageMeta } = require('../utils/pagination');
const { toDay, today, daysBetweenInclusive, eachDay } = require('../utils/dates');
const { sameId } = require('../utils/misc');

const OPEN = ['pending_mentor_approval', 'mentor_approved', 'pending_super_mentor_approval', 'approved'];

/** Create/refresh attendance rows derived from a leave. Never overwrite present/holiday marks. */
async function syncAttendance(leave, status, markedBy, s) {
  const dates = eachDay(leave.startDate, leave.endDate);
  if (!dates.length) return;
  const existing = await Attendance.find({
    student: leave.student,
    date: { $gte: dates[0], $lte: dates[dates.length - 1] },
  }).session(s || null).lean();
  const byDate = new Map(existing.map((record) => [record.date.getTime(), record]));
  const updates = [];
  const inserts = [];

  for (const date of dates) {
    const record = byDate.get(date.getTime());
    if (!record) {
      inserts.push({ student: leave.student, date, status, markedBy, leave: leave._id, remarks: `Leave: ${leave.leaveType}` });
    } else if (['absent', 'pending_leave'].includes(record.status) || sameId(record.leave, leave._id)) {
      updates.push({
        updateOne: {
          filter: { _id: record._id },
          update: { $set: { status, markedBy, leave: leave._id } },
        },
      });
    }
  }
  if (updates.length) await Attendance.bulkWrite(updates, { session: s || undefined });
  if (inserts.length) await Attendance.insertMany(inserts, { session: s || undefined });
}
const clearAttendance = (leave, s) =>
  Attendance.deleteMany({ leave: leave._id, status: { $in: ['pending_leave', 'approved_leave'] } }, { session: s || undefined });

const getOr404 = async (id, s) => {
  const l = await Leave.findById(id).session(s || null);
  if (!l) throw new ApiError(404, 'Leave application not found');
  return l;
};

exports.apply = async (user, data, doc) => {
  const start = toDay(data.startDate), end = toDay(data.endDate);
  if (end < start) throw new ApiError(400, 'End date cannot be before start date');
  const totalDays = daysBetweenInclusive(start, end);
  if (totalDays > 90) throw new ApiError(400, 'Leave cannot exceed 90 days');
  return withTransaction(async (s) => {
    const clash = await Leave.exists({ student: user._id, status: { $in: OPEN }, startDate: { $lte: end }, endDate: { $gte: start } }).session(s || null);
    if (clash) throw new ApiError(409, 'You already have a leave request overlapping these dates');
    const mentor = await access.mentorOfStudent(user._id, s);
    if (!mentor) throw new ApiError(409, 'You have no active mentor assigned. Contact an administrator.');
    const [leave] = await Leave.create([{ ...data, startDate: start, endDate: end, totalDays, student: user._id, supportingDocument: doc, status: 'pending_mentor_approval' }], { session: s || undefined });
    await syncAttendance(leave, 'pending_leave', user._id, s);
    await notify(mentor, { title: 'Leave request', message: `${user.name} requested ${totalDays} day(s) of ${data.leaveType} leave`, type: 'leave_submitted', kind: 'Leave', id: leave._id }, s);
    return leave;
  });
};

exports.list = async (user, q) => {
  const filter = await access.scopeFilter(user);
  if (q.studentId && user.role !== 'student') {
    if (!(await access.canAccessStudent(user, q.studentId))) return { items: [], meta: pageMeta(1, 20, 0) };
    filter.student = q.studentId;
  }
  if (q.status) filter.status = q.status;
  if (q.leaveType) filter.leaveType = q.leaveType;
  if (q.from || q.to) filter.startDate = { ...(q.from && { $gte: new Date(q.from) }), ...(q.to && { $lte: new Date(q.to) }) };
  const { page, limit, skip } = parsePage(q);
  const [items, total] = await Promise.all([
    Leave.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('student', 'name email'),
    Leave.countDocuments(filter),
  ]);
  return { items, meta: pageMeta(page, limit, total) };
};

exports.get = async (user, id) => {
  const leave = await getOr404(id);
  if (!(await access.canAccessStudent(user, leave.student))) throw new ApiError(404, 'Leave application not found');
  return leave.populate([{ path: 'student', select: 'name email' }, { path: 'reviews.reviewer', select: 'name role' }]);
};

exports.mentorReview = async (user, id, { action, comments, comment, reason }) => withTransaction(async (s) => {
  const leave = await getOr404(id, s);
  if (!sameId(await access.mentorOfStudent(leave.student, s), user._id)) throw new ApiError(404, 'Leave application not found');
  if (leave.status !== 'pending_mentor_approval') throw new ApiError(409, `Leave is not awaiting mentor review (status "${leave.status}")`);
  const reviewComments = comments || comment;
  const rejectionReason = reason || (action === 'reject' ? reviewComments : undefined);
  if (action === 'reject' && !rejectionReason?.trim()) throw new ApiError(400, 'A rejection reason is required');
  const previousStatus = leave.status;
  const rec = { reviewer: user._id, reviewerRole: 'mentor', action, comments: reviewComments, rejectionReason: action === 'reject' ? rejectionReason : undefined };
  if (action === 'approve') {
    const sm = await access.superMentorOfStudent(leave.student, s);
    if (!sm) throw new ApiError(409, 'No active Super Mentor assigned; cannot forward for final approval');
    leave.reviews.push({ ...rec, comments: reviewComments || 'Approved by mentor' });
    leave.status = 'pending_super_mentor_approval';
    await notify(sm, { title: 'Leave awaiting final approval', message: 'A leave request was approved by the mentor', type: 'leave_submitted', kind: 'Leave', id: leave._id }, s);
    await notify(leave.student, { title: 'Leave update', message: 'Your leave was approved by your mentor and sent for final approval', type: 'leave_approved', kind: 'Leave', id: leave._id }, s);
  } else {
    leave.reviews.push(rec);
    leave.status = 'mentor_rejected';
    await clearAttendance(leave, s);
    await notify(leave.student, { title: 'Leave rejected', message: `Your leave was rejected: ${rejectionReason}`, type: 'leave_rejected', kind: 'Leave', id: leave._id }, s);
  }
  await leave.save({ session: s || undefined });
  await audit({ user, action: `LEAVE_MENTOR_${action.toUpperCase()}`, entityType: 'Leave', entityId: leave._id, previousValue: { status: previousStatus }, newValue: { status: leave.status, reason: rejectionReason } }, s);
  return leave;
});

exports.superMentorReview = async (user, id, { action, comments, comment, reason }) => withTransaction(async (s) => {
  const leave = await getOr404(id, s);
  if (!sameId(await access.superMentorOfStudent(leave.student, s), user._id)) throw new ApiError(404, 'Leave application not found');
  if (leave.status !== 'pending_super_mentor_approval') throw new ApiError(409, `Leave is not awaiting final approval (status "${leave.status}")`);
  const reviewComments = comments || comment;
  const rejectionReason = reason || (action === 'reject' ? reviewComments : undefined);
  if (action === 'reject' && !rejectionReason?.trim()) throw new ApiError(400, 'A rejection reason is required');
  const previousStatus = leave.status;
  leave.reviews.push({ reviewer: user._id, reviewerRole: 'superMentor', action, comments: reviewComments, rejectionReason: action === 'reject' ? rejectionReason : undefined });
  const mentor = await access.mentorOfStudent(leave.student, s);
  if (action === 'approve') {
    leave.status = 'approved';
    await syncAttendance(leave, 'approved_leave', user._id, s);
    await notify([leave.student, mentor], { title: 'Leave approved', message: 'The leave request received final approval', type: 'leave_approved', kind: 'Leave', id: leave._id }, s);
  } else {
    leave.status = 'rejected';
    await clearAttendance(leave, s);
    await notify([leave.student, mentor], { title: 'Leave rejected', message: `The leave request was rejected: ${rejectionReason}`, type: 'leave_rejected', kind: 'Leave', id: leave._id }, s);
  }
  await leave.save({ session: s || undefined });
  await audit({ user, action: `LEAVE_SUPER_MENTOR_${action.toUpperCase()}`, entityType: 'Leave', entityId: leave._id, previousValue: { status: previousStatus }, newValue: { status: leave.status, reason: rejectionReason } }, s);
  return leave;
});

exports.cancel = async (user, id) => withTransaction(async (s) => {
  const leave = await getOr404(id, s);
  if (!sameId(leave.student, user._id)) throw new ApiError(404, 'Leave application not found');
  if (!OPEN.includes(leave.status)) throw new ApiError(409, `Cannot cancel a leave in status "${leave.status}"`);
  if (leave.endDate < today()) throw new ApiError(409, 'Past leaves cannot be cancelled');
  const prev = leave.status;
  leave.status = 'cancelled';
  leave.reviews.push({ reviewer: user._id, reviewerRole: 'student', action: 'cancel' });
  await leave.save({ session: s || undefined });
  await clearAttendance(leave, s);
  const mentor = await access.mentorOfStudent(user._id, s);
  await notify(mentor, { title: 'Leave cancelled', message: `${user.name} cancelled a leave request`, type: 'leave_rejected', kind: 'Leave', id: leave._id }, s);
  await audit({ user, action: 'LEAVE_CANCELLED', entityType: 'Leave', entityId: leave._id, previousValue: { status: prev }, newValue: { status: 'cancelled' } }, s);
  return leave;
});
