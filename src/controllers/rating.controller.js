const Rating = require('../models/Rating');
const MentorRating = require('../models/MentorRating');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const { ok, created } = require('../utils/response');
const access = require('../services/access.service');
const { parsePage, pageMeta } = require('../utils/pagination');
const { today, toDay } = require('../utils/dates');
const { sameId } = require('../utils/misc');

exports.create = asyncHandler(async (req, res) => {
  const { ratingType, rating, feedback } = req.body;
  const u = req.user;
  let student;
  if (ratingType === 'student_self') {
    if (u.role !== 'student') throw new ApiError(403, 'Only students can submit self ratings');
    student = u._id;
  } else {
    if (!req.body.studentId) throw new ApiError(400, 'studentId is required');
    student = req.body.studentId;
    if (ratingType === 'mentor' && !(u.role === 'mentor' && sameId(await access.mentorOfStudent(student), u._id))) throw new ApiError(403, 'Only the assigned mentor can submit a mentor rating');
    if (ratingType === 'super_mentor' && !(u.role === 'superMentor' && sameId(await access.superMentorOfStudent(student), u._id))) throw new ApiError(403, 'Only the assigned Super Mentor can submit a super mentor rating');
  }
  const date = req.body.date ? toDay(req.body.date) : today();
  if (date > today()) throw new ApiError(400, 'Cannot rate a future date');
  const doc = await Rating.create({ student, ratedBy: u._id, ratingType, rating, feedback, date }); // separate per type; never merged
  created(res, doc, 'Rating saved');
});

exports.list = asyncHandler(async (req, res) => {
  const filter = await access.scopeFilter(req.user);
  const q = req.query;
  if (q.studentId && req.user.role !== 'student') {
    if (!(await access.canAccessStudent(req.user, q.studentId))) return ok(res, [], 'Ratings fetched', 200, pageMeta(1, 20, 0));
    filter.student = q.studentId;
  }
  if (q.ratingType) filter.ratingType = q.ratingType;
  if (q.from || q.to) filter.date = { ...(q.from && { $gte: toDay(q.from) }), ...(q.to && { $lte: toDay(q.to) }) };
  const { page, limit, skip } = parsePage(q);
  const [items, total] = await Promise.all([
    Rating.find(filter).sort({ date: -1 }).skip(skip).limit(limit).populate('student ratedBy', 'name role').lean(),
    Rating.countDocuments(filter),
  ]);
  ok(res, items, 'Ratings fetched', 200, pageMeta(page, limit, total));
});

exports.createMentorRating = asyncHandler(async (req, res) => {
  const b = req.body;
  if (!sameId(await access.superMentorOfMentor(b.mentorId), req.user._id)) throw new ApiError(403, 'You can only rate Mentors assigned to you');
  const crit = [b.monitoringConsistency, b.goalReviewConsistency, b.feedbackQuality, b.studentProgressMonitoring, b.timelyApprovals, b.studentSupport];
  const overallRating = b.overallRating ?? +(crit.reduce((a, c) => a + c, 0) / crit.length).toFixed(2);
  const date = b.date ? toDay(b.date) : today();
  const { mentorId, ...rest } = b;
  const doc = await MentorRating.create({ ...rest, mentor: mentorId, superMentor: req.user._id, overallRating, date });
  created(res, doc, 'Mentor rating saved');
});

exports.listMentorRatings = asyncHandler(async (req, res) => {
  const u = req.user, q = req.query;
  const filter = {};
  if (u.role === 'mentor') filter.mentor = u._id;
  else if (u.role === 'superMentor') filter.superMentor = u._id;
  else if (u.role !== 'admin') throw new ApiError(403, 'Not permitted');
  if (q.mentorId) { if (filter.mentor && !sameId(filter.mentor, q.mentorId)) throw new ApiError(403, 'Outside your access scope'); filter.mentor = q.mentorId; }
  if (q.from || q.to) filter.date = { ...(q.from && { $gte: toDay(q.from) }), ...(q.to && { $lte: toDay(q.to) }) };
  const { page, limit, skip } = parsePage(q);
  const [items, total] = await Promise.all([
    MentorRating.find(filter).sort({ date: -1 }).skip(skip).limit(limit).populate('mentor superMentor', 'name').lean(),
    MentorRating.countDocuments(filter),
  ]);
  ok(res, items, 'Mentor ratings fetched', 200, pageMeta(page, limit, total));
});
