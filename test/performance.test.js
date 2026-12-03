const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Assignment = require('../src/models/Assignment');
const Attendance = require('../src/models/Attendance');
const Goal = require('../src/models/Goal');
const Leave = require('../src/models/LeaveApplication');
const Reflection = require('../src/models/Reflection');
const User = require('../src/models/User');
const access = require('../src/services/access.service');
const cache = require('../src/utils/cache');

const sessionStub = () => ({
  withTransaction: async (callback) => callback(),
  endSession() {},
});

test('dashboard/report cache isolates user and role and serves hits', async (t) => {
  cache.clear();
  t.after(() => cache.clear());
  let loads = 0;
  const load = async () => ({ value: ++loads });
  assert.deepEqual(await cache.getOrLoad('dashboard:mentor', { _id: 'same-id', role: 'mentor' }, null, load), { value: 1 });
  assert.deepEqual(await cache.getOrLoad('dashboard:mentor', { _id: 'same-id', role: 'mentor' }, null, load), { value: 1 });
  assert.deepEqual(await cache.getOrLoad('dashboard:mentor', { _id: 'same-id', role: 'admin' }, null, load), { value: 2 });
  assert.deepEqual(await cache.getOrLoad('dashboard:mentor', { _id: 'other-id', role: 'mentor' }, null, load), { value: 3 });
  assert.equal(loads, 3);
});

test('cache coalesces concurrent misses and expires entries', async (t) => {
  cache.clear();
  t.after(() => cache.clear());
  let loads = 0;
  let finishLoad;
  const load = () => {
    loads += 1;
    return new Promise((resolve) => { finishLoad = resolve; });
  };
  const user = { _id: 'coalesced-id', role: 'mentor' };
  const first = cache.getOrLoad('report:test', user, {}, load);
  const second = cache.getOrLoad('report:test', user, {}, load);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(loads, 1);
  finishLoad({ result: 'shared' });
  assert.deepEqual(await first, { result: 'shared' });
  assert.deepEqual(await second, { result: 'shared' });

  await cache.getOrLoad('report:short', user, {}, async () => ({ value: 1 }), 5);
  await new Promise((resolve) => setTimeout(resolve, 15));
  const refreshed = await cache.getOrLoad('report:short', user, {}, async () => ({ value: 2 }), 5);
  assert.deepEqual(refreshed, { value: 2 });
});

test('cache serialization failure does not fail the loader result', async (t) => {
  cache.clear();
  t.after(() => cache.clear());
  const circular = {};
  circular.self = circular;
  let loads = 0;
  const load = async () => { loads += 1; return circular; };
  assert.equal(await cache.getOrLoad('report:circular', { _id: 'id', role: 'admin' }, {}, load), circular);
  assert.equal(await cache.getOrLoad('report:circular', { _id: 'id', role: 'admin' }, {}, load), circular);
  assert.equal(loads, 2);
});

test('successful writes invalidate cached values but failed writes do not', async (t) => {
  const invalidate = require('../src/middleware/invalidateCache');
  cache.clear();
  t.after(() => cache.clear());
  const user = { _id: 'invalidate-id', role: 'admin' };
  let loads = 0;
  const load = async () => ({ value: ++loads });
  await cache.getOrLoad('dashboard:admin', user, null, load);

  const response = (statusCode) => {
    const listeners = {};
    return {
      statusCode,
      once(event, callback) {
        listeners[event] = callback;
      },
      finish() { listeners.finish(); },
    };
  };
  const failedResponse = response(403);
  invalidate({ method: 'POST' }, failedResponse, () => {});
  failedResponse.finish();
  assert.deepEqual(await cache.getOrLoad('dashboard:admin', user, null, load), { value: 1 });

  const successfulResponse = response(201);
  invalidate({ method: 'POST' }, successfulResponse, () => {});
  successfulResponse.finish();
  assert.deepEqual(await cache.getOrLoad('dashboard:admin', user, null, load), { value: 2 });
});

test('bulk authorization resolves only requested student assignments', async (t) => {
  const filters = [];
  t.mock.method(Assignment, 'distinct', (field, filter) => ({
    session: async () => {
      filters.push({ field, filter });
      return field === 'mentor' ? ['mentor-a'] : ['student-a'];
    },
  }));
  const allowed = await access.accessibleStudentIds(
    { _id: 'super-mentor-a', role: 'superMentor' },
    ['student-a', 'student-b', 'student-a'],
  );
  assert.deepEqual([...allowed], ['student-a']);
  assert.equal(filters.length, 2);
  assert.deepEqual(filters[1].filter.student, { $in: ['student-a', 'student-b'] });
});

