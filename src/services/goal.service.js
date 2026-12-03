const Goal = require('../models/Goal');
const GoalReview = require('../models/GoalReview');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const withTransaction = require('../utils/transaction');
const notificationService = require('./notification.service');
const auditService = require('./audit.service');
const access = require('./access.service');
const { parsePage, pageMeta } = require('../utils/pagination');
const { sameId, escapeRegex } = require('../utils/misc');
const { toDay, today } = require('../utils/dates');

const ownerRoleOf = (goal) => goal.ownerRole || 'student';
const isOwner = (user, goal) => sameId(goal.student, user._id) && ownerRoleOf(goal) === user.role;
const studentOwnerFilter = { $or: [{ ownerRole: 'student' }, { ownerRole: { $exists: false } }] };
const studentGoalScope = (studentIds) => ({
  student: { $in: studentIds },
  ...studentOwnerFilter,
});
const mentorGoalScope = (mentorIds) => ({ student: { $in: mentorIds }, ownerRole: 'mentor' });
const superMentorGoalScope = (superMentorId) => ({ student: superMentorId, ownerRole: 'superMentor' });

async function goalScope(user, ownerRole) {
  if (user.role === 'admin') {
    if (ownerRole === 'mentor') return { ownerRole: 'mentor' };
    if (ownerRole === 'student') return studentOwnerFilter;
    if (ownerRole === 'superMentor') return { ownerRole: 'superMentor' };
    return {};
  }
  if (user.role === 'student') {
    return ['mentor', 'superMentor'].includes(ownerRole) ? { _id: null } : { student: user._id, ...studentOwnerFilter };
  }
  if (user.role === 'mentor') {
    if (ownerRole === 'superMentor') return { _id: null };
    if (ownerRole === 'mentor') return { student: user._id, ownerRole: 'mentor' };
    if (ownerRole === 'student') return studentGoalScope(await access.studentsOfMentor(user._id));
    return studentGoalScope(await access.studentsOfMentor(user._id));
  }
  if (user.role === 'superMentor') {
    if (ownerRole === 'superMentor') return superMentorGoalScope(user._id);
    const mentors = await access.mentorsOfSuperMentor(user._id);
    const students = await access.studentsOfSuperMentor(user._id);
    if (ownerRole === 'mentor') return mentorGoalScope(mentors);
    if (ownerRole === 'student') return studentGoalScope(students);
    return {
      $or: [
        studentGoalScope(students),
        mentorGoalScope(mentors),
      ],
    };
  }
  return { _id: null };
}

async function canAccessGoal(user, goal, session) {
  if (ownerRoleOf(goal) === 'superMentor') {
    return access.canAccessSuperMentor(user, goal.student);
  }
  if (ownerRoleOf(goal) === 'mentor') {
    if (user.role === 'superMentor') {
      return sameId(await access.superMentorOfMentor(goal.student, session), user._id);
    }
    return access.canAccessMentor(user, goal.student);
  }
  return access.canAccessStudent(user, goal.student);
}

const move = (goal, to, user, note) => {
  goal.statusHistory.push({ from: goal.status, to, changedBy: user._id, note });
  goal.status = to;
};
const getOr404 = async (id, session) => {
  const g = await Goal.findById(id).session(session || null);
  if (!g) throw new ApiError(404, 'Goal not found');
  return g;
};
const visibleOr404 = async (user, goal) => {
  if (!(await canAccessGoal(user, goal))) throw new ApiError(404, 'Goal not found');
  if (['mentor', 'superMentor'].includes(user.role) && goal.status === 'draft' && !isOwner(user, goal)) throw new ApiError(404, 'Goal not found');
};
const needReason = (reason, label = 'A reason') => {
  if (!reason || !reason.trim()) throw new ApiError(400, `${label} is required`);
};

exports.create = async (user, data) => {
  const goal = new Goal({ ...data, student: user._id, ownerRole: user.role, status: 'draft' });
  goal.statusHistory.push({ from: null, to: 'draft', changedBy: user._id, note: 'Created' });
  await goal.save();
  return goal;
};

