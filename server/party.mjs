import {createHmac, timingSafeEqual} from 'node:crypto';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath, pathToFileURL} from 'node:url';

const pageOrigin = 'https://juraman2145-cloud.github.io';
const defaultDatabase = fileURLToPath(new URL('./party.sqlite', import.meta.url));
const enums = {
  mode: new Set(['ranked', 'normal', 'turbo']),
  role: new Set(['any', 'carry', 'mid', 'offlane', 'soft', 'hard']),
  region: new Set(['eu', 'cis', 'na', 'sa', 'sea', 'cn', 'other'])
};
const claimMaxAge = 12 * 60 * 60;
const futureTolerance = 30;
const listingDuration = 2 * 60 * 60;
const period = 60;
const maxTrackedUsers = 10000;
const maxBodyBytes = 4096;
const listingLimit = 50;
const usernamePattern = /^[a-z0-9_]{3,32}$/i;

class ApiError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

function validateOrigins(values) {
  const origins = new Set(values);
  if (!origins.size) throw new Error('PARTY_ALLOWED_ORIGINS requires at least one origin.');
  for (const origin of origins) {
    const url = new URL(origin);
    const localHttp = url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (url.origin !== origin || (url.protocol !== 'https:' && !localHttp)) {
      throw new Error('PARTY_ALLOWED_ORIGINS accepts exact HTTPS origins or local HTTP origins.');
    }
  }
  return origins;
}

function verifyInitData(header, key, currentTime) {
  const invalid = () => new ApiError(401, 'AUTH_REQUIRED');
  const initData = /^Telegram (.{1,8192})$/i.exec(header || '')?.[1];
  if (!initData) throw invalid();

  const params = new Map();
  for (const [name, value] of new URLSearchParams(initData)) {
    if (params.has(name) || !/^[a-z_]+$/.test(name) || /[\r\n]/.test(value)) throw invalid();
    params.set(name, value);
  }
  const received = params.get('hash');
  if (!/^[a-f0-9]{64}$/i.test(received || '')) throw invalid();
  params.delete('hash');
  const checkString = [...params.keys()].sort().map(name => name + '=' + params.get(name)).join('\n');
  const expected = createHmac('sha256', key).update(checkString).digest();
  if (!timingSafeEqual(expected, Buffer.from(received, 'hex'))) throw invalid();

  const authDate = params.get('auth_date');
  if (!/^\d{1,12}$/.test(authDate || '')) throw invalid();
  const age = currentTime - Number(authDate);
  if (age < -futureTolerance) throw invalid();
  if (age > claimMaxAge) throw new ApiError(401, 'AUTH_EXPIRED');
  let user;
  try {
    user = JSON.parse(params.get('user'));
  } catch {
    throw invalid();
  }
  if (!Number.isSafeInteger(user?.id) || user.id <= 0 || user.is_bot === true) throw invalid();
  return {
    id: user.id,
    username: typeof user.username === 'string' && usernamePattern.test(user.username) ? user.username : null
  };
}

function readFilters(url) {
  const filters = {mode: '', role: '', region: ''};
  const seen = new Set();
  for (const [key, value] of url.searchParams) {
    if (seen.has(key) || !Object.hasOwn(enums, key) || (value && !enums[key].has(value))) {
      throw new ApiError(400, 'INVALID_FILTER');
    }
    seen.add(key);
    filters[key] = value;
  }
  return filters;
}

async function readProfile(request) {
  if (request.headers['content-type']?.toLowerCase().split(';')[0].trim() !== 'application/json') {
    throw new ApiError(400, 'INVALID_PROFILE');
  }
  if (Number(request.headers['content-length']) > maxBodyBytes) throw new ApiError(413, 'BODY_TOO_LARGE');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({destroyOnReturn: false})) {
    bytes += chunk.length;
    if (bytes > maxBodyBytes) throw new ApiError(413, 'BODY_TOO_LARGE');
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(chunks)));
  } catch {
    throw new ApiError(400, 'INVALID_PROFILE');
  }
  if (!data || data.shareContact !== true || !enums.mode.has(data.mode) ||
      !enums.role.has(data.role) || !enums.region.has(data.region) || typeof data.note !== 'string') {
    throw new ApiError(400, 'INVALID_PROFILE');
  }
  const note = data.note.trim();
  if ([...note].length > 180 || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(note)) {
    throw new ApiError(400, 'INVALID_PROFILE');
  }
  return {mode: data.mode, role: data.role, region: data.region, note};
}

function publicEntry(row) {
  if (!row) return null;
  return {
    username: row.username,
    mode: row.mode,
    role: row.role,
    region: row.region,
    note: row.note,
    updatedAt: new Date(row.updated_at * 1000).toISOString(),
    expiresAt: new Date(row.expires_at * 1000).toISOString()
  };
}

