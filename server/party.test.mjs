import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp, rm, rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createPartyServer} from './party.mjs';

const token = '10001:sample-server-test-secret';
const allowedOrigin = 'https://juraman2145-cloud.github.io';
const now = 1893441600;
const alice = {id: 52550000000, username: 'AliceGame', first_name: 'Name', photo_url: 'https://example.com/image'};
const bob = {id: 52550000001, username: 'BobGame'};
const profile = {mode: 'ranked', role: 'carry', region: 'eu', note: 'Вечером', shareContact: true};

function proof(user, issuedAt = now, botToken = token) {
  const values = {
    auth_date: String(issuedAt),
    query_id: 'test-query',
    signature: 'test-extra-signed-field',
    user: JSON.stringify(user)
  };
  const checkString = Object.keys(values).sort().map(key => key + '=' + values[key]).join('\n');
  const key = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', key).update(checkString).digest('hex');
  return 'Telegram ' + new URLSearchParams({...values, hash}).toString();
}

async function launch({clock = () => now, database = ':memory:'} = {}) {
  const server = createPartyServer({botToken: token, database, now: clock});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/api/party';

  async function request(method, {auth, origin = allowedOrigin, body, raw, query = '', headers = {}} = {}) {
    const result = await fetch(url + query, {
      method,
      headers: {
        Origin: origin,
        ...(auth && {Authorization: auth}),
        ...((body !== undefined || raw !== undefined) && {'Content-Type': 'application/json'}),
        ...headers
      },
      body: body !== undefined ? JSON.stringify(body) : raw
    });
    return {
      status: result.status,
      headers: result.headers,
      body: result.status === 204 ? undefined : await result.json()
    };
  }

  return {
    request,
    stop: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  };
}

test('auth accepts signed Telegram data and rejects tampering, expiry, future dates and duplicate keys', async t => {
  const {request, stop} = await launch();
  t.after(stop);
  const first = await request('GET', {auth: proof(alice)});
  assert.equal(first.status, 200);
  assert.deepEqual(first.body, {own: null, entries: []});

  const expired = await request('GET', {auth: proof(alice, now - 12 * 60 * 60 - 1)});
  assert.equal(expired.status, 401);
  assert.equal(expired.body.error, 'AUTH_EXPIRED');

  const invalidAuth = [
    undefined,
    proof(alice).replace('AliceGame', 'Impostor'),
    proof(alice, now + 31),
    proof(alice, now, 'another-bot-test-token'),
    proof(alice) + '&auth_date=' + now,
    proof({id: 0, username: 'Anonymous'}),
    proof({...alice, is_bot: true})
  ];
  for (const auth of invalidAuth) {
    const response = await request('GET', {auth});
    assert.equal(response.status, 401);
    assert.deepEqual(response.body, {error: 'AUTH_REQUIRED'});
  }
});

test('CORS only permits exact origins and queue responses are not cacheable', async t => {
  const {request, stop} = await launch();
  t.after(stop);
  const preflight = await request('OPTIONS', {
    headers: {'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'authorization,content-type'}
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), allowedOrigin);
  assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  const denied = await request('OPTIONS', {origin: allowedOrigin + '.invalid'});
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null);
  const listing = await request('GET', {auth: proof(alice)});
  assert.equal(listing.headers.get('Cache-Control'), 'no-store');
  assert.equal(listing.headers.get('Vary'), 'Origin');
});

test('one opted-in listing per user, verified contacts, filters, delete and relist', async t => {
  const {request, stop} = await launch();
  t.after(stop);
  const auth = proof(alice);
  const other = proof(bob);
  const denied = await request('PUT', {auth, body: {...profile, shareContact: false}});
  assert.equal(denied.body.error, 'INVALID_PROFILE');
  const missingUsername = await request('PUT', {auth: proof({id: 5255}), body: {...profile, username: 'NotVerified'}});
  assert.equal(missingUsername.body.error, 'USERNAME_REQUIRED');

  const created = await request('PUT', {
    auth,
    body: {...profile, username: 'NotVerified', id: bob.id, note: ' Вечером '}
  });
  assert.equal(created.status, 200);
  assert.deepEqual(created.body, {
    own: {
      username: 'AliceGame', mode: 'ranked', role: 'carry', region: 'eu',
      note: 'Вечером', updatedAt: new Date(now * 1000).toISOString(),
      expiresAt: new Date((now + 7200) * 1000).toISOString()
    },
    entries: []
  });

  const duplicate = await request('PUT', {auth, body: {...profile, role: 'any', note: ''}});
  assert.equal(duplicate.body.own.role, 'any');
  const visible = await request('GET', {auth: other, query: '?mode=ranked&region=eu&role=mid'});
  assert.equal(visible.body.own, null);
  assert.equal(visible.body.entries.length, 1);
  assert.equal(visible.body.entries[0].username, 'AliceGame');
  assert.equal(visible.body.entries[0].id, undefined);
  assert.equal(visible.body.entries[0].first_name, undefined);
  assert.equal(visible.body.entries[0].photo_url, undefined);
  assert.deepEqual((await request('GET', {auth: other, query: '?region=sea'})).body.entries, []);
  assert.equal((await request('GET', {auth: other, query: '?role=mid&role=carry'})).body.error, 'INVALID_FILTER');

  const cannotDeleteOther = await request('DELETE', {auth: other, query: '?id=' + alice.id});
  assert.equal(cannotDeleteOther.status, 204);
  assert.equal((await request('GET', {auth: other})).body.entries.length, 1);
  assert.equal((await request('DELETE', {auth})).status, 204);
  assert.deepEqual((await request('GET', {auth: other})).body.entries, []);
  assert.equal((await request('PUT', {auth, body: profile})).body.own.username, 'AliceGame');
});

test('SQLite retains listings after a restart and they expire without a follow-up request from the owner', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'build-party-'));
  const database = join(directory, 'test.sqlite');
  let time = now;
  let api = await launch({database, clock: () => time});
  t.after(async () => {
    try {
      await api?.stop();
    } finally {
      await Promise.all(['', '-wal', '-shm'].map(suffix => rm(database + suffix, {force: true})));
      await rmdir(directory);
    }
  });
  assert.equal((await api.request('PUT', {auth: proof(alice), body: profile})).status, 200);
  await api.stop();
  api = await launch({database, clock: () => time});

  assert.equal((await api.request('GET', {auth: proof(bob)})).body.entries.length, 1);
  time += 7200;
  assert.deepEqual((await api.request('GET', {auth: proof(bob)})).body.entries, []);
  assert.equal((await api.request('GET', {auth: proof(alice)})).body.own, null);
  await api.stop();
  api = null;
});

test('invalid, oversized and throttled writes produce controlled responses', async t => {
  let time = now;
  const {request, stop} = await launch({clock: () => time});
  t.after(stop);
  const auth = proof(alice);
  assert.equal((await request('PUT', {auth, raw: 'broken json'})).body.error, 'INVALID_PROFILE');
  assert.equal((await request('PUT', {auth, body: {...profile, note: 'x'.repeat(181)}})).body.error, 'INVALID_PROFILE');
  assert.equal((await request('PUT', {auth, raw: 'x'.repeat(4500)})).status, 413);
  for (let attempt = 0; attempt < 9; attempt++) {
    assert.equal((await request('PUT', {auth, body: profile})).status, 200);
  }
  const throttled = await request('PUT', {auth, body: profile});
  assert.equal(throttled.status, 429);
  assert.equal(throttled.headers.get('Retry-After'), '60');
  time += 60;
  assert.equal((await request('DELETE', {auth})).status, 204);
});