exports.list = async (user, q) => {
  const clauses = [await goalScope(user, q.ownerRole)];
  if (q.studentId && user.role !== 'student') {
    const ownerAllowed = q.ownerRole === 'mentor'
      ? await access.canAccessMentor(user, q.studentId)
      : q.ownerRole === 'superMentor'
        ? access.canAccessSuperMentor(user, q.studentId)
        : await access.canAccessStudent(user, q.studentId);
    if (!ownerAllowed) return { items: [], meta: pageMeta(1, 20, 0) };
    clauses.push({ student: q.studentId });
  }
  const filter = { $and: clauses };
  const canListDrafts = user.role === 'student' || user.role === 'admin'
    || (user.role === 'mentor' && q.ownerRole === 'mentor')
    || (user.role === 'superMentor' && q.ownerRole === 'superMentor');
  if (!canListDrafts) filter.status = { $ne: 'draft' };
  if (q.status) filter.status = q.status === 'draft' && !canListDrafts ? 'none' : q.status;
  if (q.category) filter.category = q.category;
  if (q.priority) filter.priority = q.priority;
  if (q.search) filter.title = { $regex: escapeRegex(q.search), $options: 'i' };
  const { page, limit, skip } = parsePage(q);
  const [items, total] = await Promise.all([
    Goal.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('student', 'name email profilePhoto'),
    Goal.countDocuments(filter),
  ]);
  return { items, meta: pageMeta(page, limit, total) };
};

exports.get = async (user, id) => {
  const goal = await getOr404(id);
  await visibleOr404(user, goal);
  await goal.populate('student', 'name email profilePhoto');
  const reviews = await GoalReview.find({ goal: goal._id }).sort({ reviewedAt: 1 }).populate('reviewer', 'name role');
  return { ...goal.toJSON(), reviews };
};

exports.update = async (user, id, data) => {
  const goal = await getOr404(id);
  if (!isOwner(user, goal)) throw new ApiError(404, 'Goal not found');
  if (!['draft', 'mentor_rejected', 'rejected'].includes(goal.status)) {
    throw new ApiError(409, 'Goal can only be edited while in draft or after rejection');
  }
  Object.assign(goal, data);
  await goal.save();
  return goal;
};

exports.removeDraft = async (user, id) => withTransaction(async (s) => {
  const goal = await getOr404(id, s);
  if (!isOwner(user, goal)) throw new ApiError(404, 'Goal not found');
  if (goal.status !== 'draft') throw new ApiError(409, 'Only draft goals can be deleted');
  if (await GoalReview.exists({ goal: goal._id }).session(s || null)) {
    throw new ApiError(409, 'Goals with review history cannot be deleted');
  }
  await auditService.audit({
    user, action: 'GOAL_DRAFT_DELETED', entityType: 'Goal', entityId: goal._id,
    previousValue: { status: goal.status, title: goal.title },
  }, s);
  await goal.deleteOne({ session: s || undefined });
});

exports.submit = async (user, id) => {
  return withTransaction(async (s) => {
    const goal = await getOr404(id, s);
    if (!isOwner(user, goal)) throw new ApiError(404, 'Goal not found');
    const ownerRole = ownerRoleOf(goal);
    const editableStatuses = ownerRole === 'student'
      ? ['draft', 'mentor_rejected', 'rejected']
      : ['draft', 'rejected'];
    if (!editableStatuses.includes(goal.status)) throw new ApiError(409, `Cannot submit a goal in status "${goal.status}"`);
    if (toDay(goal.targetDate) < today()) throw new ApiError(400, 'Target date cannot be in the past');
    let reviewers;
    if (ownerRole === 'student') {
      reviewers = [await access.mentorOfStudent(user._id, s)].filter(Boolean);
    } else if (ownerRole === 'mentor') {
      reviewers = [await access.superMentorOfMentor(user._id, s)].filter(Boolean);
    } else {
      reviewers = (await User.find({ role: 'admin', status: 'active' }).select('_id').session(s || null).lean()).map((admin) => admin._id);
    }
    if (!reviewers.length) {
      const message = ownerRole === 'student'
        ? 'You have no active mentor assigned. Contact an administrator.'
        : ownerRole === 'mentor'
          ? 'You have no active Super Mentor assigned. Contact an administrator.'
          : 'No active administrators are available to review this goal.';
      throw new ApiError(409, message);
    }
    const previousStatus = goal.status;
    const nextStatus = ownerRole === 'student'
      ? 'pending_mentor_approval'
      : ownerRole === 'mentor'
        ? 'pending_super_mentor_approval'
        : 'pending_admin_approval';
    const reviewNote = ownerRole === 'student'
      ? 'Submitted for mentor approval'
      : ownerRole === 'mentor'
        ? 'Submitted for Super Mentor approval'
        : 'Submitted for admin approval';
    move(goal, nextStatus, user, reviewNote);
    await goal.save({ session: s });
    await notificationService.notify(reviewers, {
      title: 'Goal submitted',
      message: `${user.name} submitted "${goal.title}" for review`,
      type: 'goal_submitted',
      kind: 'Goal',
      id: goal._id,
    }, s);
    await auditService.audit({ user, action: 'GOAL_SUBMITTED', entityType: 'Goal', entityId: goal._id, previousValue: { status: previousStatus }, newValue: { status: goal.status } }, s);
    return goal;
  });
};

