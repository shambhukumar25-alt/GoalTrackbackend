const mongoose = require('mongoose');
const Goal = require('../models/Goal');
const Reflection = require('../models/Reflection');
const Rating = require('../models/Rating');
const MentorRating = require('../models/MentorRating');
const User = require('../models/User');
const Leave = require('../models/LeaveApplication');
const Attendance = require('../models/Attendance');
const Assignment = require('../models/Assignment');
const access = require('./access.service');
const assignmentSvc = require('./assignment.service');
const ApiError = require('../utils/ApiError');
const { toDay, today, DAY } = require('../utils/dates');
const cache = require('../utils/cache');

const oid = (v) => new mongoose.Types.ObjectId(String(v));

function resolveRange({ period = 'monthly', from, to }) {
  const end = to ? new Date(to) : new Date();
  let start;
  if (from) start = new Date(from);
  else if (period === 'daily') start = today();
  else if (period === 'weekly') start = new Date(toDay(end).getTime() - 6 * DAY);
  else start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
  if (start > end) throw new ApiError(400, '"from" must be before "to"');
  if (end - start > 366 * DAY) throw new ApiError(400, 'Range cannot exceed one year');
  return { from: start, to: end };
}

/** Student filter honoring role scope and an optional studentId. null = unrestricted. */
async function studentMatch(user, studentId, scopedIds) {
  const ids = scopedIds === undefined ? await access.scopedStudentIds(user) : scopedIds;
  if (studentId) {
    if (ids !== null && !ids.some((i) => String(i) === String(studentId))) throw new ApiError(403, 'Student is outside your access scope');
    return { $in: [oid(studentId)] };
  }
  return ids === null ? undefined : { $in: ids.map(oid) };
}
const withStudent = (m, base = {}) => (m ? { ...base, student: m } : base);
const lookupStudent = [
  { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'u' } },
  { $addFields: { name: { $arrayElemAt: ['$u.name', 0] } } }, { $project: { u: 0 } },
];

