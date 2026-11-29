(() => {
  'use strict';

  const root = document.getElementById('cloud-builds');
  if (!root) return;

  const storageKey = 'dotbuild_builds_v1';
  const backupVersion = 1;
  const valueLimit = 4096;
  const compressedPrefix = 'gzip1:';
  const compressedByteLimit = Math.floor((valueLimit - compressedPrefix.length) / 4) * 3;
  const decodedByteLimit = 1024 * 1024;
  const canExpand = typeof DecompressionStream === 'function';
  const canCompress = canExpand && typeof CompressionStream === 'function';
  const sdk = window.Telegram?.WebApp;
  const cloud = sdk?.initData && sdk.isVersionAtLeast?.('6.9') ? sdk.CloudStorage : null;
  const controls = el('details', 'card');
  controls.append(el('summary', '', 'Резервная копия в Telegram'));
  root.append(controls);

  if (typeof cloud?.getItem !== 'function' || typeof cloud?.setItem !== 'function') {
    const message = sdk?.initData
      ? 'Обнови Telegram, чтобы сохранить облачную копию.'
      : 'Открой .build через EZRAMP, чтобы сохранить или загрузить облачную копию.';
    controls.append(el('p', '', message));
    return;
  }

  const explanation = el('p', '', 'Переноси сохранённые сборки между устройствами с одним аккаунтом Telegram. Восстановление добавит сборки к списку на этом устройстве.');
  const save = el('button', 'secondary', 'Сохранить копию');
  const restore = el('button', 'secondary', 'Восстановить сборки');
  const message = el('p', 'status');
  message.setAttribute('role', 'status');
  const confirmation = el('div');
  confirmation.hidden = true;
  const replace = el('button', '', 'Заменить копию');
  const cancel = el('button', 'secondary', 'Отмена');
  confirmation.append(replace, cancel);
  controls.append(explanation, save, restore, message, confirmation);

  let busy = false;
  let pendingReplacement;
  function syncControls() {
    save.disabled = busy || Boolean(pendingReplacement);
    restore.disabled = save.disabled;
    confirmation.hidden = !pendingReplacement;
  }

  function cloudCall(method, ...args) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), 12000);
      function onResult(error, value) {
        clearTimeout(timer);
        if (error) reject(new Error('storage'));
        else resolve(value);
      }
      try {
        cloud[method](...args, onResult);
      } catch (error) {
        clearTimeout(timer);
        reject(error);
      }
    });
  }

  async function run(progress, fallback, action) {
    if (busy) return;
    busy = true;
    syncControls();
    message.textContent = progress;
    try {
      await action();
    } catch (error) {
      message.textContent = error.message === 'timeout'
        ? 'Telegram не ответил. Открой Mini App заново и проверь копию.'
        : fallback;
    } finally {
      busy = false;
      syncControls();
      if (pendingReplacement) replace.focus();
    }
  }

  function validNames(value, min, max) {
    return Array.isArray(value) && value.length >= min && value.length <= max &&
      value.every(name => typeof name === 'string' && name.trim());
  }

  function normalizeBuild(value) {
    if (!value || typeof value !== 'object' || !validNames(value.items, 1, 6)) return null;
    const normalized = {};
    for (const key of ['hero', 'mode', 'role', 'stage', 'priority']) {
      const field = value[key];
      if (field == null || field === '') continue;
      if (typeof field !== 'string' || !field.trim()) return null;
      if (key === 'stage' && field === 'mid') continue;
      normalized[key] = field;
    }
    normalized.items = value.items;
    if (value.enemies != null) {
      if (!validNames(value.enemies, 0, 5)) return null;
      if (value.enemies.length) normalized.enemies = value.enemies;
    }
    if (value.gold != null) {
      if (!Number.isInteger(value.gold) || value.gold < 0 || value.gold > 99999) return null;
      normalized.gold = value.gold;
    }
    if (value.purchases != null) {
      if (!Array.isArray(value.purchases) || !value.purchases.every(entry =>
        Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string' &&
        entry[0].trim() && validNames(entry[1], 1, Infinity))) return null;
      if (value.purchases.length) normalized.purchases = value.purchases;
    }
    return normalized;
  }

  async function boundedBytes(stream, limit) {
    const reader = stream.getReader();
    const chunks = [];
    let size = 0;
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) {
          await reader.cancel().catch(() => {});
          return null;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  }

  async function encode(json) {
    if (json.length <= valueLimit) return json;
    if (!canCompress) return null;
    const data = new Blob([json]);
    if (data.size > decodedByteLimit) return null;
    const gzip = data.stream().pipeThrough(new CompressionStream('gzip'));
    const bytes = await boundedBytes(gzip, compressedByteLimit);
    return bytes ? compressedPrefix + btoa(String.fromCharCode(...bytes)) : null;
  }

  async function decode(snapshot) {
    if (typeof snapshot !== 'string' || snapshot.length > valueLimit) return null;
    try {
      if (snapshot.startsWith(compressedPrefix)) {
        const bytes = Uint8Array.from(atob(snapshot.slice(compressedPrefix.length)), char => char.charCodeAt(0));
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        const data = await boundedBytes(stream, decodedByteLimit);
        if (!data) return null;
        snapshot = new TextDecoder('utf-8', {fatal: true}).decode(data);
      }
      const data = JSON.parse(snapshot);
      if (data?.version !== backupVersion || !Array.isArray(data.builds)) return null;
      const entries = data.builds.map(normalizeBuild);
      return entries.every(Boolean) ? entries : null;
    } catch {
      return null;
    }
  }

  function localBuilds() {
    const latest = readLocal('builds');
    return Array.isArray(latest) ? latest.filter(build => build && Array.isArray(build.items)) : builds;
  }

  function buildKey(entry) {
    if (!entry) return null;
    const {role, ...content} = entry;
    return JSON.stringify({role: role || 'carry', ...content});
  }

  async function store(snapshot) {
    const saved = await cloudCall('setItem', storageKey, snapshot);
    if (saved !== true) throw new Error('storage');
    message.textContent = 'Копия сохранена в Telegram.';
  }

  save.onclick = () => {
    if (pendingReplacement) return;
    const local = localBuilds();
    if (!local.length) {
      message.textContent = 'Сохрани хотя бы одну сборку для резервной копии.';
      return;
    }
    const entries = local.map(normalizeBuild);
    if (!entries.every(Boolean)) {
      message.textContent = 'Не удалось подготовить копию. В списке есть сборка неизвестного формата.';
      return;
    }
    void run('Подготавливаем копию…', 'Не удалось сохранить копию в Telegram.', async () => {
      const snapshot = await encode(JSON.stringify({version: backupVersion, builds: entries}));
      if (!snapshot) {
        message.textContent = canCompress
          ? 'Сборки не помещаются в одну копию Telegram.'
          : 'Для такой большой копии нужен Telegram с поддержкой сжатия. Попробуй обновить приложение.';
        return;
      }
      const existing = await cloudCall('getItem', storageKey);
      if (existing === snapshot) {
        message.textContent = 'Такая копия уже сохранена.';
      } else if (existing) {
        pendingReplacement = {snapshot, existing};
        message.textContent = 'В Telegram уже есть копия. Заменить её сборками с этого устройства?';
      } else {
        await store(snapshot);
      }
    });
  };

  replace.onclick = () => {
    if (!pendingReplacement || busy) return;
    const {snapshot, existing} = pendingReplacement;
    pendingReplacement = undefined;
    void run('Сохраняем копию…', 'Не удалось сохранить копию в Telegram.', async () => {
      const current = await cloudCall('getItem', storageKey);
      if (current === snapshot) {
        message.textContent = 'Такая копия уже сохранена.';
      } else if (current !== existing) {
        pendingReplacement = {snapshot, existing: current};
        message.textContent = 'Копия в Telegram изменилась. Заменить её сборками с этого устройства?';
      } else {
        await store(snapshot);
      }
    });
  };

  cancel.onclick = () => {
    pendingReplacement = undefined;
    message.textContent = 'Копия в Telegram сохранена без изменений.';
    syncControls();
    save.focus();
  };

  restore.onclick = () => {
    if (pendingReplacement) return;
    void run('Загружаем копию…', 'Не удалось загрузить копию из Telegram.', async () => {
      const snapshot = await cloudCall('getItem', storageKey);
      if (!snapshot) {
        message.textContent = 'В Telegram ещё нет резервной копии.';
        return;
      }
      if (!canExpand && typeof snapshot === 'string' && snapshot.startsWith(compressedPrefix)) {
        message.textContent = 'Этот Telegram не поддерживает сжатые копии. Обнови приложение или открой .build на другом устройстве.';
        return;
      }
      const entries = await decode(snapshot);
      if (!entries) {
        message.textContent = 'Формат копии не поддерживается. Локальные сборки сохранены.';
        return;
      }
      const local = localBuilds();
      const keys = new Set(local.map(build => buildKey(normalizeBuild(build))));
      const additions = [];
      for (const entry of entries) {
        const key = buildKey(entry);
        if (keys.has(key)) continue;
        keys.add(key);
        additions.push(entry);
      }
      if (!additions.length) {
        message.textContent = 'Все сборки из копии уже есть на устройстве.';
        return;
      }
      if (!persist([...local, ...additions])) {
        message.textContent = 'Не удалось записать сборки на это устройство.';
        return;
      }
      renderBuilds();
      message.textContent = 'Восстановлено сборок: ' + additions.length + '.';
    });
  };
})();
