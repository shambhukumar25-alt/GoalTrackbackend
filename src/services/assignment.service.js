const Assignment = require('../models/Assignment');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const withTransaction = require('../utils/transaction');
const { notify } = require('./notification.service');
const { audit } = require('./audit.service');
const access = require('./access.service');
const { parsePage, pageMeta } = require('../utils/pagination');
const { sameId } = require('../utils/misc');

const requireUser = async (id, role, s) => {
  const u = await User.findById(id).session(s || null);
  if (!u || u.role !== role) throw new ApiError(400, `User ${id} is not a ${role}`);
  if (u.status !== 'active') throw new ApiError(409, `${role} ${u.name} is inactive`);
  return u;
};
const POP = [
  { path: 'student', select: 'name email' }, { path: 'mentor', select: 'name email' },
  { path: 'superMentor', select: 'name email' }, { path: 'assignedBy', select: 'name' },
];

/** Assign (or, with replace=true, re-assign) a student's mentor. Old record is kept as history. */
exports.assignStudentMentor = (admin, { studentId, mentorId, startDate, replace }) => withTransaction(async (s) => {
  const student = await requireUser(studentId, 'student', s);
  const mentor = await requireUser(mentorId, 'mentor', s);
  const current = await Assignment.findOne({ type: 'student_mentor', student: studentId, status: 'active' }).session(s || null);
  let old = null;
  if (current) {
    if (sameId(current.mentor, mentorId)) throw new ApiError(409, 'Student is already assigned to this mentor');
    if (!replace) throw new ApiError(409, 'Student already has an active mentor. Pass replace=true to reassign.');
    current.status = 'ended'; current.endDate = new Date();
    await current.save({ session: s || undefined });
    old = current.mentor;
  }
  const [a] = await Assignment.create([{ type: 'student_mentor', student: studentId, mentor: mentorId, assignedBy: admin._id, startDate: startDate || new Date() }], { session: s || undefined });
  await notify([student._id, mentor._id], { title: old ? 'Assignment changed' : 'New assignment', message: `${student.name} is assigned to mentor ${mentor.name}`, type: old ? 'assignment_changed' : 'new_assignment', kind: 'Assignment', id: a._id }, s);
  if (old) await notify(old, { title: 'Assignment changed', message: `${student.name} is no longer assigned to you`, type: 'assignment_changed', kind: 'Assignment', id: a._id }, s);
  await audit({
    user: admin, action: old ? 'ASSIGNMENT_CHANGED' : 'ASSIGNMENT_CREATED', entityType: 'Assignment', entityId: a._id,
    previousValue: old ? { mentor: old } : undefined, newValue: { type: a.type, student: studentId, mentor: mentorId },
  }, s);
  return a;
});

exports.assignMentorSuperMentor = (admin, { mentorId, superMentorId, startDate, replace }) => withTransaction(async (s) => {
  const mentor = await requireUser(mentorId, 'mentor', s);
  const sm = await requireUser(superMentorId, 'superMentor', s);
  const current = await Assignment.findOne({ type: 'mentor_supermentor', mentor: mentorId, status: 'active' }).session(s || null);
  let old = null;
  if (current) {
    if (sameId(current.superMentor, superMentorId)) throw new ApiError(409, 'Mentor is already assigned to this Super Mentor');
    if (!replace) throw new ApiError(409, 'Mentor already has an active Super Mentor. Pass replace=true to reassign.');
    current.status = 'ended'; current.endDate = new Date();
    await current.save({ session: s || undefined });
    old = current.superMentor;
  }
  const [a] = await Assignment.create([{ type: 'mentor_supermentor', mentor: mentorId, superMentor: superMentorId, assignedBy: admin._id, startDate: startDate || new Date() }], { session: s || undefined });
  await notify([mentor._id, sm._id], { title: old ? 'Assignment changed' : 'New assignment', message: `Mentor ${mentor.name} is assigned to Super Mentor ${sm.name}`, type: old ? 'assignment_changed' : 'new_assignment', kind: 'Assignment', id: a._id }, s);
  if (old) await notify(old, { title: 'Assignment changed', message: `Mentor ${mentor.name} is no longer in your group`, type: 'assignment_changed', kind: 'Assignment', id: a._id }, s);
  if (old) {
    const students = await access.studentsOfMentor(mentor._id);
    await notify(students, { title: 'Reporting hierarchy changed', message: `Your mentor ${mentor.name} has a new Super Mentor`, type: 'assignment_changed', kind: 'Assignment', id: a._id }, s);
  }
  await audit({
    user: admin, action: old ? 'ASSIGNMENT_CHANGED' : 'ASSIGNMENT_CREATED', entityType: 'Assignment', entityId: a._id,
    previousValue: old ? { superMentor: old } : undefined, newValue: { type: a.type, mentor: mentorId, superMentor: superMentorId },
  }, s);
  return a;
});