test('bulk attendance marking validates active non-admin users in one lookup', async (t) => {
  t.mock.method(mongoose, 'startSession', async () => sessionStub());
  const userId = '507f1f77bcf86cd799439011';
  let userFilter;
  t.mock.method(User, 'find', (filter) => {
    userFilter = filter;
    return {
      select() { return this; },
      session() { return this; },
      lean: async () => [{ _id: userId }],
    };
  });
  let attendanceReads = 0;
  t.mock.method(Attendance, 'find', () => ({
    session: async () => { attendanceReads += 1; return []; },
  }));
  let creates = 0;
  let saves = 0;
  t.mock.method(Attendance, 'create', async ([entry]) => {
    creates += 1;
    return [{
      ...entry,
      _id: 'attendance-id',
      save: async () => { saves += 1; },
    }];
  });
  const auditService = require('../src/services/audit.service');
  t.mock.method(auditService, 'audit', async () => {});
  const controller = require('../src/controllers/attendance.controller');
  let responseBody;
  const res = {
    status() { return this; },
    json(body) { responseBody = body; return body; },
  };
  await controller.mark({
    user: { _id: 'admin-id', role: 'admin' },
    body: {
      entries: [
        { studentId: userId, date: '2024-01-01', status: 'present' },
        { studentId: userId, date: '2024-01-01', status: 'absent' },
      ],
    },
  }, res, (error) => { if (error) throw error; });
  assert.deepEqual(userFilter, {
    _id: { $in: [userId] },
    role: { $in: ['student', 'mentor', 'superMentor'] },
    status: 'active',
  });
  assert.equal(attendanceReads, 1);
  assert.equal(creates, 1);
  assert.equal(saves, 1);
  assert.equal(responseBody.data.length, 2);
});

test('attendance cannot be marked for inactive or admin accounts', async (t) => {
  t.mock.method(mongoose, 'startSession', async () => sessionStub());
  t.mock.method(User, 'find', () => ({
    select() { return this; },
    session() { return this; },
    lean: async () => [],
  }));
  const controller = require('../src/controllers/attendance.controller');
  let error;
  await controller.mark({
    user: { _id: 'admin-id', role: 'admin' },
    body: {
      entries: [{ studentId: '507f1f77bcf86cd799439011', date: '2024-01-01', status: 'present' }],
    },
  }, {}, (nextError) => { error = nextError; });

  assert.equal(error.statusCode, 400);
  assert.match(error.message, /active non-admin users/);
});

test('mentors and super mentors can view their own attendance history', async (t) => {
  const access = require('../src/services/access.service');
  const selfId = '507f1f77bcf86cd799439011';
  const filters = [];
  t.mock.method(access, 'scopeFilter', async () => ({ student: { $in: ['assigned-mentee'] } }));
  t.mock.method(Attendance, 'find', (filter) => {
    filters.push(filter);
    return {
      sort() { return this; },
      skip() { return this; },
      limit() { return this; },
      populate() { return this; },
      lean: async () => [{ student: selfId, status: 'present' }],
    };
  });
  t.mock.method(Attendance, 'countDocuments', async () => 1);
  const controller = require('../src/controllers/attendance.controller');

  for (const role of ['mentor', 'superMentor']) {
    let responseBody;
    const res = {
      status() { return this; },
      json(body) { responseBody = body; return body; },
    };
    await controller.list({
      user: { _id: selfId, role },
      query: { studentId: selfId },
    }, res, (error) => { if (error) throw error; });
    assert.deepEqual(filters.at(-1), { student: selfId });
    assert.equal(responseBody.data[0].student, selfId);
  }
});

