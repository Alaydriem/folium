const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { ReleaseLock } = require('../release-lock');

// A stand-in for the Upstash REST API with one string store.
const redis = () => {
  const store = new Map();
  const fetch = async (url) => {
    const [command, key, value, ...options] = new URL(url).pathname.slice(1).split('/');
    let result = 'OK';
    if (command === 'set') {
      if (options.includes('nx') && store.has(key)) result = null;
      else store.set(key, value);
    }
    if (command === 'get') result = store.get(key) ?? null;
    if (command === 'del') result = store.delete(key) ? 1 : 0;
    return { ok: true, json: async () => ({ result }) };
  };
  return { store, lock: new ReleaseLock('https://redis.test', 'token', fetch) };
};

test('the run that took the lock deletes it', async () => {
  const { store, lock } = redis();
  await lock.acquire('100', 60);
  assert.strictEqual(await lock.release('100'), true);
  assert.strictEqual(store.size, 0);
});

test('a run does not delete the lock of another run', async () => {
  const { store, lock } = redis();
  await lock.acquire('100', 60);
  assert.strictEqual(await lock.release('200'), false);
  assert.strictEqual(store.get('folium:release-lock'), '100');
});

test('a second run cannot take a lock that another run holds', async () => {
  const { store, lock } = redis();
  await lock.acquire('100', 60);
  await assert.rejects(lock.acquire('200', 60), /run 100/);
  assert.strictEqual(store.get('folium:release-lock'), '100');
});

test('a run that starts again keeps its own lock', async () => {
  const { store, lock } = redis();
  await lock.acquire('100', 60);
  await lock.acquire('100', 60);
  assert.strictEqual(store.get('folium:release-lock'), '100');
});

test('each Redis key in the workflows starts with folium:', () => {
  const root = path.join(__dirname, '..', '..');
  const files = fs
    .readdirSync(root, { recursive: true })
    .map((name) => path.join(root, name))
    .filter((file) => /\.(yml|js)$/.test(file) && !file.includes(`${path.sep}tests${path.sep}`));
  const keys = files.flatMap((file) => {
    const text = fs.readFileSync(file, 'utf8');
    return [
      ...text.matchAll(/(?:REDIS_URL|redisUrl\})\/(?:get|set|del|incr|hgetall)\/([^\s"'`]+)/g),
      ...text.matchAll(/"HSET","([^"]+)"/g),
      ...text.matchAll(/static KEY = '([^']+)'/g),
      ...text.matchAll(/default: '([^']*build-number[^']*)'/g),
    ].map((match) => match[1]);
  });
  // The increment takes its key from an input, and the default of that input is in the list.
  const fixed = keys.filter((key) => !key.startsWith('${{'));
  assert.ok(fixed.length >= 5, `found only: ${fixed}`);
  assert.deepStrictEqual(fixed.filter((key) => !key.startsWith('folium:')), []);
});

test('a failed request is an error', async () => {
  const lock = new ReleaseLock('https://redis.test', 'token', async () => ({ ok: false, status: 401 }));
  await assert.rejects(lock.release('100'), /401/);
});

test('a cancel stops each release job except the one that deletes the lock', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', '..', 'workflows', 'release.yml'), 'utf8');
  const jobs = text.slice(text.indexOf('\njobs:')).split(/^  (?=[\w-]+:\s*$)/m).slice(1);
  const always = jobs.filter((j) => j.includes('always()')).map((j) => j.slice(0, j.indexOf(':')));
  assert.deepStrictEqual(always, ['release-lock']);
});
