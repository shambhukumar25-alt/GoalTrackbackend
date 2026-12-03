const Goal = require('../models/Goal');
const Reflection = require('../models/Reflection');
const Leave = require('../models/LeaveApplication');
const Attendance = require('../models/Attendance');
const Notification = require('../models/Notification');
const Assignment = require('../models/Assignment');
const User = require('../models/User');
const { STUDENT_TYPES } = require('../config/constants');
const access = require('./access.service');
const { today } = require('../utils/dates');
const cache = require('../utils/cache');

const countBy = async (Model, match, field) => {
  const rows = await Model.aggregate([{ $match: match }, { $group: { _id: `$${field}`, count: { $sum: 1 } } }]);
  return Object.fromEntries(rows.map((r) => [r._id, r.count]));
};
const monthStart = () => { const t = today(); return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1)); };

exports.student = async (user) => {
  const [goals, leaves, att, monthRefl, todayRefl, unread, mentorId] = await Promise.all([
    countBy(Goal, { student: user._id, $or: [{ ownerRole: 'student' }, { ownerRole: { $exists: false } }] }, 'status'),
    countBy(Leave, { student: user._id }, 'status'),
    countBy(Attendance, { student: user._id, date: { $gte: monthStart() } }, 'status'),
    Reflection.countDocuments({ student: user._id, date: { $gte: monthStart() } }),
    Reflection.exists({ student: user._id, date: today() }),
    Notification.countDocuments({ recipient: user._id, isRead: false }),
    access.mentorOfStudent(user._id),
  ]);
  const mentor = mentorId ? await User.findById(mentorId).select('name email profilePhoto').lean() : null;
  const superMentorId = mentorId ? await access.superMentorOfMentor(mentorId) : null;
  const superMentor = superMentorId ? await User.findById(superMentorId).select('name email profilePhoto').lean() : null;
  return { goals, leaves, attendanceThisMonth: att, reflectionsThisMonth: monthRefl, reflectedToday: !!todayRefl, unreadNotifications: unread, mentor, superMentor };
};

exports.mentor = async (user) => {
  const students = await access.studentsOfMentor(user._id);
  const studentGoalScope = { student: { $in: students }, $or: [{ ownerRole: 'student' }, { ownerRole: { $exists: false } }] };
  const [goalStatus, pendingGoals, ownGoals, pendingOwnGoalApprovals, pendingCompletions, pendingLeaves, noFeedback, unread, todayRefl, sm] = await Promise.all([
    countBy(Goal, { ...studentGoalScope, status: { $ne: 'draft' } }, 'status'),
    Goal.countDocuments({ ...studentGoalScope, status: 'pending_mentor_approval' }),
    countBy(Goal, { student: user._id, ownerRole: 'mentor' }, 'status'),
    Goal.countDocuments({ student: user._id, ownerRole: 'mentor', status: 'pending_super_mentor_approval' }),
    Goal.countDocuments({ ...studentGoalScope, completionVerification: 'pending' }),
    Leave.countDocuments({ student: { $in: students }, status: 'pending_mentor_approval' }),
    Reflection.countDocuments({ student: { $in: students }, mentorComments: { $exists: false } }),
    Notification.countDocuments({ recipient: user._id, isRead: false }),
    Reflection.distinct('student', { student: { $in: students }, date: today() }),
    access.superMentorOfMentor(user._id),
  ]);
  return { totalStudents: students.length, goalsByStatus: goalStatus, pendingGoalReviews: pendingGoals, ownGoalsByStatus: ownGoals, pendingOwnGoalApprovals, pendingCompletionVerifications: pendingCompletions, pendingLeaveReviews: pendingLeaves, reflectionsAwaitingFeedback: noFeedback, studentsReflectedToday: todayRefl.length, studentsNotReflectedToday: students.length - todayRefl.length, superMentor: sm ? await User.findById(sm).select('name email').lean() : null, unreadNotifications: unread };
};

exports.superMentor = async (user) => {
  const mentors = await access.mentorsOfSuperMentor(user._id);
  const students = mentors.length
    ? await Assignment.distinct('student', { type: 'student_mentor', mentor: { $in: mentors }, status: 'active' })
    : [];
  const goalScope = {
    $or: [
      { student: { $in: students }, $or: [{ ownerRole: 'student' }, { ownerRole: { $exists: false } }] },
      { student: { $in: mentors }, ownerRole: 'mentor' },
    ],
  };
  const [goalStatus, pendingGoals, ownGoals, pendingOwnGoalApprovals, pendingLeaves, noFeedback, unread] = await Promise.all([
    countBy(Goal, { ...goalScope, status: { $ne: 'draft' } }, 'status'),
    Goal.countDocuments({ ...goalScope, status: 'pending_super_mentor_approval' }),
    countBy(Goal, { student: user._id, ownerRole: 'superMentor' }, 'status'),
    Goal.countDocuments({ student: user._id, ownerRole: 'superMentor', status: 'pending_admin_approval' }),
    Leave.countDocuments({ student: { $in: students }, status: 'pending_super_mentor_approval' }),
    Reflection.countDocuments({ student: { $in: students }, superMentorComments: { $exists: false } }),
    Notification.countDocuments({ recipient: user._id, isRead: false }),
  ]);
  return { totalMentors: mentors.length, totalStudents: students.length, goalsByStatus: goalStatus, ownGoalsByStatus: ownGoals, pendingOwnGoalApprovals, pendingFinalGoalApprovals: pendingGoals, pendingFinalLeaveApprovals: pendingLeaves, reflectionsAwaitingFeedback: noFeedback, unreadNotifications: unread };
};

for (const role of ['student', 'mentor', 'superMentor']) {
  const build = exports[role];
  exports[role] = (user) => cache.getOrLoad(`dashboard:${role}`, user, null, () => build(user));
}

exports.admin = async () => {
  const [usersByRole, usersByStatus, usersByStudentType, totalUsers, goals, leaves, activeAssign, assignedStudents, totalStudents] = await Promise.all([
    countBy(User, {}, 'role'),
    countBy(User, {}, 'status'),
    countBy(User, { studentType: { $in: STUDENT_TYPES } }, 'studentType'),
    User.countDocuments({}),
    countBy(Goal, {}, 'status'),
    countBy(Leave, {}, 'status'),
    countBy(Assignment, { status: 'active' }, 'type'),
    Assignment.distinct('student', { type: 'student_mentor', status: 'active' }),
    User.countDocuments({ role: 'student', status: 'active' }),
  ]);
  const [mentorsWithSM, totalMentors] = await Promise.all([
    Assignment.distinct('mentor', { type: 'mentor_supermentor', status: 'active' }),
    User.countDocuments({ role: 'mentor', status: 'active' }),
  ]);
  return { totalUsers, usersByRole, usersByStatus, usersByStudentType, goalsByStatus: goals, leavesByStatus: leaves, activeAssignments: activeAssign, unassignedStudents: Math.max(totalStudents - assignedStudents.length, 0), mentorsWithoutSuperMentor: Math.max(totalMentors - mentorsWithSM.length, 0) };
};

const buildAdmin = exports.admin;
exports.admin = (user) => cache.getOrLoad('dashboard:admin', user, null, () => buildAdmin(user));
