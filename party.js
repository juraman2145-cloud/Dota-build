(() => {
  'use strict';

  const root = document.getElementById('party-queue');
  if (!root) return;

  const endpointConfig = window.BUILD_CONFIG?.partyApi;
  if (typeof endpointConfig !== 'string' || !endpointConfig.trim()) {
    root.hidden = true;
    return;
  }

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function statusNode(id) {
    const element = node('p', 'party-queue-status');
    element.id = id;
    element.setAttribute('role', 'status');
    return element;
  }

  root.classList.add('party-queue');
  root.append(node('h3', 'party-queue-heading', 'Игроки в поиске пати'));

  let endpoint;
  try {
    endpoint = new URL(endpointConfig);
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      throw new Error('Invalid party endpoint');
    }
  } catch {
    root.append(node('p', '', 'Общая очередь пока недоступна. Можно отправить приглашение в чат.'));
    return;
  }

  const sdk = window.Telegram?.WebApp;
  const auth = sdk?.initData;
  if (typeof auth !== 'string' || !auth) {
    root.append(node('p', '', 'Открой приложение из меню EZRAMP в Telegram, чтобы просмотреть анкеты и добавить свою.'));
    return;
  }

  const modes = new Map([['ranked', 'Рейтинг'], ['normal', 'Обычный'], ['turbo', 'Turbo']]);
  const roles = new Map([
    ['any', 'Гибкая позиция'],
    ['carry', 'Керри'],
    ['mid', 'Мид'],
    ['offlane', 'Оффлейн'],
    ['soft', 'Саппорт 4'],
    ['hard', 'Саппорт 5']
  ]);
  const regions = new Map([
    ['eu', 'Европа'],
    ['cis', 'СНГ'],
    ['na', 'Северная Америка'],
    ['sa', 'Южная Америка'],
    ['sea', 'Юго-Восточная Азия'],
    ['cn', 'Китай'],
    ['other', 'Другой регион']
  ]);

  function selectField(parent, id, title, values, any) {
    const label = node('label', '', title);
    label.htmlFor = id;
    const select = node('select');
    select.id = id;
    if (any) {
      const option = node('option', '', any);
      option.value = '';
      select.append(option);
    }
    for (const [value, name] of values) {
      const option = node('option', '', name);
      option.value = value;
      select.append(option);
    }
    label.append(select);
    parent.append(label);
    return select;
  }

  const editor = node('details', 'card party-queue-editor');
  editor.id = 'party-profile';
  const editorTitle = node('summary', '', 'Моя анкета');
  const ownSummary = statusNode('party-profile-summary');
  ownSummary.textContent = 'Добавь анкету, если ищешь команду.';
  const editForm = node('form');
  editForm.id = 'party-profile-form';
  const editFields = node('fieldset', 'party-queue-fields');
  const editGrid = node('div', 'party-queue-grid');
  const editMode = selectField(editGrid, 'party-profile-mode', 'Режим', modes);
  const editRole = selectField(editGrid, 'party-profile-role', 'Позиция', roles);
  const editRegion = selectField(editGrid, 'party-profile-region', 'Регион', regions);
  const noteLabel = node('label', 'field', 'Детали');
  noteLabel.htmlFor = 'party-profile-note';
  const editNote = node('input');
  editNote.id = 'party-profile-note';
  editNote.maxLength = 180;
  editNote.placeholder = 'Например, играю вечером, есть микрофон';
  const consent = node('input');
  consent.type = 'checkbox';
  consent.id = 'party-consent';
  consent.required = true;
  const consentLabel = node('label', 'party-queue-consent');
  consentLabel.htmlFor = consent.id;
  consentLabel.append(consent, node('span', '', 'Показывать мой @username и анкету другим игрокам в очереди. Снять анкету можно в любой момент.'));
  const publish = node('button', '', 'Опубликовать анкету');
  publish.id = 'party-profile-submit';
  publish.type = 'submit';
  editFields.append(editGrid, noteLabel, editNote, consentLabel, publish);
  editForm.append(editFields);

  const pause = node('button', 'secondary', 'Снять анкету');
  pause.id = 'party-profile-pause';
  pause.type = 'button';
  pause.hidden = true;
  const ownStatus = statusNode('party-profile-status');
  editor.append(editorTitle, ownSummary, editForm, pause, ownStatus);

  const filters = node('form', 'party-queue-filters');
  filters.id = 'party-filter-form';
  const filterGrid = node('div', 'party-queue-grid');
  const filterMode = selectField(filterGrid, 'party-filter-mode', 'Режим', modes, 'Все режимы');
  const filterRole = selectField(filterGrid, 'party-filter-role', 'Позиция', roles, 'Все позиции');
  const filterRegion = selectField(filterGrid, 'party-filter-region', 'Регион', regions, 'Все регионы');
  const find = node('button', 'secondary', 'Обновить список');
  find.type = 'submit';
  filters.append(filterGrid, find);
  const listStatus = statusNode('party-list-status');
  const results = node('div', 'party-queue-results');
  results.id = 'party-results';
  root.append(editor, filters, listStatus, results);

  let own = null;
  let readController;
  let mutation = false;
  let initialRead = true;
  const expiryFormat = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});

  const errors = new Map([
    ['AUTH_REQUIRED', 'Закрой приложение и снова открой его из меню EZRAMP.'],
    ['AUTH_EXPIRED', 'Сессия истекла. Закрой приложение и снова открой его из меню EZRAMP.'],
    ['USERNAME_REQUIRED', 'Задай имя пользователя @username в настройках Telegram и открой приложение заново.'],
    ['INVALID_PROFILE', 'Проверь режим, позицию, регион, длину описания и согласие на публикацию.'],
    ['INVALID_FILTER', 'Проверь фильтры и попробуй снова.'],
    ['BODY_TOO_LARGE', 'Сократи описание и попробуй снова.'],
    ['RATE_LIMITED', 'Слишком много запросов. Попробуй снова через минуту.']
  ]);

  function errorText(error, fallback) {
    return errors.get(error.code) || fallback;
  }

  async function request(method, {body, signal} = {}) {
    const url = new URL(endpoint);
    if (method === 'GET') {
      for (const [key, select] of [['mode', filterMode], ['role', filterRole], ['region', filterRegion]]) {
        if (select.value) url.searchParams.set(key, select.value);
      }
    }
    const headers = {Authorization: 'Telegram ' + auth, Accept: 'application/json'};
    const options = {method, headers, signal, redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer'};
    if (body) {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    const response = await fetch(url, options);
    if (response.status === 204 && method === 'DELETE') return;
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error('Party request failed');
      error.code = data?.error;
      throw error;
    }
    if (method !== 'DELETE' && (!data || !Object.hasOwn(data, 'own') || !Array.isArray(data.entries))) {
      throw new Error('Invalid party response');
    }
    return data;
  }

  function updateOwn(value, fill = false) {
    const wasPublished = Boolean(own);
    own = value && typeof value.username === 'string' ? value : null;
    pause.hidden = !own;
    publish.textContent = own ? 'Обновить анкету' : 'Опубликовать анкету';
    if (!own) {
      if (wasPublished) consent.checked = false;
      ownSummary.textContent = 'Анкета не опубликована.';
      return;
    }
    const expiry = new Date(own.expiresAt);
    const time = Number.isFinite(expiry.getTime()) ? ' до ' + expiryFormat.format(expiry) : '';
    ownSummary.textContent = 'Анкета @' + own.username + ' в очереди' + time + '.';
    if (fill) {
      if (modes.has(own.mode)) editMode.value = own.mode;
      if (roles.has(own.role)) editRole.value = own.role;
      if (regions.has(own.region)) editRegion.value = own.region;
      editNote.value = typeof own.note === 'string' ? own.note : '';
      consent.checked = true;
    }
  }

  function playerCard(entry) {
    if (typeof entry?.username !== 'string' || !/^[A-Za-z0-9_]{1,32}$/.test(entry.username)) return null;
    const card = node('article', 'party-queue-card');
    const name = '@' + entry.username;
    const heading = node('h4', '', name);
    const options = [modes.get(entry.mode), roles.get(entry.role), regions.get(entry.region)].filter(Boolean);
    const details = node('p', 'party-queue-meta', options.join(' · '));
    card.append(heading, details);
    if (typeof entry.note === 'string' && entry.note) card.append(node('p', 'party-queue-note', entry.note));
    const chat = node('a', 'party-queue-contact', 'Открыть Telegram ' + name);
    chat.href = 'https://t.me/' + encodeURIComponent(entry.username);
    chat.target = '_blank';
    chat.rel = 'noopener noreferrer';
    chat.onclick = event => {
      if (typeof sdk.openTelegramLink !== 'function' || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      try {
        sdk.openTelegramLink(chat.href);
        event.preventDefault();
      } catch {
        // The anchor works in Telegram clients that cannot handle this SDK action.
      }
    };
    card.append(chat);
    return card;
  }

  function renderResults(entries) {
    const ours = own?.username.toLowerCase();
    const cards = entries
      .filter(entry => typeof entry?.username === 'string' && entry.username.toLowerCase() !== ours)
      .map(playerCard).filter(Boolean);
    results.replaceChildren(...cards);
    listStatus.textContent = cards.length ? 'Анкет найдено: ' + cards.length + '.' : 'Анкет по выбранным фильтрам пока нет.';
  }

  function markBusy(busy) {
    mutation = busy;
    editFields.disabled = busy;
    pause.disabled = busy;
    find.disabled = busy;
  }

  async function refreshQueue() {
    if (mutation) return;
    readController?.abort();
    const controller = new AbortController();
    readController = controller;
    if (initialRead) editFields.disabled = true;
    const timeout = setTimeout(() => controller.abort(), 12000);
    listStatus.textContent = 'Загружаем анкеты…';
    results.replaceChildren();
    try {
      const data = await request('GET', {signal: controller.signal});
      if (controller !== readController) return;
      updateOwn(data.own, initialRead);
      initialRead = false;
      renderResults(data.entries);
    } catch (error) {
      if (controller !== readController) return;
      listStatus.textContent = errorText(error, 'Не удалось загрузить анкеты. Попробуй обновить список.');
    } finally {
      clearTimeout(timeout);
      if (controller === readController) {
        readController = null;
        if (!mutation) editFields.disabled = false;
      }
    }
  }

  async function saveProfile(method, body) {
    if (mutation) return;
    const pendingRead = readController;
    readController = null;
    pendingRead?.abort();
    markBusy(true);
    ownStatus.textContent = method === 'PUT' ? 'Сохраняем анкету…' : 'Снимаем анкету…';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    let succeeded = false;
    try {
      const data = await request(method, {body, signal: controller.signal});
      initialRead = false;
      updateOwn(data?.own);
      ownStatus.textContent = method === 'PUT' ? 'Анкета опубликована.' : 'Анкета снята с поиска.';
      succeeded = true;
    } catch (error) {
      const fallback = method === 'PUT'
        ? 'Не удалось подтвердить публикацию. Обнови список, чтобы проверить статус анкеты.'
        : 'Не удалось подтвердить снятие анкеты. Обнови список, чтобы проверить её статус.';
      ownStatus.textContent = errorText(error, fallback);
    } finally {
      clearTimeout(timeout);
      markBusy(false);
    }
    if (succeeded || pendingRead) void refreshQueue();
  }

  editForm.onsubmit = event => {
    event.preventDefault();
    if (!consent.checked) {
      consent.reportValidity();
      return;
    }
    void saveProfile('PUT', {
      mode: editMode.value,
      role: editRole.value,
      region: editRegion.value,
      note: editNote.value.trim(),
      shareContact: true
    });
  };

  pause.onclick = () => { void saveProfile('DELETE'); };
  filters.onsubmit = event => {
    event.preventDefault();
    void refreshQueue();
  };
  document.addEventListener('app:page', event => {
    if (event.detail === 'party') void refreshQueue();
  });
  if (!root.closest('section')?.hidden) void refreshQueue();
})();
