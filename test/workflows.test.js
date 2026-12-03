const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Assignment = require('../src/models/Assignment');
const Goal = require('../src/models/Goal');
const GoalReview = require('../src/models/GoalReview');
const User = require('../src/models/User');
const access = require('../src/services/access.service');
const ApiError = require('../src/utils/ApiError');
const { today, DAY } = require('../src/utils/dates');

const sessionStub = () => ({
  withTransaction: async (callback) => callback(),
  endSession() {},
});

const rejectedGoalOwners = [
  { role: 'student', id: 'student-owner-id', reviewerId: 'mentor-id', nextStatus: 'pending_mentor_approval' },
  { role: 'mentor', id: 'mentor-owner-id', reviewerId: 'super-mentor-id', nextStatus: 'pending_super_mentor_approval' },
  { role: 'superMentor', id: 'super-mentor-owner-id', reviewerId: ['admin-one', 'admin-two'], nextStatus: 'pending_admin_approval' },
];

function setupStudentGoalSubmission(t, targetDate) {
  const goal = {
    _id: 'goal-id',
    student: 'student-id',
    ownerRole: 'student',
    title: 'Test goal',
    targetDate,
    status: 'draft',
    statusHistory: [],
    save: async () => {},
  };
  t.mock.method(mongoose, 'startSession', async () => sessionStub());
  t.mock.method(Goal, 'findById', () => ({ session: async () => goal }));
  t.mock.method(access, 'mentorOfStudent', async () => 'mentor-id');
  t.mock.method(require('../src/services/notification.service'), 'notify', async () => {});
  t.mock.method(require('../src/services/audit.service'), 'audit', async () => {});

  const service = require('../src/services/goal.service');
  return {
    goal,
    submit: () => service.submit({ _id: 'student-id', role: 'student', name: 'Student' }, 'goal-id'),
  };
}

test('authorization allows admins and students only their own records', async () => {
  assert.equal(await access.canAccessStudent({ role: 'admin', _id: 'admin-id' }, 'student-id'), true);
  assert.equal(await access.canAccessStudent({ role: 'student', _id: 'student-id' }, 'student-id'), true);
  assert.equal(await access.canAccessStudent({ role: 'student', _id: 'student-id' }, 'other-id'), false);
  assert.equal(await access.canAccessStudent({ role: 'unknown', _id: 'user-id' }, 'student-id'), false);
});

test('mentor and super mentor access is limited to active assignment chains', async (t) => {
  t.mock.method(Assignment, 'findOne', (filter) => ({
    session() {
      return {
        lean: async () => {
          if (filter.type === 'student_mentor') return { mentor: 'mentor-id' };
          if (filter.type === 'mentor_supermentor') return { superMentor: 'super-mentor-id' };
          return null;
        },
      };
    },
  }));
  assert.equal(await access.canAccessStudent({ role: 'mentor', _id: 'mentor-id' }, 'student-id'), true);
  assert.equal(await access.canAccessStudent({ role: 'mentor', _id: 'other-mentor-id' }, 'student-id'), false);
  assert.equal(await access.canAccessStudent({ role: 'superMentor', _id: 'super-mentor-id' }, 'student-id'), true);
  assert.equal(await access.canAccessStudent({ role: 'superMentor', _id: 'other-id' }, 'student-id'), false);
  assert.equal(await access.canAccessMentor({ role: 'superMentor', _id: 'super-mentor-id' }, 'mentor-id'), true);
  assert.equal(await access.canAccessMentor({ role: 'superMentor', _id: 'other-id' }, 'mentor-id'), false);
});

test('role guard rejects a mentor from admin-only operations', () => {
  const authorize = require('../src/middleware/auth').authorize;
  let error;
  authorize('admin')({ user: { role: 'mentor' } }, {}, (nextError) => { error = nextError; });
  assert.ok(error instanceof ApiError);
  assert.equal(error.statusCode, 403);
});