export function createPartyServer({
  botToken,
  allowedOrigins = [pageOrigin],
  database = defaultDatabase,
  now = () => Math.floor(Date.now() / 1000)
} = {}) {
  if (typeof botToken !== 'string' || !botToken.trim()) throw new Error('BOT_TOKEN is required.');
  const allowed = validateOrigins(allowedOrigins);
  const tokenKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const db = new DatabaseSync(database);
  db.exec(`
    PRAGMA busy_timeout = 3000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS listings (
      telegram_id INTEGER PRIMARY KEY,
      username TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('ranked', 'normal', 'turbo')),
      role TEXT NOT NULL CHECK (role IN ('any', 'carry', 'mid', 'offlane', 'soft', 'hard')),
      region TEXT NOT NULL CHECK (region IN ('eu', 'cis', 'na', 'sa', 'sea', 'cn', 'other')),
      note TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS listing_expiry ON listings (expires_at);
  `);

  const list = db.prepare(`
    SELECT username, mode, role, region, note, updated_at, expires_at
    FROM listings
    WHERE telegram_id != :id AND expires_at > :now
      AND (:mode = '' OR mode = :mode)
      AND (:role = '' OR role IN (:role, 'any'))
      AND (:region = '' OR region = :region)
    ORDER BY updated_at DESC, telegram_id DESC
    LIMIT :limit
  `);
  const own = db.prepare('SELECT * FROM listings WHERE telegram_id = ? AND expires_at > ?');
  const remove = db.prepare('DELETE FROM listings WHERE telegram_id = ?');
  const purge = db.prepare('DELETE FROM listings WHERE expires_at <= ?');
  const save = db.prepare(`
    INSERT INTO listings (telegram_id, username, mode, role, region, note, updated_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (telegram_id) DO UPDATE SET
      username = excluded.username,
      mode = excluded.mode,
      role = excluded.role,
      region = excluded.region,
      note = excluded.note,
      updated_at = excluded.updated_at,
      expires_at = excluded.expires_at
  `);

  const attempts = new Map();
  let currentPeriod;
  function enforceRate(userId, write, time) {
    const window = Math.floor(time / period);
    if (currentPeriod !== window) {
      attempts.clear();
      currentPeriod = window;
    }
    const count = attempts.get(userId) || {read: 0, write: 0};
    const method = write ? 'write' : 'read';
    if ((!attempts.has(userId) && attempts.size >= maxTrackedUsers) || count[method] >= (write ? 12 : 90)) {
      throw new ApiError(429, 'RATE_LIMITED');
    }
    count[method]++;
    attempts.set(userId, count);
  }

  function send(response, status, body) {
    response.statusCode = status;
    if (body !== undefined) {
      response.setHeader('Content-Type', 'application/json; charset=utf-8');
      response.end(JSON.stringify(body));
    } else {
      response.end();
    }
  }

  async function handler(request, response) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Vary', 'Origin');
    try {
      const origin = request.headers.origin;
      if (origin !== undefined && !allowed.has(origin)) throw new ApiError(403, 'ORIGIN_DENIED');
      if (origin) response.setHeader('Access-Control-Allow-Origin', origin);

      const url = new URL(request.url, 'http://localhost');
      if (url.pathname === '/healthz' && request.method === 'GET') return send(response, 200, {ok: true});
      if (url.pathname !== '/api/party') throw new ApiError(404, 'NOT_FOUND');

      if (request.method === 'OPTIONS') {
        response.setHeader('Access-Control-Allow-Methods', 'GET, PUT, DELETE, OPTIONS');
        response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        response.setHeader('Access-Control-Max-Age', '300');
        return send(response, 204);
      }
      if (!['GET', 'PUT', 'DELETE'].includes(request.method)) {
        response.setHeader('Allow', 'GET, PUT, DELETE, OPTIONS');
        throw new ApiError(405, 'METHOD_NOT_ALLOWED');
      }

      const time = now();
      const user = verifyInitData(request.headers.authorization, tokenKey, time);
      enforceRate(user.id, request.method !== 'GET', time);
      if (request.method === 'DELETE') {
        remove.run(user.id);
        return send(response, 204);
      }

      const filters = readFilters(url);
      if (request.method === 'PUT') {
        if (!user.username) throw new ApiError(400, 'USERNAME_REQUIRED');
        const profile = await readProfile(request);
        save.run(user.id, user.username, profile.mode, profile.role, profile.region, profile.note, time, time + listingDuration);
      }
      return send(response, 200, {
        own: publicEntry(own.get(user.id, time)),
        entries: list.all({id: user.id, now: time, ...filters, limit: listingLimit}).map(publicEntry)
      });
    } catch (error) {
      request.resume();
      if (response.destroyed) return;
      if (error instanceof ApiError) {
        if (error.status === 429) response.setHeader('Retry-After', '60');
        return send(response, error.status, {error: error.message});
      }
      console.error('Party request failed:', error.code || error.name);
      return send(response, 500, {error: 'SERVER_ERROR'});
    }
  }

  purge.run(now());
  const cleanup = setInterval(() => {
    try {
      purge.run(now());
    } catch (error) {
      console.error('Expired party listings could not be removed:', error.code || error.name);
    }
  }, 5 * period * 1000);
  cleanup.unref();
  const server = createServer({
    maxHeaderSize: 16384,
    headersTimeout: 5000,
    requestTimeout: 10000,
    keepAliveTimeout: 5000,
    connectionsCheckingInterval: 1000
  }, handler);
  server.on('close', () => {
    clearInterval(cleanup);
    db.close();
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535.');
  const allowedOrigins = process.env.PARTY_ALLOWED_ORIGINS?.split(',').map(origin => origin.trim()).filter(Boolean);
  const server = createPartyServer({
    botToken: process.env.BOT_TOKEN,
    allowedOrigins,
    database: process.env.PARTY_DB_PATH || defaultDatabase
  });
  server.listen(port, host, () => console.log('Party API listening on ' + host + ':' + port));
  const shutdown = () => server.close();
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