test('leave attendance synchronization uses one ranged read and batched writes', async (t) => {
  cache.clear();
  t.mock.method(mongoose, 'startSession', async () => sessionStub());
  t.mock.method(Leave, 'exists', () => ({ session: async () => null }));
  const leave = {
    _id: 'leave-id',
    student: 'student-id',
    startDate: new Date('2024-01-01T00:00:00.000Z'),
    endDate: new Date('2024-01-03T00:00:00.000Z'),
    leaveType: 'sick',
  };
  t.mock.method(Leave, 'create', async () => [leave]);
  t.mock.method(access, 'mentorOfStudent', async () => 'mentor-id');
  t.mock.method(Attendance, 'find', (filter) => ({
    session() {
      return { lean: async () => {
        assert.deepEqual(filter.date, { $gte: leave.startDate, $lte: leave.endDate });
        return [
          { _id: 'present-id', date: leave.startDate, status: 'present' },
          { _id: 'absent-id', date: new Date('2024-01-02T00:00:00.000Z'), status: 'absent' },
        ];
      } };
    },
  }));
  let updates;
  let inserts;
  t.mock.method(Attendance, 'bulkWrite', async (operations) => { updates = operations; });
  t.mock.method(Attendance, 'insertMany', async (documents) => { inserts = documents; });
  const notifications = require('../src/services/notification.service');
  t.mock.method(notifications, 'notify', async () => {});
  const service = require('../src/services/leave.service');

  await service.apply(
    { _id: 'student-id', name: 'Student' },
    { startDate: '2024-01-01', endDate: '2024-01-03', leaveType: 'sick' },
    undefined,
  );
  assert.equal(updates.length, 1);
  assert.equal(updates[0].updateOne.filter._id, 'absent-id');
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].date.toISOString(), '2024-01-03T00:00:00.000Z');
});

test('report overview resolves user scope once for all component reports', async (t) => {
  cache.clear();
  t.after(() => cache.clear());
  let scopeReads = 0;
  t.mock.method(access, 'scopedStudentIds', async () => { scopeReads += 1; return ['507f1f77bcf86cd799439011']; });
  for (const Model of [Goal, Reflection, Leave, Attendance]) {
    t.mock.method(Model, 'aggregate', async () => []);
  }
  const reports = require('../src/services/report.service');
  const result = await reports.build(
    { _id: 'mentor-id', role: 'mentor' },
    'overview',
    { period: 'weekly' },
  );
  const cachedResult = await reports.build(
    { _id: 'mentor-id', role: 'mentor' },
    'overview',
    { period: 'weekly' },
  );
  assert.equal(result.type, 'overview');
  assert.equal(JSON.stringify(cachedResult), JSON.stringify(result));
  assert.equal(scopeReads, 1);
});

test('admin dashboard service caches the aggregated result', async (t) => {
  cache.clear();
  t.after(() => cache.clear());
  let aggregateCalls = 0;
  for (const Model of [User, Goal, Leave, Assignment]) {
    t.mock.method(Model, 'aggregate', async () => { aggregateCalls += 1; return []; });
  }
  t.mock.method(User, 'countDocuments', async () => 0);
  t.mock.method(Assignment, 'distinct', async () => []);
  const dashboards = require('../src/services/dashboard.service');
  const user = { _id: 'admin-cache-id', role: 'admin' };
  const first = await dashboards.admin(user);
  const callsAfterMiss = aggregateCalls;
  const second = await dashboards.admin(user);
  assert.deepEqual(second, first);
  assert.equal(aggregateCalls, callsAfterMiss);
});

test('admin dashboard counts all users and student types from MongoDB aggregates', async (t) => {
  cache.clear();
  t.after(() => cache.clear());
  let studentTypeMatch;
  t.mock.method(User, 'aggregate', async (pipeline) => {
    const group = pipeline[1].$group._id;
    if (group === '$role') return [
      { _id: 'student', count: 4 },
      { _id: 'mentor', count: 2 },
      { _id: 'superMentor', count: 1 },
      { _id: 'admin', count: 1 },
    ];
    if (group === '$status') return [{ _id: 'active', count: 8 }];
    if (group === '$studentType') {
      studentTypeMatch = pipeline[0].$match;
      return [
        { _id: 'SOP Student', count: 4 },
        { _id: 'SOB Student', count: 3 },
      ];
    }
    return [];
  });
  for (const Model of [Goal, Leave, Assignment]) {
    t.mock.method(Model, 'aggregate', async () => []);
  }
  t.mock.method(User, 'countDocuments', async (filter) => {
    if (!Object.keys(filter).length) return 8;
    if (filter.role === 'student') return 4;
    if (filter.role === 'mentor') return 2;
    return 0;
  });
  t.mock.method(Assignment, 'distinct', async () => []);

  const dashboards = require('../src/services/dashboard.service');
  const result = await dashboards.admin({ _id: 'admin-user-count-test', role: 'admin' });

  assert.equal(result.totalUsers, 8);
  assert.equal(result.usersByRole.student, 4);
  assert.equal(result.usersByRole.mentor, 2);
  assert.equal(result.usersByRole.superMentor, 1);
  assert.equal(result.usersByStudentType['SOP Student'], 4);
  assert.equal(result.usersByStudentType['SOB Student'], 3);
  assert.deepEqual(studentTypeMatch, { studentType: { $in: ['SOP Student', 'SOB Student'] } });
});
