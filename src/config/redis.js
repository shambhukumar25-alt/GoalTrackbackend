const { createClient } = require('redis');
const env = require('./env');

let client = null;
let connectionPromise = null;
let connectionErrorReported = false;

function reportError(error) {
  if (connectionErrorReported) return;
  connectionErrorReported = true;
  console.error('Redis unavailable; using the in-process cache:', error?.message || String(error));
}

if (env.REDIS_URL) {
  try {
    client = createClient({
      url: env.REDIS_URL,
      socket: {
        connectTimeout: 5000,
        reconnectStrategy: (retries) => Math.min(retries * 250, 5000),
      },
    });
    client.on('error', reportError);
    client.on('ready', () => {
      if (connectionErrorReported) console.info('Redis connection restored');
      else console.info('Redis connected');
      connectionErrorReported = false;
    });
  } catch (error) {
    reportError(error);
  }
}

exports.getClient = () => client;

exports.connect = () => {
  if (!client) return Promise.resolve(false);
  if (client.isReady) return Promise.resolve(true);
  if (!connectionPromise) {
    connectionPromise = Promise.resolve()
      .then(() => client.connect())
      .then(() => true)
      .catch((error) => {
        reportError(error);
        return false;
      })
      .finally(() => { connectionPromise = null; });
  }
  return connectionPromise;
};

exports.disconnect = async () => {
  if (!client?.isOpen) return;
  try {
    if (client.isReady) await client.quit();
    else client.destroy();
  } catch (error) {
    reportError(error);
  }
};

exports.reportError = reportError;
