const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {test} = require('node:test');
const {setTimeout: wait} = require('node:timers/promises');
const {runInNewContext} = require('node:vm');
const {gzipSync, gunzipSync} = require('node:zlib');
const {join} = require('node:path');

const source = readFileSync(join(__dirname, '..', 'cloud-builds.js'), 'utf8');
const storageKey = 'dotbuild_builds_v1';
const legacy = {hero: 'Axe', mode: 'Turbo', items: ['Особый предмет 🪓']};
const second = {hero: 'Medusa', mode: 'Обычный режим', items: ['Butterfly']};
const rawCopy = builds => JSON.stringify({version: 1, builds});

function launch({builds = [], backup, compression = true} = {}) {
  const state = {builds, backup, reads: 0, writes: 0};

  function element(tag, className, textContent = '') {
    return {
      tag, className, textContent, children: [],
      append(...elements) { this.children.push(...elements); },
      setAttribute(name, value) { this[name] = value; },
      focus() {}
    };
  }

  const root = element('div');
  const cloud = {
    getItem(key, callback) {
      assert.equal(key, storageKey);
      state.reads++;
      queueMicrotask(() => callback(null, state.backup || ''));
    },
    setItem(key, value, callback) {
      assert.equal(key, storageKey);
      assert(value.length <= 4096);
      state.writes++;
      state.backup = value;
      queueMicrotask(() => callback(null, true));
    }
  };
  const sdk = {initData: 'test', isVersionAtLeast: () => true, CloudStorage: cloud};
  const globals = compression ? {CompressionStream, DecompressionStream, Blob, TextDecoder, btoa, atob} : {};
  runInNewContext(source, {
    ...globals,
    document: {getElementById: () => root},
    window: {Telegram: {WebApp: sdk}},
    el: element, setTimeout, clearTimeout, builds,
    readLocal: () => state.builds,
    persist: next => { state.builds = structuredClone(next); return true; },
    renderBuilds() {}
  });

  function find(filter, node = root) {
    return filter(node) ? node : node.children.map(child => find(filter, child)).find(Boolean);
  }

  async function click(label, expected) {
    const button = find(node => node.tag === 'button' && node.textContent === label);
    assert(button);
    assert(!button.disabled);
    button.onclick();
    const status = find(node => node.role === 'status');
    const deadline = Date.now() + 3000;
    while (!status.textContent.includes(expected) && Date.now() < deadline) await wait(5);
    assert.match(status.textContent, new RegExp(expected));
  }

  return {state, click};
}

function realisticBuilds() {
  return Array.from({length: 80}, (_, index) => ({
    hero: ['Axe', 'Pudge', 'Crystal Maiden', 'Medusa'][index % 4],
    mode: 'Turbo',
    role: 'offlane',
    priority: 'survive',
    items: ['Blink Dagger', 'Blade Mail', 'Heart of Tarrasque', 'Башмак 🌙', 'Magic Wand'],
    enemies: ['Invoker', 'Lion'],
    gold: 50 * index,
    purchases: [['Invoker', ['Butterfly']], ['Lion', ['Aether Lens']]]
  }));
}

test('large versions fit in one CloudStorage value and round-trip Unicode and purchases', async () => {
  const builds = realisticBuilds();
  assert(rawCopy(builds).length > 4096);
  const source = launch({builds});
  await source.click('Сохранить копию', 'Копия сохранена');
  assert(source.state.backup.startsWith('gzip1:'));
  assert(source.state.backup.length <= 4096);
  const object = JSON.parse(gunzipSync(Buffer.from(source.state.backup.slice('gzip1:'.length), 'base64')));
  assert.equal(object.version, 1);
  assert.equal(object.builds.length, builds.length);

  const restored = launch({builds: [legacy, builds[0]], backup: source.state.backup});
  await restored.click('Восстановить сборки', 'Восстановлено сборок: 79');
  assert.deepEqual(restored.state.builds, [legacy, ...builds]);
  await restored.click('Восстановить сборки', 'уже есть на устройстве');
});

test('clients without compression keep reading and writing small legacy backups', async () => {
  const app = launch({builds: [legacy], backup: rawCopy([second]), compression: false});
  await app.click('Восстановить сборки', 'Восстановлено сборок: 1');
  assert.deepEqual(app.state.builds, [legacy, second]);
  await app.click('Сохранить копию', 'В Telegram уже есть копия');
  await app.click('Заменить копию', 'Копия сохранена');
  assert.deepEqual(JSON.parse(app.state.backup), {version: 1, builds: [legacy, second]});

  const compressed = launch({builds: realisticBuilds()});
  await compressed.click('Сохранить копию', 'Копия сохранена');
  const old = launch({builds: [legacy], backup: compressed.state.backup, compression: false});
  await old.click('Восстановить сборки', 'не поддерживает сжатые копии');
  assert.deepEqual(old.state.builds, [legacy]);
  const unsupportedSave = launch({builds: realisticBuilds(), compression: false});
  await unsupportedSave.click('Сохранить копию', 'нужен Telegram с поддержкой сжатия');
  assert.equal(unsupportedSave.state.writes, 0);
});

test('oversized, malformed and overexpanding values preserve existing data', async () => {
  const oversized = Array.from({length: 100}, (_, index) => ({
    items: [createHash('sha512').update(String(index)).digest('hex')]
  }));
  const original = rawCopy([legacy]);
  const source = launch({builds: oversized, backup: original});
  await source.click('Сохранить копию', 'не помещаются');
  assert.equal(source.state.backup, original);
  assert.equal(source.state.writes, 0);

  const overexpanding = 'gzip1:' + gzipSync(rawCopy([{items: ['x'.repeat(2 * 1024 * 1024)]}])).toString('base64');
  assert(overexpanding.length <= 4096);
  for (const backup of [overexpanding, 'gzip1:bm90LWd6aXA=']) {
    const app = launch({builds: [legacy], backup});
    await app.click('Восстановить сборки', 'Формат копии не поддерживается');
    assert.deepEqual(app.state.builds, [legacy]);
  }
});

test('replacement requires fresh consent if another device changed the copy', async () => {
  const first = rawCopy([legacy]);
  const changed = rawCopy([{items: ['Newer cloud item']}]);
  const app = launch({builds: [second], backup: first});
  await app.click('Сохранить копию', 'В Telegram уже есть копия');
  app.state.backup = changed;
  await app.click('Заменить копию', 'Копия в Telegram изменилась');
  assert.equal(app.state.backup, changed);
  assert.equal(app.state.writes, 0);
  await app.click('Заменить копию', 'Копия сохранена');
  assert.deepEqual(JSON.parse(app.state.backup), {version: 1, builds: [second]});
});
