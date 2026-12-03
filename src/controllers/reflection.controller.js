const Reflection = require('../models/Reflection');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const { ok, created } = require('../utils/response');
const access = require('../services/access.service');
const { notify } = require('../services/notification.service');
const { parsePage, pageMeta } = require('../utils/pagination');
const { today, toDay } = require('../utils/dates');
const { sameId } = require('../utils/misc');

const load = async (user, id) => {
  const r = await Reflection.findById(id);
  if (!r || !(await access.canAccessStudent(user, r.student))) throw new ApiError(404, 'Reflection not found');
  return r;
};

exports.create = asyncHandler(async (req, res) => {
  const date = req.body.date ? toDay(req.body.date) : today();
  if (date > today()) throw new ApiError(400, 'Cannot write a reflection for a future date');
  const r = await Reflection.create({ ...req.body, date, student: req.user._id });
  const mentor = await access.mentorOfStudent(req.user._id);
  await notify(mentor, { title: 'Reflection submitted', message: `${req.user.name} submitted a daily reflection`, type: 'reflection_submitted', kind: 'Reflection', id: r._id });
  created(res, r, 'Reflection saved');
});

exports.list = asyncHandler(async (req, res) => {
  const filter = await access.scopeFilter(req.user);
  if (req.query.studentId && req.user.role !== 'student') {
    if (!(await access.canAccessStudent(req.user, req.query.studentId))) return ok(res, [], 'Reflections fetched', 200, pageMeta(1, 20, 0));
    filter.student = req.query.studentId;
  }
  if (req.query.from || req.query.to) filter.date = { ...(req.query.from && { $gte: toDay(req.query.from) }), ...(req.query.to && { $lte: toDay(req.query.to) }) };
  const { page, limit, skip } = parsePage(req.query);
  const [items, total] = await Promise.all([
    Reflection.find(filter).select('-__v').sort({ date: -1 }).skip(skip).limit(limit).populate('student', 'name email').lean(),
    Reflection.countDocuments(filter),
  ]);
  ok(res, items, 'Reflections fetched', 200, pageMeta(page, limit, total));
});

exports.get = asyncHandler(async (req, res) => ok(res, await (await load(req.user, req.params.id)).populate('student', 'name email')));

exports.update = asyncHandler(async (req, res) => {
  const r = await load(req.user, req.params.id);
  if (!sameId(r.student, req.user._id)) throw new ApiError(403, 'Only the author can edit a reflection');
  Object.assign(r, req.body); // mentor/super mentor comments are not in the validator => cannot be set here
  await r.save();
  ok(res, r, 'Reflection updated');
});

const feedback = (role) => asyncHandler(async (req, res) => {
  const r = await load(req.user, req.params.id);
  if (role === 'mentor') { r.mentorComments = req.body.comments; r.mentorCommentedAt = new Date(); }
  else { r.superMentorComments = req.body.comments; r.superMentorCommentedAt = new Date(); }
  await r.save();
  await notify(r.student, { title: 'Reflection feedback', message: `Your ${role === 'mentor' ? 'mentor' : 'Super Mentor'} commented on your reflection`, type: 'reflection_submitted', kind: 'Reflection', id: r._id });
  ok(res, r, 'Feedback saved');
});
exports.mentorFeedback = feedback('mentor');
exports.superMentorFeedback = feedback('superMentor');
