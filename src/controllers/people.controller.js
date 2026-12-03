const User = require('../models/User');
const Assignment = require('../models/Assignment');
const access = require('../services/access.service');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const { ok } = require('../utils/response');
const { sameId } = require('../utils/misc');

const USER_FIELDS = 'name email role status joiningDate profilePhoto studentType';

exports.listAssigned = asyncHandler(async (req, res) => {
  const { role } = req.query;
  let items;

  if (role === 'student' && ['mentor', 'superMentor'].includes(req.user.role)) {
    const mentorIds = req.user.role === 'mentor'
      ? [req.user._id]
      : await access.mentorsOfSuperMentor(req.user._id);
    const assignments = await Assignment.find({
      type: 'student_mentor',
      mentor: { $in: mentorIds },
      status: 'active',
    })
      .sort({ startDate: -1 })
      .populate('student', USER_FIELDS)
      .populate('mentor', 'name email')
      .lean();

    items = assignments
      .filter((assignment) => assignment.student)
      .map((assignment) => ({ ...assignment.student, mentor: assignment.mentor }));
  } else if (role === 'mentor' && req.user.role === 'superMentor') {
    const assignments = await Assignment.find({
      type: 'mentor_supermentor',
      superMentor: req.user._id,
      status: 'active',
    })
      .sort({ startDate: -1 })
      .populate('mentor', USER_FIELDS)
      .lean();

    items = assignments.map((assignment) => assignment.mentor).filter(Boolean);
  } else {
    throw new ApiError(403, 'You do not have permission to view these users');
  }

  ok(res, items, 'Assigned users fetched');
});

exports.getAssigned = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select(USER_FIELDS);
  if (!user) throw new ApiError(404, 'User not found');

  let allowed = false;
  if (user.role === 'student') {
    allowed = await access.canAccessStudent(req.user, user._id);
  } else if (user.role === 'mentor' && req.user.role === 'superMentor') {
    allowed = sameId(await access.superMentorOfMentor(user._id), req.user._id);
  }
  if (!allowed) throw new ApiError(403, 'You do not have permission to view this user');

  ok(res, user, 'User fetched');
});
