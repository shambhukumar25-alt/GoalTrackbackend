/**
 * Assignment-based authorisation.
 *   student      -> self only
 *   mentor       -> students with an ACTIVE student_mentor assignment to them
 *   superMentor  -> students of mentors with an ACTIVE mentor_supermentor assignment to them
 *   admin        -> everything
 */
const Assignment = require('../models/Assignment');
const { sameId } = require('../utils/misc');

const A = { active: 'active' };

exports.mentorOfStudent = async (studentId, session) => {
  const a = await Assignment.findOne({ type: 'student_mentor', student: studentId, status: A.active }).session(session || null).lean();
  return a ? a.mentor : null;
};
exports.superMentorOfMentor = async (mentorId, session) => {
  const a = await Assignment.findOne({ type: 'mentor_supermentor', mentor: mentorId, status: A.active }).session(session || null).lean();
  return a ? a.superMentor : null;
};
exports.superMentorOfStudent = async (studentId, session) => {
  const m = await exports.mentorOfStudent(studentId, session);
  return m ? exports.superMentorOfMentor(m, session) : null;
};
exports.studentsOfMentor = (mentorId) =>
  Assignment.distinct('student', { type: 'student_mentor', mentor: mentorId, status: A.active });
exports.mentorsOfSuperMentor = (smId, session) =>
  Assignment.distinct('mentor', { type: 'mentor_supermentor', superMentor: smId, status: A.active }).session(session || null);
exports.studentsOfSuperMentor = async (smId) => {
  const mentors = await exports.mentorsOfSuperMentor(smId);
  return mentors.length ? Assignment.distinct('student', { type: 'student_mentor', mentor: { $in: mentors }, status: A.active }) : [];
};

/** null => unrestricted (admin). Otherwise array of student ObjectIds the user may see. */
exports.scopedStudentIds = async (user) => {
  switch (user.role) {
    case 'admin': return null;
    case 'student': return [user._id];
    case 'mentor': return exports.studentsOfMentor(user._id);
    case 'superMentor': return exports.studentsOfSuperMentor(user._id);
    default: return [];
  }
};
/** Mongo filter fragment restricting `field` to the user's scope. */
exports.scopeFilter = async (user, field = 'student') => {
  const ids = await exports.scopedStudentIds(user);
  return ids === null ? {} : { [field]: { $in: ids } };
};
exports.canAccessStudent = async (user, studentId) => {
  if (user.role === 'admin') return true;
  if (user.role === 'student') return sameId(user._id, studentId);
  if (user.role === 'mentor') return sameId(await exports.mentorOfStudent(studentId), user._id);
  if (user.role === 'superMentor') return sameId(await exports.superMentorOfStudent(studentId), user._id);
  return false;
};
exports.accessibleStudentIds = async (user, studentIds, session) => {
  const ids = [...new Set(studentIds.map(String))];
  if (user.role === 'admin') return new Set(ids);
  if (user.role === 'student') return new Set(ids.filter((id) => sameId(user._id, id)));
  if (user.role === 'mentor') {
    const allowed = await Assignment.distinct('student', {
      type: 'student_mentor', mentor: user._id, status: A.active, student: { $in: ids },
    }).session(session || null);
    return new Set(allowed.map(String));
  }
  if (user.role === 'superMentor') {
    const mentors = await exports.mentorsOfSuperMentor(user._id, session);
    if (!mentors.length) return new Set();
    const allowed = await Assignment.distinct('student', {
      type: 'student_mentor', mentor: { $in: mentors }, status: A.active, student: { $in: ids },
    }).session(session || null);
    return new Set(allowed.map(String));
  }
  return new Set();
};
exports.canAccessMentor = async (user, mentorId) => {
  if (user.role === 'admin') return true;
  if (user.role === 'mentor') return sameId(user._id, mentorId);
  if (user.role === 'superMentor') return sameId(await exports.superMentorOfMentor(mentorId), user._id);
  return false;
};
exports.canAccessSuperMentor = (user, superMentorId) =>
  user.role === 'admin' || (user.role === 'superMentor' && sameId(user._id, superMentorId));