test('only admins can submit attendance marks', async (t) => {
  const app = require('../src/app');
  const auth = require('../src/middleware/auth');
  t.mock.method(User, 'findById', async () => ({
    _id: 'mentor-id',
    role: 'mentor',
    status: 'active',
  }));
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    const token = auth.signToken({ _id: 'mentor-id' });
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/attendance`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entries: [{ studentId: '507f1f77bcf86cd799439011', date: '2024-01-01', status: 'present' }],
      }),
    });
    assert.equal(response.status, 403);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('auth responses disable client and intermediary caching', () => {
  const noCache = require('../src/middleware/noCache');
  const headers = {};
  let continued = false;
  noCache({}, { set: (name, value) => { headers[name] = value; } }, () => { continued = true; });
  assert.match(headers['Cache-Control'], /private/);
  assert.match(headers['Cache-Control'], /no-store/);
  assert.match(headers['Cache-Control'], /no-cache/);
  assert.equal(continued, true);
});

test('PATCH /api/users/me saves profile fields and GET /api/auth/me returns them', async (t) => {
  const expressApp = require('../src/app');
  const auth = require('../src/middleware/auth');
  const userModel = require('../src/models/User');
  const user = {
    _id: 'mentor-id',
    name: 'Mentor',
    email: 'mentor@example.com',
    role: 'mentor',
    status: 'active',
    studentType: 'SOP Student',
    save: async () => { user.saveCount += 1; },
    saveCount: 0,
  };
  const student = {
    _id: 'student-id',
    name: 'Student',
    email: 'student@example.com',
    role: 'student',
    status: 'active',
    phone: 'private',
    campus: 'private',
    studentType: 'SOP Student',
    about: 'private',
  };
  t.mock.method(userModel, 'findById', async (id) => (id === user._id ? user : student));

  const server = expressApp.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    const token = auth.signToken(user);
    const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
    const updateResponse = await fetch(`${baseUrl}/users/me`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '+1 555 123 4567',
        campus: 'Central',
        studentType: 'SOB Student',
        about: 'Working on my goals',
      }),
    });
    assert.equal(updateResponse.status, 200);
    const updatedUser = (await updateResponse.json()).data.user;
    assert.equal(updatedUser.phone, '+1 555 123 4567');
    assert.equal(updatedUser.campus, 'Central');
    assert.equal(updatedUser.studentType, 'SOB Student');
    assert.equal(updatedUser.about, 'Working on my goals');
    assert.equal(user.saveCount, 1);

    const profileResponse = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(profileResponse.status, 200);
    const profileUser = (await profileResponse.json()).data.user;
    assert.equal(profileUser.phone, '+1 555 123 4567');
    assert.equal(profileUser.campus, 'Central');
    assert.equal(profileUser.studentType, 'SOB Student');
    assert.equal(profileUser.about, 'Working on my goals');
    assert.equal(profileUser.bio, 'Working on my goals');

    const studentToken = auth.signToken(student);
    const deniedUpdate = await fetch(`${baseUrl}/users/me`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${studentToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: 'not allowed' }),
    });
    assert.equal(deniedUpdate.status, 403);

    const studentProfile = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.equal(studentProfile.status, 200);
    const studentProfileUser = (await studentProfile.json()).data.user;
    for (const field of ['phone', 'campus', 'studentType', 'about', 'bio']) {
      assert.equal(Object.hasOwn(studentProfileUser, field), false);
    }
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('profile update accepts supported fields and requires at least one', () => {
  const schema = require('../src/validators/auth.validator').updateProfile.body;

  assert.deepEqual(schema.parse({
    phone: '+1 555 123 4567',
    campus: 'Central',
    studentType: 'SOP Student',
    about: 'Student profile',
    unrelated: 'ignored',
  }), {
    phone: '+1 555 123 4567',
    campus: 'Central',
    studentType: 'SOP Student',
    about: 'Student profile',
  });
  assert.deepEqual(schema.parse({ bio: 'Legacy frontend field' }), { bio: 'Legacy frontend field' });
  assert.throws(() => schema.parse({}));
  assert.throws(() => schema.parse({ studentType: 'Other' }));
});

test('User schema includes all editable profile fields', () => {
  const User = require('../src/models/User');
  const user = new User({
    name: 'Student',
    email: 'student@example.com',
    role: 'student',
    status: 'active',
    phone: '+1 555 123 4567',
    campus: 'Central',
    studentType: 'SOP Student',
    about: 'Student profile',
  });

  assert.equal(user.validateSync(), undefined);
  for (const field of ['phone', 'campus', 'studentType', 'about']) {
    assert.equal(User.schema.path(field).instance, 'String');
  }
});

test('admin user list includes every role and excludes About', async (t) => {
  const controller = require('../src/controllers/admin.controller');
  let filter;
  let selectedFields;
  const rows = [{ _id: 'mentee-id', name: 'Mentee', role: 'student', status: 'active' }];
  const query = {
    select(fields) { selectedFields = fields; return this; },
    sort() { return this; },
    skip() { return this; },
    limit() { return this; },
    then(resolve, reject) { return Promise.resolve(rows).then(resolve, reject); },
  };
  t.mock.method(User, 'find', (value) => { filter = value; return query; });
  t.mock.method(User, 'countDocuments', async () => rows.length);

  const res = {
    status() { return this; },
    json(body) { this.body = body; return this; },
  };
  await controller.listUsers({ query: { page: '1', limit: '20' } }, res, (error) => {
    if (error) throw error;
  });

  assert.deepEqual(filter, {});
  assert.match(selectedFields, /name email phone campus studentType role status/);
  assert.doesNotMatch(selectedFields, /about/);
  assert.deepEqual(res.body.data, rows);
  assert.equal(res.body.meta.total, rows.length);
});

test('conditional auth requests return 200 instead of 304', async () => {
  const express = require('express');
  const noCache = require('../src/middleware/noCache');
  const app = express();
  app.get('/auth/me', noCache, (_req, res) => res.json({ user: { id: 'test-user' } }));
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    const url = `http://127.0.0.1:${server.address().port}/auth/me`;
    const first = await fetch(url);
    const etag = first.headers.get('etag');
    assert.ok(etag);
    const second = await fetch(url, { headers: { 'If-None-Match': etag } });
    assert.equal(second.status, 200);
    assert.deepEqual(await second.json(), { user: { id: 'test-user' } });
    assert.match(second.headers.get('cache-control'), /no-store/);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('goal review validator accepts the frontend comment field', () => {
  const schema = require('../src/validators/goal.validator').mentorReview.body;
  assert.deepEqual(schema.parse({ action: 'request_changes', comment: 'Add a measurable outcome' }), {
    action: 'request_changes',
    comment: 'Add a measurable outcome',
  });
});

test('request-changes review rejects missing comments', async (t) => {
  const goal = {
    _id: 'goal-id',
    student: 'student-id',
    status: 'pending_mentor_approval',
    completionVerification: 'none',
    statusHistory: [],
    save: async () => assert.fail('Goal should not be saved without review comments'),
  };
  t.mock.method(mongoose, 'startSession', async () => sessionStub());
  t.mock.method(Goal, 'findById', () => ({ session: async () => goal }));
  t.mock.method(access, 'canAccessStudent', async () => true);

  const service = require('../src/services/goal.service');
  await assert.rejects(
    service.mentorReview({ _id: 'mentor-id' }, 'goal-id', { action: 'request_changes' }),
    (error) => error.statusCode === 400 && /comments is required/.test(error.message),
  );
});

test('draft deletion retains goals that already have review history', async (t) => {
  const goal = {
    _id: 'goal-id',
    student: 'student-id',
    status: 'draft',
    deleteOne: async () => assert.fail('Reviewed goal should not be deleted'),
  };
  t.mock.method(mongoose, 'startSession', async () => sessionStub());
  t.mock.method(Goal, 'findById', () => ({ session: async () => goal }));
  t.mock.method(GoalReview, 'exists', () => ({ session: async () => true }));

  const service = require('../src/services/goal.service');
  await assert.rejects(
    service.removeDraft({ _id: 'student-id', role: 'student' }, 'goal-id'),
    (error) => error.statusCode === 409 && /review history/.test(error.message),
  );
});

test('goal submission rejects a target date before today', async (t) => {
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { submit } = setupStudentGoalSubmission(t, new Date(today().getTime() - DAY));

  await assert.rejects(
    submit(),
    (error) => error.statusCode === 400 && /cannot be in the past/.test(error.message),
  );
});

test('goal submission accepts today as the target date', async (t) => {
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { goal, submit } = setupStudentGoalSubmission(t, today());

  await submit();
  assert.equal(goal.status, 'pending_mentor_approval');
});

test('goal submission accepts a future target date', async (t) => {
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { goal, submit } = setupStudentGoalSubmission(t, new Date(today().getTime() + DAY));

  await submit();
  assert.equal(goal.status, 'pending_mentor_approval');
});

test('mentor goal submission routes directly to the assigned Super Mentor', async (t) => {
  const goal = {
    _id: 'goal-id',
    student: 'mentor-id',
    ownerRole: 'mentor',
    title: 'Improve mentoring practice',
    targetDate: new Date(Date.now() + 86400000),
    status: 'draft',
    statusHistory: [],
    save: async () => {},
  };
  let notification;
  t.mock.method(mongoose, 'startSession', async () => sessionStub());
  t.mock.method(Goal, 'findById', () => ({ session: async () => goal }));
  t.mock.method(access, 'superMentorOfMentor', async () => 'super-mentor-id');
  t.mock.method(require('../src/services/notification.service'), 'notify', async (...args) => { notification = args; });
  t.mock.method(require('../src/services/audit.service'), 'audit', async () => {});

  const service = require('../src/services/goal.service');
  await service.submit({ _id: 'mentor-id', role: 'mentor', name: 'Mentor' }, 'goal-id');
  assert.equal(goal.status, 'pending_super_mentor_approval');
  assert.deepEqual(notification[0], ['super-mentor-id']);
});

test('mentor personal-goal listing is restricted to that mentor owner role', async (t) => {
  let filter;
  const query = {
    sort() { return this; },
    skip() { return this; },
    limit() { return this; },
    populate: async () => [],
  };
  t.mock.method(Goal, 'find', (value) => { filter = value; return query; });
  t.mock.method(Goal, 'countDocuments', async () => 0);

  const service = require('../src/services/goal.service');
  await service.list({ _id: 'mentor-id', role: 'mentor' }, { ownerRole: 'mentor' });
  assert.deepEqual(filter, { $and: [{ student: 'mentor-id', ownerRole: 'mentor' }] });
});

for (const { role, id, reviewerId, nextStatus } of rejectedGoalOwners) {
  test(`${role} owner can edit a rejected goal without losing status history`, async (t) => {
    const statusHistory = [{ from: 'pending_review', to: 'rejected', note: 'Please revise the scope' }];
    const goal = {
      _id: 'goal-id',
      student: id,
      ownerRole: role,
      status: 'rejected',
      title: 'Original title',
      statusHistory,
      save: async () => {},
    };
    t.mock.method(Goal, 'findById', () => ({ session: async () => goal }));

    const service = require('../src/services/goal.service');
    const updated = await service.update({ _id: id, role }, 'goal-id', { title: 'Revised title' });
    assert.equal(updated, goal);
    assert.equal(goal.title, 'Revised title');
    assert.equal(goal.status, 'rejected');
    assert.deepEqual(goal.statusHistory, statusHistory);
  });

  test(`${role} owner can resubmit a rejected goal to their workflow reviewer`, async (t) => {
    const goal = {
      _id: 'goal-id',
      student: id,
      ownerRole: role,
      title: 'Revised goal',
      targetDate: new Date(Date.now() + 86400000),
      status: 'rejected',
      statusHistory: [{ from: 'pending_review', to: 'rejected', note: 'Please revise the scope' }],
      save: async () => {},
    };
    let notification;
    t.mock.method(mongoose, 'startSession', async () => sessionStub());
    t.mock.method(Goal, 'findById', () => ({ session: async () => goal }));
    if (role === 'student') {
      t.mock.method(access, 'mentorOfStudent', async () => 'mentor-id');
    } else if (role === 'mentor') {
      t.mock.method(access, 'superMentorOfMentor', async () => 'super-mentor-id');
    } else {
      t.mock.method(User, 'find', () => ({
        select() { return this; },
        session() { return this; },
        lean: async () => [{ _id: 'admin-one' }, { _id: 'admin-two' }],
      }));
    }
    t.mock.method(require('../src/services/notification.service'), 'notify', async (...args) => { notification = args; });
    t.mock.method(require('../src/services/audit.service'), 'audit', async () => {});

    const service = require('../src/services/goal.service');
    await service.submit({ _id: id, role, name: role }, 'goal-id');
    assert.equal(goal.status, nextStatus);
    assert.equal(goal.statusHistory[0].to, 'rejected');
    assert.equal(goal.statusHistory[1].from, 'rejected');
    assert.equal(goal.statusHistory[1].to, nextStatus);
    assert.deepEqual(notification[0], Array.isArray(reviewerId) ? reviewerId : [reviewerId]);
  });

  test(`another ${role} cannot edit a rejected goal`, async (t) => {
    const goal = {
      _id: 'goal-id',
      student: id,
      ownerRole: role,
      status: 'rejected',
      save: async () => assert.fail('A non-owner must not edit the goal'),
    };
    t.mock.method(Goal, 'findById', () => ({ session: async () => goal }));

    const service = require('../src/services/goal.service');
    await assert.rejects(
      service.update({ _id: `different-${id}`, role }, 'goal-id', { title: 'Unauthorized edit' }),
      (error) => error.statusCode === 404,
    );
  });

  test(`another ${role} cannot resubmit a rejected goal`, async (t) => {
    const goal = {
      _id: 'goal-id',
      student: id,
      ownerRole: role,
      status: 'rejected',
      save: async () => assert.fail('A non-owner must not resubmit the goal'),
    };
    t.mock.method(mongoose, 'startSession', async () => sessionStub());
    t.mock.method(Goal, 'findById', () => ({ session: async () => goal }));

    const service = require('../src/services/goal.service');
    await assert.rejects(
      service.submit({ _id: `different-${id}`, role, name: role }, 'goal-id'),
      (error) => error.statusCode === 404,
    );
  });
}

for (const status of [
  'pending_mentor_approval',
  'mentor_approved',
  'pending_super_mentor_approval',
  'pending_admin_approval',
  'approved',
  'in_progress',
  'completed',
]) {
  test(`goal owner cannot edit a goal in ${status}`, async (t) => {
    const goal = {
      _id: 'goal-id',
      student: 'student-id',
      ownerRole: 'student',
      status,
      save: async () => assert.fail('A non-editable goal must not be saved'),
    };
    t.mock.method(Goal, 'findById', () => ({ session: async () => goal }));

    const service = require('../src/services/goal.service');
    await assert.rejects(
      service.update({ _id: 'student-id', role: 'student' }, 'goal-id', { title: 'Unauthorized edit' }),
      (error) => error.statusCode === 409,
    );
  });
}

test('assigned Super Mentor can approve a mentor-owned goal', async (t) => {
  const goal = {
    _id: 'goal-id',
    student: 'mentor-id',
    ownerRole: 'mentor',
    title: 'Improve mentoring practice',
    status: 'pending_super_mentor_approval',
    completionVerification: 'none',
    statusHistory: [],
    save: async () => {},
  };
  let createdReview;
  t.mock.method(mongoose, 'startSession', async () => sessionStub());
  t.mock.method(Goal, 'findById', () => ({ session: async () => goal }));
  t.mock.method(access, 'superMentorOfMentor', async () => 'super-mentor-id');
  t.mock.method(GoalReview, 'create', async (reviews) => { createdReview = reviews[0]; });
  t.mock.method(require('../src/services/notification.service'), 'notify', async () => {});
  t.mock.method(require('../src/services/audit.service'), 'audit', async () => {});

  const service = require('../src/services/goal.service');
  await service.superMentorReview(
    { _id: 'super-mentor-id', role: 'superMentor' },
    'goal-id',
    { action: 'approve' },
  );
  assert.equal(goal.status, 'approved');
  assert.equal(createdReview.reviewerRole, 'superMentor');
});

test('assigned Super Mentor verifies mentor-owned goal completion', async (t) => {
  const goal = {
    _id: 'goal-id',
    student: 'mentor-id',
    ownerRole: 'mentor',
    title: 'Improve mentoring practice',
    status: 'in_progress',
    completionVerification: 'pending',
    statusHistory: [],
    save: async () => {},
  };
  t.mock.method(mongoose, 'startSession', async () => sessionStub());
  t.mock.method(Goal, 'findById', () => ({ session: async () => goal }));
  t.mock.method(access, 'superMentorOfMentor', async () => 'super-mentor-id');
  t.mock.method(GoalReview, 'create', async () => {});
  t.mock.method(require('../src/services/notification.service'), 'notify', async () => {});
  t.mock.method(require('../src/services/audit.service'), 'audit', async () => {});

  const service = require('../src/services/goal.service');
  await service.superMentorReview(
    { _id: 'super-mentor-id', role: 'superMentor' },
    'goal-id',
    { action: 'verify_completion' },
  );
  assert.equal(goal.status, 'completed');
  assert.equal(goal.completionVerification, 'verified');
});

test('Super Mentor goal submission routes to active admins', async (t) => {
  const goal = {
    _id: 'goal-id',
    student: 'super-mentor-id',
    ownerRole: 'superMentor',
    title: 'Improve leadership practice',
    targetDate: new Date(Date.now() + 86400000),
    status: 'draft',
    statusHistory: [],
    save: async () => {},
  };
  let notification;
  t.mock.method(mongoose, 'startSession', async () => sessionStub());
  t.mock.method(Goal, 'findById', () => ({ session: async () => goal }));
  t.mock.method(User, 'find', () => ({
    select() { return this; },
    session() { return this; },
    lean: async () => [{ _id: 'admin-one' }, { _id: 'admin-two' }],
  }));
  t.mock.method(require('../src/services/notification.service'), 'notify', async (...args) => { notification = args; });
  t.mock.method(require('../src/services/audit.service'), 'audit', async () => {});

  const service = require('../src/services/goal.service');
  await service.submit({ _id: 'super-mentor-id', role: 'superMentor', name: 'Super Mentor' }, 'goal-id');
  assert.equal(goal.status, 'pending_admin_approval');
  assert.deepEqual(notification[0], ['admin-one', 'admin-two']);
});

test('Admin can approve a Super Mentor-owned goal', async (t) => {
  const goal = {
    _id: 'goal-id',
    student: 'super-mentor-id',
    ownerRole: 'superMentor',
    title: 'Improve leadership practice',
    status: 'pending_admin_approval',
    completionVerification: 'none',
    statusHistory: [],
    save: async () => {},
  };
  let createdReview;
  t.mock.method(mongoose, 'startSession', async () => sessionStub());
  t.mock.method(Goal, 'findById', () => ({ session: async () => goal }));
  t.mock.method(GoalReview, 'create', async (reviews) => { createdReview = reviews[0]; });
  t.mock.method(require('../src/services/notification.service'), 'notify', async () => {});
  t.mock.method(require('../src/services/audit.service'), 'audit', async () => {});

  const service = require('../src/services/goal.service');
  await service.adminReview({ _id: 'admin-id', role: 'admin' }, 'goal-id', { action: 'approve' });
  assert.equal(goal.status, 'approved');
  assert.equal(createdReview.reviewerRole, 'admin');
});

test('Admin can verify a Super Mentor-owned goal completion', async (t) => {
  const goal = {
    _id: 'goal-id',
    student: 'super-mentor-id',
    ownerRole: 'superMentor',
    title: 'Improve leadership practice',
    status: 'in_progress',
    completionVerification: 'pending',
    statusHistory: [],
    save: async () => {},
  };
  t.mock.method(mongoose, 'startSession', async () => sessionStub());
  t.mock.method(Goal, 'findById', () => ({ session: async () => goal }));
  t.mock.method(GoalReview, 'create', async () => {});
  t.mock.method(require('../src/services/notification.service'), 'notify', async () => {});
  t.mock.method(require('../src/services/audit.service'), 'audit', async () => {});

  const service = require('../src/services/goal.service');
  await service.adminReview({ _id: 'admin-id', role: 'admin' }, 'goal-id', { action: 'verify_completion' });
  assert.equal(goal.status, 'completed');
  assert.equal(goal.completionVerification, 'verified');
});

test('non-admin cannot review Super Mentor-owned goals', async () => {
  const service = require('../src/services/goal.service');
  await assert.rejects(
    service.adminReview({ _id: 'mentor-id', role: 'mentor' }, 'goal-id', { action: 'approve' }),
    (error) => error.statusCode === 403,
  );
});

test('Admin goal-review route validates its request body', () => {
  const router = require('../src/routes/admin.routes');
  const routeLayer = router.stack.find((layer) => layer.route && layer.route.path === '/goals/:id/review');
  assert.ok(routeLayer, 'Admin goal-review route should be registered');
  const validateReview = routeLayer.route.stack[0].handle;
  const req = {
    params: { id: '507f1f77bcf86cd799439011' },
    query: {},
    body: { action: 'approve' },
  };
  let error;
  validateReview(req, {}, (nextError) => { error = nextError; });
  assert.equal(error, undefined);
  assert.deepEqual(req.body, { action: 'approve' });
});

test('ending a Super Mentor assignment is blocked while assigned students remain', async (t) => {
  const assignment = {
    _id: 'assignment-id',
    type: 'mentor_supermentor',
    mentor: 'mentor-id',
    status: 'active',
    save: async () => assert.fail('Assignment should not end while active students remain'),
  };
  t.mock.method(mongoose, 'startSession', async () => sessionStub());
  t.mock.method(Assignment, 'findById', () => ({ session: async () => assignment }));
  t.mock.method(access, 'studentsOfMentor', async () => ['student-id']);

  const service = require('../src/services/assignment.service');
  await assert.rejects(
    service.update({ _id: 'admin-id' }, 'assignment-id', { status: 'ended' }),
    (error) => error.statusCode === 409 && /active student assignments/.test(error.message),
  );
});