exports.start = async (user, id) => {
  const goal = await getOr404(id);
  if (!isOwner(user, goal)) throw new ApiError(404, 'Goal not found');
  if (goal.status !== 'approved') throw new ApiError(409, 'Only approved goals can be started');
  move(goal, 'in_progress', user, 'Started');
  await goal.save();
  return goal;
};

/** Mentor: approve | reject | request_changes (pending goals) and verify_completion | reject_completion. */
exports.mentorReview = async (user, id, { action, comments, comment, reason }) => {
  return withTransaction(async (s) => {
    const goal = await getOr404(id, s);
    if (ownerRoleOf(goal) !== 'student' || !(await access.canAccessStudent(user, goal.student)) || goal.status === 'draft') {
      throw new ApiError(404, 'Goal not found');
    }
    const previousValue = { status: goal.status, completionVerification: goal.completionVerification };
    const reviewComments = comments || comment || (action === 'request_changes' ? reason : undefined);
    const rejectionReason = reason || (action.includes('reject') ? reviewComments : undefined);
    const isCompletion = ['verify_completion', 'reject_completion'].includes(action);
    let notifyType, notifyMsg;

    if (isCompletion) {
      if (goal.completionVerification !== 'pending') throw new ApiError(409, 'No completion awaiting verification');
      if (action === 'verify_completion') {
        goal.completionVerification = 'verified';
        goal.verifiedBy = user._id;
        goal.completionDate = new Date();
        move(goal, 'completed', user, 'Completion verified by mentor');
        notifyType = 'goal_completed'; notifyMsg = `Your goal "${goal.title}" was verified as completed`;
      } else {
        needReason(rejectionReason, 'A rejection reason');
        goal.completionVerification = 'rejected';
        move(goal, 'in_progress', user, `Completion rejected: ${rejectionReason}`);
        notifyType = 'goal_rejected'; notifyMsg = `Your completion of "${goal.title}" was not accepted: ${rejectionReason}`;
      }
    } else {
      if (goal.status !== 'pending_mentor_approval') throw new ApiError(409, `Goal is not awaiting mentor review (status "${goal.status}")`);
      if (action === 'approve') {
        const sm = await access.superMentorOfStudent(goal.student, s);
        if (!sm) throw new ApiError(409, 'You have no active Super Mentor assigned; cannot forward for final approval');
        move(goal, 'mentor_approved', user, 'Approved by mentor');
        move(goal, 'pending_super_mentor_approval', user, 'Forwarded to super mentor');
        await notificationService.notify(sm, { title: 'Goal awaiting final approval', message: `"${goal.title}" was approved by the mentor`, type: 'goal_submitted', kind: 'Goal', id: goal._id }, s);
        notifyType = 'goal_approved'; notifyMsg = `Your goal "${goal.title}" was approved by your mentor and sent for final approval`;
      } else if (action === 'reject') {
        needReason(rejectionReason, 'A rejection reason');
        move(goal, 'mentor_rejected', user, `Rejected by mentor: ${rejectionReason}`);
        notifyType = 'goal_rejected'; notifyMsg = `Your goal "${goal.title}" was rejected: ${rejectionReason}`;
      } else if (action === 'request_changes') {
        needReason(reviewComments, 'Change request comments');
        move(goal, 'draft', user, `Changes requested by mentor: ${reviewComments}`);
        notifyType = 'goal_changes_requested'; notifyMsg = `Your mentor requested changes on "${goal.title}"`;
      } else throw new ApiError(400, 'Invalid action for mentor review');
    }

    await goal.save({ session: s });
    await GoalReview.create([{
      goal: goal._id, reviewer: user._id, reviewerRole: 'mentor', action,
      comments: reviewComments, rejectionReason,
    }], { session: s });
    await notificationService.notify(goal.student, { title: 'Goal update', message: notifyMsg, type: notifyType, kind: 'Goal', id: goal._id }, s);
    await auditService.audit({
      user, action: `GOAL_MENTOR_${action.toUpperCase()}`, entityType: 'Goal', entityId: goal._id,
      previousValue, newValue: { status: goal.status, completionVerification: goal.completionVerification, comments: reviewComments, reason: rejectionReason },
    }, s);
    return goal;
  });
};

