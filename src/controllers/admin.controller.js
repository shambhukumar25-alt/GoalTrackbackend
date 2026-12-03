const User = require('../models/User');
const Goal = require('../models/Goal');
const Leave = require('../models/LeaveApplication');
const Assignment = require('../models/Assignment');
const Setting = require('../models/Setting');
const AuditLog = require('../models/AuditLog');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const { ok, created } = require('../utils/response');
const { audit } = require('../services/audit.service');
const { assertAllowedDomain } = require('../services/auth.service');
const withTransaction = require('../utils/transaction');
const { parsePage, pageMeta } = require('../utils/pagination');
const { escapeRegex, sameId } = require('../utils/misc');

const snap = (u) => ({ name: u.name, email: u.email, role: u.role, status: u.status, joiningDate: u.joiningDate });

exports.createUser = asyncHandler(async (req, res) => {
  const { name, email, role, joiningDate } = req.body;
  assertAllowedDomain(email);
  const user = await withTransaction(async (s) => {
    if (await User.exists({ email }).session(s || null)) throw new ApiError(409, 'A user with this email already exists');
    const [u] = await User.create([{ name, email, role, joiningDate, status: 'active' }], { session: s || undefined }); // googleId bound at first Google login
    await audit({ user: req.user, action: 'USER_CREATED', entityType: 'User', entityId: u._id, newValue: snap(u) }, s);
    return u;
  });
  created(res, user, 'User created');
});

exports.listUsers = asyncHandler(async (req, res) => {
  const { role, status, search } = req.query;
  const filter = {};
  if (role) filter.role = role;
  if (status) filter.status = status;
  if (search) { const rx = new RegExp(escapeRegex(search), 'i'); filter.$or = [{ name: rx }, { email: rx }]; }
  const { page, limit, skip } = parsePage(req.query);
  const [items, total] = await Promise.all([
    User.find(filter)
      .select('name email phone campus studentType role status')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    User.countDocuments(filter),
  ]);
  ok(res, items, 'Users fetched', 200, pageMeta(page, limit, total));
});

exports.updateUser = asyncHandler(async (req, res) => {
  const u = await User.findById(req.params.id);
  if (!u) throw new ApiError(404, 'User not found');
  const prev = snap(u);
  Object.assign(u, req.body);
  await withTransaction(async (s) => {
    await u.save({ session: s || undefined });
    await audit({ user: req.user, action: 'USER_UPDATED', entityType: 'User', entityId: u._id, previousValue: prev, newValue: snap(u) }, s);
  });
  ok(res, u, 'User updated');
});

async function assertNotLastAdmin(u) {
  if (u.role === 'admin' && u.status === 'active' && (await User.countDocuments({ role: 'admin', status: 'active' })) <= 1) {
    throw new ApiError(409, 'Cannot remove or deactivate the last active admin');
  }
}

exports.setStatus = asyncHandler(async (req, res) => {
  const u = await User.findById(req.params.id);
  if (!u) throw new ApiError(404, 'User not found');
  if (sameId(u._id, req.user._id)) throw new ApiError(409, 'You cannot change your own account status');
  if (u.status === req.body.status) throw new ApiError(409, `User is already ${u.status}`);
  if (req.body.status === 'inactive') await assertNotLastAdmin(u);
  const prev = u.status;
  u.status = req.body.status;
  await withTransaction(async (s) => {
    await u.save({ session: s || undefined });
    await audit({ user: req.user, action: u.status === 'active' ? 'USER_ACTIVATED' : 'USER_DEACTIVATED', entityType: 'User', entityId: u._id, previousValue: { status: prev }, newValue: { status: u.status } }, s);
  });
  ok(res, u, `User ${u.status === 'active' ? 'activated' : 'deactivated'}`);
});

exports.setRole = asyncHandler(async (req, res) => {
  const u = await User.findById(req.params.id);
  if (!u) throw new ApiError(404, 'User not found');
  if (sameId(u._id, req.user._id)) throw new ApiError(409, 'You cannot change your own role');
  if (u.role === req.body.role) throw new ApiError(409, `User already has role ${u.role}`);
  await assertNotLastAdmin(u);
  if (await Assignment.exists({ status: 'active', $or: [{ student: u._id }, { mentor: u._id }, { superMentor: u._id }] })) {
    throw new ApiError(409, 'End this user\'s active assignments before changing their role');
  }
  const prev = u.role;
  u.role = req.body.role;
  await withTransaction(async (s) => {
    await u.save({ session: s || undefined });
    await audit({ user: req.user, action: 'ROLE_CHANGED', entityType: 'User', entityId: u._id, previousValue: { role: prev }, newValue: { role: u.role } }, s);
  });
  ok(res, u, 'Role updated');
});

const listOf = (Model, label, pop) => asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.studentId) filter.student = req.query.studentId;
  if (req.query.ownerRole) filter.ownerRole = req.query.ownerRole;
  const { page, limit, skip } = parsePage(req.query);
  const [items, total] = await Promise.all([Model.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate(pop), Model.countDocuments(filter)]);
  ok(res, items, `${label} fetched`, 200, pageMeta(page, limit, total));
});
exports.goals = listOf(Goal, 'Goals', { path: 'student', select: 'name email' });
exports.leaves = listOf(Leave, 'Leaves', { path: 'student', select: 'name email' });

exports.listSettings = asyncHandler(async (req, res) => ok(res, await Setting.find().sort({ key: 1 })));
exports.putSetting = asyncHandler(async (req, res) => {
  const prev = await Setting.findOne({ key: req.params.key }).lean();
  const doc = await Setting.findOneAndUpdate({ key: req.params.key }, { value: req.body.value, updatedBy: req.user._id }, { upsert: true, new: true, runValidators: true });
  await audit({ user: req.user, action: 'SETTING_CHANGED', entityType: 'Setting', entityId: doc._id, previousValue: prev?.value, newValue: doc.value });
  ok(res, doc, 'Setting saved');
});

exports.auditLogs = asyncHandler(async (req, res) => {
  const q = req.query, filter = {};
  if (q.entityType) filter.entityType = q.entityType;
  if (q.action) filter.action = q.action;
  if (q.performedBy) filter.performedBy = q.performedBy;
  if (q.from || q.to) filter.timestamp = { ...(q.from && { $gte: q.from }), ...(q.to && { $lte: q.to }) };
  const { page, limit, skip } = parsePage(q);
  const [items, total] = await Promise.all([
    AuditLog.find(filter).sort({ timestamp: -1 }).skip(skip).limit(limit).populate('performedBy', 'name email role'),
    AuditLog.countDocuments(filter),
  ]);
  ok(res, items, 'Audit logs fetched', 200, pageMeta(page, limit, total));
});