/** Visibility filter for assignment records. */
exports.visibleFilter = async (user) => {
  switch (user.role) {
    case 'admin': return {};
    case 'student': return { type: 'student_mentor', student: user._id };
    case 'mentor': {
      const students = await access.studentsOfMentor(user._id);
      return {
        $or: [
          { type: 'student_mentor', mentor: user._id, student: { $in: students } },
          { type: 'mentor_supermentor', mentor: user._id },
        ],
      };
    }
    case 'superMentor': {
      const mentors = await access.mentorsOfSuperMentor(user._id);
      if (!mentors.length) return { _id: null };
      const students = await Assignment.distinct('student', {
        type: 'student_mentor', mentor: { $in: mentors }, status: 'active',
      });
      return {
        $or: [
          { type: 'mentor_supermentor', superMentor: user._id, mentor: { $in: mentors } },
          { type: 'student_mentor', mentor: { $in: mentors }, student: { $in: students } },
        ],
      };
    }
    default: return { _id: null };
  }
};

exports.list = async (user, q, historyOnly = false) => {
  const filter = await exports.visibleFilter(user);
  const extra = {};
  if (!historyOnly) extra.status = q.status || 'active';
  else if (q.status) extra.status = q.status;
  if (q.type) extra.type = q.type;
  if (q.studentId) extra.student = q.studentId;
  if (q.mentorId) extra.mentor = q.mentorId;
  if (q.superMentorId) extra.superMentor = q.superMentorId;
  const { page, limit, skip } = parsePage(q);
  const full = { $and: [filter, extra] };
  const itemsQuery = Assignment.find(full).sort({ startDate: -1 }).skip(skip).limit(limit).populate(POP);
  if (!historyOnly || q.status) itemsQuery.lean();
  const [items, total] = await Promise.all([
    itemsQuery,
    Assignment.countDocuments(full),
  ]);
  return { items, meta: pageMeta(page, limit, total) };
};

exports.mine = async (user) => {
  const studentAssignment = user.role === 'student'
    ? await Assignment.findOne({ type: 'student_mentor', student: user._id, status: 'active' })
      .populate('mentor', 'name email profilePhoto')
      .lean()
    : null;
  const mentorId = user.role === 'student' ? studentAssignment?.mentor?._id : user.role === 'mentor' ? user._id : null;
  const mentorSuperMentorAssignment = mentorId
    ? await Assignment.findOne({ type: 'mentor_supermentor', mentor: mentorId, status: 'active' })
      .populate('superMentor', 'name email profilePhoto')
      .lean()
    : null;

  return {
    mentor: studentAssignment?.mentor || null,
    superMentor: mentorSuperMentorAssignment?.superMentor || null,
    studentMentorAssignment: studentAssignment,
    mentorSuperMentorAssignment,
  };
};

/** PUT: end an assignment or correct its dates. Records are never deleted. */
exports.update = (admin, id, { status, endDate, startDate }) => withTransaction(async (s) => {
  const a = await Assignment.findById(id).session(s || null);
  if (!a) throw new ApiError(404, 'Assignment not found');
  const prev = { status: a.status, startDate: a.startDate, endDate: a.endDate };
  if (a.status === 'ended' && status === 'active') throw new ApiError(409, 'Ended assignments cannot be reactivated; create a new one');
  if (a.type === 'mentor_supermentor' && status === 'ended' && (await access.studentsOfMentor(a.mentor)).length) {
    throw new ApiError(409, "Reassign or end this mentor's active student assignments before ending the Super Mentor assignment");
  }
  if (startDate) a.startDate = startDate;
  if (status === 'ended') { a.status = 'ended'; a.endDate = endDate || new Date(); }
  else if (endDate) a.endDate = endDate;
  if (a.endDate && a.endDate < a.startDate) throw new ApiError(400, 'End date cannot be before start date');
  await a.save({ session: s || undefined });
  const who = a.type === 'student_mentor' ? [a.student, a.mentor] : [a.mentor, a.superMentor];
  await notify(who, { title: 'Assignment changed', message: status === 'ended' ? 'An assignment has ended' : 'An assignment was updated', type: 'assignment_changed', kind: 'Assignment', id: a._id }, s);
  await audit({ user: admin, action: 'ASSIGNMENT_CHANGED', entityType: 'Assignment', entityId: a._id, previousValue: prev, newValue: { status: a.status, startDate: a.startDate, endDate: a.endDate } }, s);
  return a;
});