/** Super Mentor reviews mentors' own goals and grants student goals final approval. */
exports.superMentorReview = async (user, id, { action, comments, comment, reason }) => {
  return withTransaction(async (s) => {
    const goal = await getOr404(id, s);
    const ownerRole = ownerRoleOf(goal);
    const sm = ownerRole === 'mentor'
      ? await access.superMentorOfMentor(goal.student, s)
      : await access.superMentorOfStudent(goal.student, s);
    if (!sameId(sm, user._id)) throw new ApiError(404, 'Goal not found');
    const reviewComments = comments || comment || (action === 'request_changes' ? reason : undefined);
    const rejectionReason = reason || (action.includes('reject') ? reviewComments : undefined);
    const isCompletion = ['verify_completion', 'reject_completion'].includes(action);
    if (isCompletion && ownerRole !== 'mentor') {
      throw new ApiError(400, 'Student goal completion must be verified by the assigned mentor');
    }
    const previousValue = { status: goal.status, completionVerification: goal.completionVerification };
    let type, msg;
    if (isCompletion) {
      if (goal.completionVerification !== 'pending') throw new ApiError(409, 'No completion awaiting verification');
      if (action === 'verify_completion') {
        goal.completionVerification = 'verified';
        goal.verifiedBy = user._id;
        goal.completionDate = new Date();
        move(goal, 'completed', user, 'Completion verified by Super Mentor');
        type = 'goal_completed'; msg = `Your goal "${goal.title}" was verified as completed`;
      } else {
        needReason(rejectionReason, 'A rejection reason');
        goal.completionVerification = 'rejected';
        move(goal, 'in_progress', user, `Completion rejected: ${rejectionReason}`);
        type = 'goal_rejected'; msg = `Your completion of "${goal.title}" was not accepted: ${rejectionReason}`;
      }
    } else {
      if (goal.status !== 'pending_super_mentor_approval') {
        throw new ApiError(409, `Goal is not awaiting final approval (status "${goal.status}")`);
      }
      if (action === 'approve') {
        move(goal, 'approved', user, 'Final approval by super mentor');
        type = 'goal_approved'; msg = `Your goal "${goal.title}" received final approval`;
      } else if (action === 'reject') {
        needReason(rejectionReason, 'A rejection reason');
        move(goal, 'rejected', user, `Rejected by super mentor: ${rejectionReason}`);
        type = 'goal_rejected'; msg = `Your goal "${goal.title}" was rejected: ${rejectionReason}`;
      } else if (action === 'request_changes') {
        needReason(reviewComments, 'Change request comments');
        move(goal, 'draft', user, `Changes requested by super mentor: ${reviewComments}`);
        type = 'goal_changes_requested'; msg = `Changes were requested on "${goal.title}"`;
      } else throw new ApiError(400, 'Invalid action for super mentor review');
    }

    await goal.save({ session: s });
    await GoalReview.create([{
      goal: goal._id, reviewer: user._id, reviewerRole: 'superMentor', action,
      comments: reviewComments, rejectionReason,
    }], { session: s });
    const mentor = ownerRole === 'student' ? await access.mentorOfStudent(goal.student, s) : null;
    await notificationService.notify([goal.student, mentor], { title: 'Goal update', message: msg, type, kind: 'Goal', id: goal._id }, s);
    await auditService.audit({
      user, action: `GOAL_SUPER_MENTOR_${action.toUpperCase()}`, entityType: 'Goal', entityId: goal._id,
      previousValue, newValue: { status: goal.status, completionVerification: goal.completionVerification, comments: reviewComments, reason: rejectionReason },
    }, s);
    return goal;
  });
};