const builders = {
  async 'goal-completion'(user, q, r, scopedIds) {
    const sm = await studentMatch(user, q.studentId, scopedIds);
    const match = withStudent(sm, {
      createdAt: { $gte: r.from, $lte: r.to },
      $or: [{ ownerRole: 'student' }, { ownerRole: { $exists: false } }],
    });
    const [byStatus, perStudent] = await Promise.all([
      Goal.aggregate([{ $match: match }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
      Goal.aggregate([{ $match: match }, { $group: { _id: '$student', total: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } } } }, ...lookupStudent, { $sort: { completed: -1 } }]),
    ]);
    const total = byStatus.reduce((a, b) => a + b.count, 0);
    const done = byStatus.find((x) => x._id === 'completed')?.count || 0;
    return { summary: { total, completed: done, completionRate: total ? +(done / total * 100).toFixed(1) : 0 }, byStatus, perStudent };
  },
  async reflections(user, q, r, scopedIds) {
    const sm = await studentMatch(user, q.studentId, scopedIds);
    const match = withStudent(sm, { date: { $gte: toDay(r.from), $lte: r.to } });
    const perStudent = await Reflection.aggregate([{ $match: match }, { $group: { _id: '$student', reflections: { $sum: 1 }, avgSelfRating: { $avg: '$selfRating' }, withMentorFeedback: { $sum: { $cond: [{ $gt: ['$mentorComments', null] }, 1, 0] } } } }, ...lookupStudent, { $sort: { reflections: -1 } }]);
    return { summary: { totalReflections: perStudent.reduce((a, b) => a + b.reflections, 0), students: perStudent.length }, perStudent };
  },
  async 'student-ratings'(user, q, r, scopedIds) { // ratings are reported SEPARATELY per type -- never merged
    const sm = await studentMatch(user, q.studentId, scopedIds);
    const rows = await Rating.aggregate([{ $match: withStudent(sm, { date: { $gte: toDay(r.from), $lte: r.to } }) }, { $group: { _id: { student: '$student', ratingType: '$ratingType' }, average: { $avg: '$rating' }, count: { $sum: 1 } } }, { $sort: { '_id.student': 1 } }]);
    const studentIds = [...new Set(rows.map((x) => String(x._id.student)))];
    const students = await User.find({ _id: { $in: studentIds } }).select('name').lean();
    const names = new Map(students.map((student) => [String(student._id), student.name]));
    if (studentIds.some((id) => !names.has(id))) {
      throw new ApiError(500, 'Could not load student details for ratings report');
    }
    return {
      rows: rows.map((x) => ({
        student: x._id.student,
        name: names.get(String(x._id.student)),
        ratingType: x._id.ratingType,
        average: +x.average.toFixed(2),
        count: x.count,
      })),
    };
  },
  async 'mentor-performance'(user, q, r) {
    const match = { date: { $gte: toDay(r.from), $lte: r.to } };
    if (user.role === 'student') throw new ApiError(403, 'Not permitted');
    if (user.role === 'mentor') match.mentor = user._id;
    if (user.role === 'superMentor') match.superMentor = user._id;
    if (q.mentorId) { if (match.mentor && String(match.mentor) !== q.mentorId) throw new ApiError(403, 'Outside your access scope'); match.mentor = oid(q.mentorId); }
    const rows = await MentorRating.aggregate([{ $match: match }, { $group: { _id: '$mentor', ratings: { $sum: 1 }, overall: { $avg: '$overallRating' }, monitoringConsistency: { $avg: '$monitoringConsistency' }, goalReviewConsistency: { $avg: '$goalReviewConsistency' }, feedbackQuality: { $avg: '$feedbackQuality' }, studentProgressMonitoring: { $avg: '$studentProgressMonitoring' }, timelyApprovals: { $avg: '$timelyApprovals' }, studentSupport: { $avg: '$studentSupport' } } }, ...lookupStudent]);
    return { rows: rows.map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'number' && !Number.isInteger(v) ? +v.toFixed(2) : v]))) };
  },
  async leaves(user, q, r, scopedIds) {
    const sm = await studentMatch(user, q.studentId, scopedIds);
    const match = withStudent(sm, { startDate: { $lte: r.to }, endDate: { $gte: r.from } });
    const [byStatus, byType] = await Promise.all([
      Leave.aggregate([{ $match: match }, { $group: { _id: '$status', count: { $sum: 1 }, days: { $sum: '$totalDays' } } }]),
      Leave.aggregate([{ $match: match }, { $group: { _id: '$leaveType', count: { $sum: 1 }, days: { $sum: '$totalDays' } } }]),
    ]);
    return { byStatus, byType };
  },
  async attendance(user, q, r, scopedIds) {
    const sm = await studentMatch(user, q.studentId, scopedIds);
    const match = withStudent(sm, { date: { $gte: toDay(r.from), $lte: r.to } });
    const [byStatus, perStudent] = await Promise.all([
      Attendance.aggregate([{ $match: match }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
      Attendance.aggregate([{ $match: match }, { $group: { _id: { student: '$student', status: '$status' }, count: { $sum: 1 } } }, { $group: { _id: '$_id.student', counts: { $push: { status: '$_id.status', count: '$count' } } } }, ...lookupStudent]),
    ]);
    return { byStatus, perStudent }; // approved_leave is reported separately from absent
  },
  async 'assignment-history'(user, q, r) {
    const filter = await assignmentSvc.visibleFilter(user);
    const items = await Assignment.find({ $and: [filter, { startDate: { $lte: r.to }, $or: [{ endDate: null }, { endDate: { $gte: r.from } }] }] })
      .sort({ startDate: -1 }).limit(1000).populate('student mentor superMentor assignedBy', 'name email');
    return { items };
  },
  async overview(user, q, r) {
    const scopedIds = await access.scopedStudentIds(user);
    const [g, rf, l, a] = await Promise.all(['goal-completion', 'reflections', 'leaves', 'attendance'].map((t) => builders[t](user, q, r, scopedIds)));
    return { goals: g.summary, reflections: rf.summary, leavesByStatus: l.byStatus, attendanceByStatus: a.byStatus };
  },
};

exports.build = async (user, type, query) => {
  return cache.getOrLoad(`report:${type}`, user, query, async () => {
    const range = resolveRange(query);
    const data = await builders[type](user, query, range);
    return { type, period: query.period || 'monthly', range, generatedAt: new Date(), ...data };
  });
};
