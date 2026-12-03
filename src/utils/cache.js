const { createHash } = require('node:crypto');
const redis = require('../config/redis');

const DEFAULT_TTL_MS = 45_000;
const MAX_ENTRIES = 500;
const REDIS_KEY_PREFIX = 'goaltrack:cache:v1:';
const entries = new Map();
const pendingLoads = new Map();
let generation = 0;
const counters = {
  hits: 0, misses: 0, coalesced: 0, loads: 0, errors: 0,
  redisHits: 0, redisMisses: 0, redisErrors: 0,
};

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value).sort().map((key) => [key, stableValue(value[key])]),
  );
}

function makeKey(namespace, user, params) {
  if (!user?._id || !user.role) return null;
  return JSON.stringify([namespace, user.role, String(user._id), stableValue(params)]);
}

function makeRedisKey(key) {
  return `${REDIS_KEY_PREFIX}${createHash('sha256').update(key).digest('hex')}`;
}

function remember(key, serialized, ttlMs) {
  if (entries.has(key)) entries.delete(key);
  while (entries.size >= MAX_ENTRIES) {
    entries.delete(entries.keys().next().value);
  }
  entries.set(key, { value: serialized, expiresAt: Date.now() + ttlMs });
}

function getLocal(key) {
  try {
    const entry = entries.get(key);
    if (entry && entry.expiresAt > Date.now()) {
      entries.delete(key);
      entries.set(key, entry);
      counters.hits += 1;
      return { found: true, value: JSON.parse(entry.value) };
    }
    if (entry) entries.delete(key);
  } catch {
    counters.errors += 1;
    entries.delete(key);
  }
  return { found: false };
}

function readyRedisClient() {
  const client = redis.getClient();
  return client?.isReady ? client : null;
}

async function clearRedisEntries() {
  const client = readyRedisClient();
  if (!client) return;
  try {
    let keys = [];
    for await (const batch of client.scanIterator({ MATCH: `${REDIS_KEY_PREFIX}*`, COUNT: 200 })) {
      keys.push(...(Array.isArray(batch) ? batch : [batch]));
      if (keys.length >= 200) {
        await client.del(keys);
        keys = [];
      }
    }
    if (keys.length) await client.del(keys);
  } catch (error) {
    counters.errors += 1;
    counters.redisErrors += 1;
    redis.reportError(error);
  }
}

exports.getOrLoad = async (namespace, user, params, load, ttlMs = DEFAULT_TTL_MS) => {
  let key;
  try {
    key = makeKey(namespace, user, params);
  } catch {
    counters.errors += 1;
    return load();
  }
  if (!key || ttlMs <= 0) return load();

  const client = readyRedisClient();
  if (!client) {
    const local = getLocal(key);
    if (local.found) return local.value;
  }

  const pending = pendingLoads.get(key);
  if (pending) {
    counters.coalesced += 1;
    return pending;
  }

  const redisKey = makeRedisKey(key);
  const startedAtGeneration = generation;
  let loading;
  loading = (async () => {
    if (client) {
      try {
        const serialized = await client.get(redisKey);
        if (serialized !== null) {
          const value = JSON.parse(serialized);
          counters.hits += 1;
          counters.redisHits += 1;
          return value;
        }
        counters.redisMisses += 1;
      } catch (error) {
        counters.errors += 1;
        counters.redisErrors += 1;
        redis.reportError(error);
        const local = getLocal(key);
        if (local.found) return local.value;
      }
    }

    counters.misses += 1;
    counters.loads += 1;
    const value = await load();
    if (generation === startedAtGeneration) {
      try {
        const serialized = JSON.stringify(value);
        if (serialized !== undefined) {
          const redisClient = readyRedisClient();
          if (redisClient) {
            try {
              await redisClient.set(redisKey, serialized, { PX: Math.max(1, Math.ceil(ttlMs)) });
            } catch (error) {
              counters.errors += 1;
              counters.redisErrors += 1;
              redis.reportError(error);
              remember(key, serialized, ttlMs);
            }
          } else {
            remember(key, serialized, ttlMs);
          }
        }
      } catch {
        counters.errors += 1;
      }
    }
    return value;
  })();
  pendingLoads.set(key, loading);
  try {
    return await loading;
  } finally {
    if (pendingLoads.get(key) === loading) pendingLoads.delete(key);
  }
};

exports.clear = () => {
  generation += 1;
  entries.clear();
  pendingLoads.clear();
  return clearRedisEntries();
};

exports.stats = () => ({ ...counters, entries: entries.size, pending: pendingLoads.size });