/** Admin approval for Super Mentors' own goals and completion submissions. */
exports.adminReview = async (user, id, { action, comments, comment, reason }) => {
  if (user.role !== 'admin') throw new ApiError(403, 'Only admins can review Super Mentor goals');
  return withTransaction(async (s) => {
    const goal = await getOr404(id, s);
    if (ownerRoleOf(goal) !== 'superMentor') throw new ApiError(404, 'Goal not found');
    const reviewComments = comments || comment || (action === 'request_changes' ? reason : undefined);
    const rejectionReason = reason || (action.includes('reject') ? reviewComments : undefined);
    const isCompletion = ['verify_completion', 'reject_completion'].includes(action);
    const previousValue = { status: goal.status, completionVerification: goal.completionVerification };
    let type, message;

    if (isCompletion) {
      if (goal.completionVerification !== 'pending') throw new ApiError(409, 'No completion awaiting verification');
      if (action === 'verify_completion') {
        goal.completionVerification = 'verified';
        goal.verifiedBy = user._id;
        goal.completionDate = new Date();
        move(goal, 'completed', user, 'Completion verified by admin');
        type = 'goal_completed';
        message = `Your goal "${goal.title}" was verified as completed`;
      } else {
        needReason(rejectionReason, 'A rejection reason');
        goal.completionVerification = 'rejected';
        move(goal, 'in_progress', user, `Completion rejected: ${rejectionReason}`);
        type = 'goal_rejected';
        message = `Your completion of "${goal.title}" was not accepted: ${rejectionReason}`;
      }
    } else {
      if (goal.status !== 'pending_admin_approval') {
        throw new ApiError(409, `Goal is not awaiting admin approval (status "${goal.status}")`);
      }
      if (action === 'approve') {
        move(goal, 'approved', user, 'Approved by admin');
        type = 'goal_approved';
        message = `Your goal "${goal.title}" received admin approval`;
      } else if (action === 'reject') {
        needReason(rejectionReason, 'A rejection reason');
        move(goal, 'rejected', user, `Rejected by admin: ${rejectionReason}`);
        type = 'goal_rejected';
        message = `Your goal "${goal.title}" was rejected: ${rejectionReason}`;
      } else if (action === 'request_changes') {
        needReason(reviewComments, 'Change request comments');
        move(goal, 'draft', user, `Changes requested by admin: ${reviewComments}`);
        type = 'goal_changes_requested';
        message = `Changes were requested on "${goal.title}"`;
      } else throw new ApiError(400, 'Invalid action for admin goal review');
    }

    await goal.save({ session: s });
    await GoalReview.create([{
      goal: goal._id, reviewer: user._id, reviewerRole: 'admin', action,
      comments: reviewComments, rejectionReason,
    }], { session: s });
    await notificationService.notify(goal.student, {
      title: 'Goal update', message, type, kind: 'Goal', id: goal._id,
    }, s);
    await auditService.audit({
      user, action: `GOAL_ADMIN_${action.toUpperCase()}`, entityType: 'Goal', entityId: goal._id,
      previousValue, newValue: { status: goal.status, completionVerification: goal.completionVerification, comments: reviewComments, reason: rejectionReason },
    }, s);
    return goal;
  });
};

/** Goal owners submit completion details for their assigned reviewer to verify. */
exports.complete = async (user, id, data, attachment) => {
  return withTransaction(async (s) => {
    const goal = await getOr404(id, s);
    if (!isOwner(user, goal)) throw new ApiError(404, 'Goal not found');
    if (!['approved', 'in_progress'].includes(goal.status)) throw new ApiError(409, 'Only approved / in-progress goals can be completed');
    if (goal.completionVerification === 'pending') throw new ApiError(409, 'Completion is already awaiting mentor verification');
    let reviewers;
    if (ownerRoleOf(goal) === 'student') {
      reviewers = [await access.mentorOfStudent(user._id, s)].filter(Boolean);
    } else if (ownerRoleOf(goal) === 'mentor') {
      reviewers = [await access.superMentorOfMentor(user._id, s)].filter(Boolean);
    } else {
      reviewers = (await User.find({ role: 'admin', status: 'active' }).select('_id').session(s || null).lean()).map((admin) => admin._id);
    }
    if (!reviewers.length) throw new ApiError(409, 'No assigned reviewer is available. Contact an administrator.');
    const previousValue = { status: goal.status, completionVerification: goal.completionVerification };
    Object.assign(goal, {
      completionDescription: data.completionDescription, whatILearned: data.whatILearned,
      supportingLink: data.supportingLink, completionVerification: 'pending', completionSubmittedAt: new Date(),
    });
    if (attachment) goal.supportingAttachment = attachment;
    if (goal.status === 'approved') move(goal, 'in_progress', user, 'Work started');
    goal.statusHistory.push({ from: goal.status, to: goal.status, changedBy: user._id, note: 'Completion submitted for reviewer verification' });
    await goal.save({ session: s });
    await notificationService.notify(reviewers, { title: 'Goal completion to verify', message: `${user.name} marked "${goal.title}" as complete`, type: 'goal_completed', kind: 'Goal', id: goal._id }, s);
    await auditService.audit({
      user, action: 'GOAL_COMPLETION_SUBMITTED', entityType: 'Goal', entityId: goal._id,
      previousValue,
      newValue: { status: goal.status, completionVerification: goal.completionVerification },
    }, s);
    return goal;
  });
};
