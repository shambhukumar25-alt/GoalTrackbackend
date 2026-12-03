const test = require('node:test');
const assert = require('node:assert/strict');
const redis = require('../src/config/redis');
const cache = require('../src/utils/cache');

function makeRedis() {
  const entries = new Map();
  return {
    isReady: true,
    async get(key) {
      const entry = entries.get(key);
      if (!entry || entry.expiresAt <= Date.now()) {
        entries.delete(key);
        return null;
      }
      return entry.value;
    },
    async set(key, value, { PX }) {
      entries.set(key, { value, expiresAt: Date.now() + PX });
      return 'OK';
    },
    async del(keys) {
      return (Array.isArray(keys) ? keys : [keys]).filter((key) => entries.delete(key)).length;
    },
    async *scanIterator({ MATCH }) {
      const prefix = MATCH.slice(0, -1);
      for (const key of entries.keys()) {
        if (key.startsWith(prefix)) yield key;
      }
    },
  };
}

test('Redis cache serves misses, hits, and expires entries', async (t) => {
  const client = makeRedis();
  t.mock.method(redis, 'getClient', () => client);
  await cache.clear();
  t.after(() => cache.clear());

  let loads = 0;
  const load = async () => ({ value: ++loads });
  const user = { _id: 'redis-cache-test', role: 'mentor' };

  assert.deepEqual(await cache.getOrLoad('report:test', user, {}, load, 250), { value: 1 });
  assert.deepEqual(await cache.getOrLoad('report:test', user, {}, load, 250), { value: 1 });
  assert.equal(loads, 1);

  await new Promise((resolve) => setTimeout(resolve, 275));
  assert.deepEqual(await cache.getOrLoad('report:test', user, {}, load, 250), { value: 2 });
  assert.equal(loads, 2);
});

test('successful cache invalidation removes Redis entries', async (t) => {
  const client = makeRedis();
  t.mock.method(redis, 'getClient', () => client);
  await cache.clear();
  t.after(() => cache.clear());

  let loads = 0;
  const load = async () => ({ value: ++loads });
  const user = { _id: 'redis-invalidation-test', role: 'admin' };

  assert.deepEqual(await cache.getOrLoad('dashboard:admin', user, null, load), { value: 1 });
  await cache.clear();
  assert.deepEqual(await cache.getOrLoad('dashboard:admin', user, null, load), { value: 2 });
  assert.equal(loads, 2);
});

test('Redis cache keeps user and role entries isolated', async (t) => {
  const client = makeRedis();
  t.mock.method(redis, 'getClient', () => client);
  await cache.clear();
  t.after(() => cache.clear());

  let loads = 0;
  const load = async () => ({ value: ++loads });
  const mentor = { _id: 'same-person-id', role: 'mentor' };
  const admin = { _id: 'same-person-id', role: 'admin' };

  assert.deepEqual(await cache.getOrLoad('dashboard', mentor, null, load), { value: 1 });
  assert.deepEqual(await cache.getOrLoad('dashboard', admin, null, load), { value: 2 });
  assert.deepEqual(await cache.getOrLoad('dashboard', mentor, null, load), { value: 1 });
  assert.deepEqual(await cache.getOrLoad('dashboard', admin, null, load), { value: 2 });
  assert.equal(loads, 2);
});

test('cache falls back to in-process storage while Redis is unavailable', async (t) => {
  t.mock.method(redis, 'getClient', () => ({ isReady: false }));
  cache.clear();
  t.after(() => cache.clear());

  let loads = 0;
  const load = async () => ({ value: ++loads });
  const user = { _id: 'redis-fallback-test', role: 'student' };

  assert.deepEqual(await cache.getOrLoad('dashboard:student', user, null, load), { value: 1 });
  assert.deepEqual(await cache.getOrLoad('dashboard:student', user, null, load), { value: 1 });
  assert.equal(loads, 1);
});

test('Redis command errors do not prevent database-backed responses', async (t) => {
  const client = {
    isReady: true,
    async get() { throw new Error('Redis read failed'); },
    async set() { throw new Error('Redis write failed'); },
  };
  t.mock.method(redis, 'getClient', () => client);
  t.mock.method(redis, 'reportError', () => {});
  await cache.clear();
  t.after(() => cache.clear());

  let loads = 0;
  const load = async () => ({ value: ++loads });
  const user = { _id: 'redis-error-fallback-test', role: 'mentor' };

  assert.deepEqual(await cache.getOrLoad('report:test', user, null, load), { value: 1 });
  assert.deepEqual(await cache.getOrLoad('report:test', user, null, load), { value: 1 });
  assert.equal(loads, 1);
});
