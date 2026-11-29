'use strict';

const api = 'https://api.opendota.com/api/';
const heroIds = new Map();
const heroInfo = new Map();
const itemInfo = new Map();
const catalogStorage = ".build.catalog.v1";
const matchStorage = ".build.match.v1";
const itemNames = new Map();
const popularity = new Map();
const purchases = new Map();
const enemySelects = Array.from({length: 5}, (_, i) => $('enemy' + i));
const stages = [
  ['start_game_items', 'Старт'],
  ['early_game_items', 'Ранняя игра'],
  ['mid_game_items', 'Середина игры'],
  ['late_game_items', 'Поздняя игра']
];

async function getData(path) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(api + path, {signal: controller.signal});
    if (!response.ok) throw new Error('OpenDota HTTP ' + response.status);
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

let activePage = 'home';
const pageHistory = [];
const navPages = new Set(['home', 'heroes', 'build', 'match', 'saved']);
function showPage(page, remember = true) {
  const section = $('page-' + page);
  if (!section || page === activePage) return;
  if (navPages.has(page)) pageHistory.length = 0;
  else if (remember) pageHistory.push(activePage);
  activePage = page;
  document.querySelectorAll('main > section').forEach(section => {
    section.hidden = section.id !== 'page-' + page;
  });
  document.querySelectorAll('nav button').forEach(button => {
    if (button.dataset.open === page) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  $('match-context').textContent = [$('hero').value, roles[$('role').value], $('mode').value].join(' · ');
  if (navPages.has(page)) window.Telegram?.WebApp?.BackButton?.hide?.();
  else window.Telegram?.WebApp?.BackButton?.show?.();
  window.scrollTo(0, 0);
  const heading = section.querySelector('h1, h2');
  if (heading) {
    heading.tabIndex = -1;
    heading.focus({preventScroll: true});
  }
  document.dispatchEvent(new CustomEvent('app:page', {detail: page}));
}

function renderHeroes() {
  const query = $('hero-search').value.trim().toLowerCase();
  const list = $('hero-list');
  list.replaceChildren();
  for (const name of Object.keys(heroes).sort()) {
    if (!name.toLowerCase().includes(query)) continue;
    const button = el('button');
    img(button, CDN + 'heroes/' + heroes[name] + '.png', '');
    button.append(el('span', '', name));
    button.onclick = () => {
      $('hero').value = name;
      $('hero').dispatchEvent(new Event('change'));
      showPage('build');
    };
    list.append(button);
  }
  if (!list.childElementCount) list.append(el('p', '', 'Герои не найдены.'));
}

let noticeTimer;
function notify(message) {
  clearTimeout(noticeTimer);
  $('notice').hidden = false;
  $('notice').textContent = message;
  noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 3500);
}

function addFromMatch(name) {
  if (inventory.length >= 6) {
    notify('Все 6 слотов заняты.');
    return;
  }
  addItem(name);
  notify('Добавлен: ' + name);
}

function normalName(value) {
  return value.trim().toLowerCase().replaceAll('’', "'");
}

function renderPurchases() {
  const owner = $('enemy-owner');
  const previous = owner.value;
  const active = [...new Set(selectedEnemies())].filter(name => name !== $('hero').value);
  owner.replaceChildren();
  option(owner, 'Выбери противника', '');
  for (const name of active) option(owner, name);
  if (active.includes(previous)) owner.value = previous;
  const root = $('enemy-purchases');
  root.replaceChildren();
  for (const [name, names] of purchases) {
    if (!active.includes(name)) continue;
    for (const item of names) {
      const chip = el('button', 'secondary', name + ' · ' + item + ' ×');
      chip.setAttribute('aria-label', 'Удалить ' + item + ' у ' + name);
      chip.onclick = () => {
        names.delete(item);
        renderPurchases();
        renderCounters();
        saveMatch();
      };
      root.append(chip);
    }
  }
}

const itemCounters = [
  {keys: ['butterfly', 'radiance'], item: 'Monkey King Bar', roles: ['carry', 'mid', 'offlane'], goal: 'damage', why: 'Снижает число промахов против уклонения и ослепления.'},
  {keys: ['glimmer_cape', 'ghost', 'aeon_disk'], item: 'Nullifier', roles: ['carry', 'mid', 'offlane'], goal: 'damage', why: 'Развеивает подходящие защитные эффекты. Против невидимости также нужен обзор цели.'},
  {keys: ['orchid', 'bloodthorn'], item: 'Manta Style', roles: ['carry', 'mid'], goal: 'control', why: 'Активное базовое развеивание снимает безмолвие, если предмет доступен к применению.'},
  {keys: ['orchid', 'bloodthorn'], item: 'Lotus Orb', roles: ['soft', 'hard', 'offlane'], goal: 'control', why: 'Снимает развеиваемое безмолвие с союзника при применении.'},
  {keys: ['silver_edge', 'invis_sword', 'glimmer_cape'], item: 'Dust of Appearance', goal: 'damage', why: 'Позволяет обнаруживать и добивать противника после ухода в невидимость.'},
  {keys: ['satanic', 'heart', 'bloodstone'], item: 'Spirit Vessel', goal: 'survive', why: 'Уменьшает восстановление здоровья противника. Учитывай развеивания.'}
];

const supports = ['soft', 'hard'];
const attackItems = new Set(['Monkey King Bar', 'Silver Edge', 'Mjollnir', 'Daedalus', 'Desolator']);
const casterHeroes = new Set(['Zeus', 'Tinker', 'Techies', 'Skywrath Mage', 'Leshrac', 'Keeper of the Light', 'Pugna', 'Ancient Apparition', 'Earth Spirit', 'Rubick', 'Lion', 'Disruptor', 'Enigma']);
const detectionItems = new Set(['Dust of Appearance', 'Sentry Ward']);
const bootItems = new Set(['boots', 'arcane_boots', 'guardian_greaves', 'phase_boots', 'power_treads', 'tranquil_boots', 'boots_of_bearing', 'travel_boots', 'travel_boots_2']);
const goals = {
  damage: [
    {item: 'Daedalus', roles: ['carry', 'mid', 'offlane'], style: 'attack', why: 'Повышает урон обычных атак, если герой уже может безопасно бить.'},
    {item: 'Veil of Discord', style: 'spell', why: 'Помогает союзникам наносить больше урона заклинаниями в групповой драке.'}
  ],
  survive: [
    {item: 'Force Staff', why: 'Помогает выйти из опасной зоны или спасти союзника.'},
    {item: 'Magic Wand', why: 'Даёт недорогое мгновенное восстановление против частых вражеских заклинаний.'}
  ],
  control: [
    {item: 'Black King Bar', roles: ['carry', 'mid', 'offlane'], why: 'Помогает продолжать действовать под контролем, который не проходит сквозь невосприимчивость к эффектам.'},
    {item: 'Lotus Orb', roles: ['offlane', ...supports], why: 'Снимает развеиваемые эффекты с союзника и отражает многие направленные заклинания.'},
    {item: 'Force Staff', roles: supports, why: 'Позволяет вытащить союзника из опасной позиции, пока ты сам можешь действовать.'}
  ],
  push: [
    {item: 'Desolator', roles: ['carry', 'mid', 'offlane'], style: 'attack', why: 'Снижает броню строений при атаке, если герой может безопасно подойти к башне.'},
    {item: 'Assault Cuirass', roles: ['offlane', 'carry'], why: 'Помогает команде атаковать быстрее и снижает броню ближайших вражеских строений.'},
    {item: 'Solar Crest', roles: supports, why: 'Усиливает союзника, который атакует строения, и даёт ему щит.'}
  ]
};

function selectedGold() {
  const input = $('match-gold');
  if (input.value === '' || !input.validity.valid) return null;
  return input.valueAsNumber;
}

function alreadyOwned(name) {
  const key = items[name];
  return inventory.some(item => normalName(item) === normalName(name) || (key && items[item] === key));
}

function purchaseDetails(name, gold) {
  const key = items[name];
  const item = itemInfo.get(key);
  if (!item || !Number.isInteger(item.cost)) return {lines: [], affordable: null, slots: []};
  const ownedKeys = inventory.map(name => items[name]);
  const remaining = [];
  const slots = [];
  let paid = 0;
  const components = Array.isArray(item.components) ? item.components : [];
  for (const component of components) {
    const owned = ownedKeys.indexOf(component);
    const data = itemInfo.get(component);
    if (owned >= 0 && data && Number.isInteger(data.cost)) {
      ownedKeys[owned] = undefined;
      slots.push(owned);
      paid += data.cost;
    } else if (data && data.dname) {
      remaining.push(data);
    }
  }
  const cost = Math.max(0, item.cost - paid);
  const lines = [paid ? 'Осталось ' + cost + ' золота с учётом компонентов.' : 'Цена: ' + cost + ' золота.'];
  const affordable = gold === null ? null : gold >= cost;
  if (affordable === false) {
    lines.push('Не хватает ' + (cost - gold) + ' золота.');
    const next = remaining.filter(component => component.cost > 0 && component.cost <= gold)
      .sort((a, b) => b.cost - a.cost)[0];
    if (next) lines.push('Сейчас можно купить ' + next.dname + ' за ' + next.cost + '.');
  } else if (affordable) {
    lines.push('Хватает золота.');
  }
  return {lines, affordable, slots};
}

let currentPopularity;
function renderCounters() {
  const root = $('recommendations');
  root.replaceChildren();
  const goldInput = $('match-gold');
  const goldError = $('match-gold-error');
  goldInput.setAttribute('aria-invalid', String(!goldInput.validity.valid));
  goldError.hidden = goldInput.validity.valid;
  goldError.textContent = goldError.hidden ? '' : 'Введи целое число от 0 до 99 999.';
  if (!goldError.hidden) {
    root.append(el('p', '', 'Исправь сумму золота, чтобы увидеть рекомендации.'));
    return;
  }
  const enemies = selectedEnemies();
  const hero = $('hero').value;
  if (new Set(enemies).size !== enemies.length || enemies.includes(hero)) {
    root.append(el('p', '', 'Выбери разных врагов и убери своего героя из списка.'));
    return;
  }
  const role = $('role').value;
  const goal = $('priority').value;
  const gold = selectedGold();
  const stage = $('match-stage').value;
  const stageKey = stages.find(([key]) => key.startsWith(stage + '_'))?.[0];
  const isCaster = casterHeroes.has(hero);
  const suggestions = new Map();

  function suggest(item, reason, score) {
    if (!Object.hasOwn(items, item) || alreadyOwned(item) || (isCaster && attackItems.has(item))) return;
    const entry = suggestions.get(item) || {score: 0, reasons: new Set()};
    if (!entry.reasons.has(reason)) entry.score += score;
    entry.reasons.add(reason);
    suggestions.set(item, entry);
  }

  for (const result of getRecommendations(enemies, role)) {
    suggest(result.item, result.matched.join(', ') + ' · ' + result.why, 2 + result.matched.length);
  }
  for (const rule of itemCounters) {
    if (rule.roles && !rule.roles.includes(role)) continue;
    for (const hero of enemies) {
      for (const name of purchases.get(hero) || []) {
        if (rule.keys.includes(items[name])) {
          suggest(rule.item, hero + ' купил ' + name + '. ' + rule.why, rule.goal === goal ? 9 : 7);
        }
      }
    }
  }
  for (const rule of goals[goal] || []) {
    if (rule.roles && !rule.roles.includes(role)) continue;
    if (rule.style === 'spell' && !isCaster && !supports.includes(role)) continue;
    suggest(rule.item, rule.why, 2);
  }
  if (currentPopularity && stageKey) {
    for (const [index, pick] of topItems(currentPopularity, stageKey, 4).entries()) {
      const key = items[pick.name];
      if (bootItems.has(key) && !fitsBoots(pick.name)) continue;
      suggest(pick.name, 'Частая покупка героя на этой стадии по выборке OpenDota.', 3 - index * 0.5);
    }
  }

  const ranked = [...suggestions].map(([item, details]) => {
    const price = purchaseDetails(item, gold);
    const shopItem = itemInfo.get(items[item]);
    const utility = detectionItems.has(item) || shopItem?.qual === 'consumable';
    const stageCost = stage === 'start' ? 650 : stage === 'early' ? 2200 : Infinity;
    const stagePenalty = (shopItem?.cost ?? 0) > stageCost ? 2 : 0;
    return {item, details, price, utility, score: details.score - stagePenalty};
  }).sort((a, b) => b.score - a.score);
  const gear = ranked.filter(entry => !entry.utility);
  const available = gear.find(entry => entry.price.affordable === true && entry.score >= 2);
  if (available) {
    gear.splice(gear.indexOf(available), 1);
    gear.unshift(available);
  }
  for (const [index, entry] of gear.entries()) {
    root.append(recommendationCard(entry, index === 0));
  }
  const utility = ranked.filter(entry => entry.utility);
  if (utility.length) {
    root.append(el('h3', '', 'Расходники по ситуации'));
    for (const entry of utility) {
      root.append(recommendationCard(entry, false));
    }
  }
  if (!ranked.length) root.append(el('p', '', 'Укажи противников, их покупки или цель покупки. Можно добавить статистику героя из OpenDota.'));
  return gear[0]?.item;
}

function fitsBoots(name) {
  const key = items[name];
  const ownedBoots = inventory.map(item => items[item]).filter(item => bootItems.has(item));
  if (!ownedBoots.length) return true;
  const components = itemInfo.get(key)?.components || [];
  return ownedBoots.length === 1 && components.includes(ownedBoots[0]);
}

function replaceComponents(name) {
  const {slots} = purchaseDetails(name, null);
  if (!slots.length) {
    addFromMatch(name);
    return;
  }
  const consumed = new Set(slots);
  const firstSlot = Math.min(...slots);
  inventory = inventory.flatMap((item, index) =>
    index === firstSlot ? [name] : consumed.has(index) ? [] : [item]);
  renderInventory();
  notify('Компоненты заменены: ' + name);
}

function recommendationCard(entry, first) {
  const name = entry.item;
  const reasons = [...entry.details.reasons, ...entry.price.lines];
  const replacesComponents = entry.price.slots.length > 0;
  const card = el('div', first ? 'rec priority' : 'rec');
  const visual = el('div');
  addImage(visual, name);
  const content = el('div');
  if (first) content.append(el('small', '', 'Следующая покупка'));
  content.append(el('h3', '', name));
  for (const reason of reasons) content.append(el('p', '', reason));
  const button = el('button', '', replacesComponents ? 'Заменить компоненты' : 'В инвентарь');
  button.onclick = event => {
    const restoreFocus = event.detail === 0 || document.activeElement === button;
    if (replacesComponents) replaceComponents(name);
    else addFromMatch(name);
    if (restoreFocus && !button.isConnected) {
      const next = $('recommendations').querySelector('.rec button') || $('recommend');
      next.focus({preventScroll: true});
    }
  };
  content.append(button);
  card.append(visual, content);
  return card;
}

let buildRequest = 0;
let predictionRequest = 0;
let matchStatRequest = 0;
function resetAnalysis() {
  buildRequest++;
  predictionRequest++;
  matchStatRequest++;
  $('match-popular').disabled = false;
  $('match-popular-status').textContent = '';
  currentPopularity = null;
  $('popularity').replaceChildren();
  $('predictions').replaceChildren();
  renderPurchases();
  renderCounters();
  saveMatch();
}

function purchaseData(hero) {
  const id = heroIds.get(hero);
  if (!id) return Promise.reject(new Error('Missing hero ID'));
  const cached = popularity.get(id);
  if (cached && cached.expires > Date.now()) return cached.data;
  const entry = {
    expires: Date.now() + 30 * 60 * 1000,
    data: getData('heroes/' + id + '/itemPopularity').catch(error => {
      if (popularity.get(id) === entry) popularity.delete(id);
      throw error;
    })
  };
  popularity.set(id, entry);
  return entry.data;
}

function topItems(data, stage, limit) {
  return Object.entries(data?.[stage] || {})
    .filter(([id, count]) => itemNames.has(id) && count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id, count]) => ({name: itemNames.get(id), count}));
}

async function loadMatchPopularity() {
  const request = ++matchStatRequest;
  const root = $('match-popular-status');
  const trigger = $('match-popular');
  const hero = $('hero').value;
  trigger.disabled = true;
  root.textContent = 'Загружаем покупки для ' + hero + '…';
  try {
    await catalogs;
    if (!heroIds.has(hero) || !itemNames.size) await loadCatalogs();
    const data = await purchaseData(hero);
    if (request !== matchStatRequest) return;
    const hasSample = stages.some(([key]) => topItems(data, key, 1).length);
    currentPopularity = hasSample ? data : null;
    renderCounters();
    root.textContent = hasSample
      ? 'Учтены покупки из общей выборки OpenDota, без фильтра по патчу, позиции или режиму.'
      : 'Для этого героя пока нет данных о покупках.';
  } catch {
    if (request === matchStatRequest) root.textContent = 'Статистика временно недоступна. Ситуативные рекомендации работают.';
  } finally {
    if (request === matchStatRequest) trigger.disabled = false;
  }
}

async function showPopularity() {
  const request = ++buildRequest;
  const root = $('popularity');
  const hero = $('hero').value;
  root.textContent = 'Загружаем покупки для ' + hero + '…';
  try {
    await catalogs;
    if (!heroIds.size || !itemNames.size) await loadCatalogs();
    const data = await purchaseData(hero);
    if (request !== buildRequest) return;
    currentPopularity = data;
    renderCounters();
    root.replaceChildren(el('p', '', 'Покупки в выборке до 100 последних разобранных матчей OpenDota. Общая выборка для всех патчей, позиций и режимов.'));
    const draft = new Set();
    let hasItems = false;
    for (const [stage, label] of stages) {
      const ranked = topItems(data, stage, 4);
      if (!ranked.length) continue;
      hasItems = true;
      root.append(el('h3', '', label));
      const row = el('div', 'catalog');
      for (const {name, count} of ranked) {
        const button = el('button');
        tile(button, name);
        button.append(el('small', '', ' · ' + count));
        button.onclick = () => addFromMatch(name);
        row.append(button);
      }
      if (stage !== stages[0][0]) {
        const candidates = topItems(data, stage, 20).filter(({name}) => {
          const item = itemInfo.get(items[name]);
          return item && item.qual !== 'consumable' && (bootItems.has(items[name]) || item.cost >= 1300);
        });
        for (const {name} of candidates.slice(0, 3)) draft.add(name);
      }
      root.append(row);
    }
    if (!hasItems) root.append(el('p', '', 'Для героя пока нет данных о покупках.'));
    if (draft.size) {
      const button = el('button', 'secondary', 'Заполнить черновик сборки');
      button.onclick = () => {
        const counter = renderCounters();
        const candidates = [...new Set([counter, ...draft])].filter(name => name && !inventory.includes(name));
        const available = 6 - inventory.length;
        let hasBoots = inventory.some(name => bootItems.has(items[name]));
        const compatible = candidates.filter(name => {
          if (!bootItems.has(items[name])) return true;
          if (hasBoots) return false;
          hasBoots = true;
          return true;
        });
        if (!available || !compatible.length) {
          notify(available ? 'Предметы черновика уже в инвентаре.' : 'Все 6 слотов заняты.');
          return;
        }
        compatible.slice(0, available).forEach(addItem);
        notify('Черновик обновлён.');
      };
      root.append(button);
    }
  } catch {
    if (request === buildRequest) root.textContent = 'Статистика недоступна. Повтори загрузку позже.';
  }
}

async function showPredictions() {
  const request = ++predictionRequest;
  const root = $('predictions');
  const enemies = [...new Set(selectedEnemies())].filter(name => name !== $('hero').value);
  if (!enemies.length) {
    root.textContent = 'Выбери хотя бы одного противника.';
    return;
  }
  root.textContent = 'Загружаем статистику…';
  await catalogs;
  if (!heroIds.size || !itemNames.size) await loadCatalogs();
  const results = await Promise.allSettled(enemies.map(purchaseData));
  if (request !== predictionRequest) return;
  root.replaceChildren(el('p', '', 'Это частые покупки из выборки OpenDota. Фактические покупки добавляются вручную.'));
  results.forEach((result, index) => {
    root.append(el('h3', '', enemies[index]));
    const picks = result.status === 'fulfilled' ? [...new Set(
      stages.slice(1).flatMap(([stage]) => topItems(result.value, stage, 2).map(item => item.name))
    )] : [];
    root.append(el('p', '', picks.length ? picks.join(' · ') : 'Статистика недоступна.'));
  });
}

function readLocal(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function writeLocal(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage can be disabled. */ }
}

function matchSnapshot() {
  return {
    hero: $('hero').value,
    mode: $('mode').value,
    role: $('role').value,
    enemies: enemySelects.map(select => select.value),
    purchases: [...purchases].filter(([, names]) => names.size).map(([hero, names]) => [hero, [...names]]),
    stage: $('match-stage').value,
    gold: selectedGold(),
    priority: $('priority').value,
    items: [...inventory]
  };
}

function saveMatch() {
  writeLocal(matchStorage, matchSnapshot());
}

function choose(select, value, allowUnknown = false) {
  if (typeof value !== 'string' || !value) return;
  if (![...select.options].some(option => option.value === value)) {
    if (!allowUnknown) return;
    option(select, value);
  }
  select.value = value;
}

function applyMatch(data) {
  choose($('hero'), data.hero, true);
  choose($('mode'), data.mode);
  choose($('role'), data.role || 'carry');
  $('match-stage').value = 'mid';
  choose($('match-stage'), data.stage);
  $('priority').value = '';
  choose($('priority'), data.priority);
  $('match-gold').value = Number.isInteger(data.gold) && data.gold >= 0 && data.gold <= 99999 ? String(data.gold) : '';
  enemySelects.forEach((select, index) => {
    select.value = '';
    choose(select, Array.isArray(data.enemies) ? data.enemies[index] : '', true);
  });
  purchases.clear();
  if (Array.isArray(data.purchases)) {
    for (const entry of data.purchases) {
      if (Array.isArray(entry) && typeof entry[0] === 'string' && Array.isArray(entry[1])) {
        purchases.set(entry[0], new Set(entry[1].filter(name => typeof name === 'string')));
      }
    }
  }
  inventory = Array.isArray(data.items) ? data.items.filter(item => typeof item === 'string').slice(0, 6) : [];
  updateHero();
  renderInventory();
  resetAnalysis();
  renderHeroGuide();
}

function integrateCatalog(data) {
  const selects = [$('hero'), ...enemySelects];
  for (const entry of Object.values(data.heroes || {})) {
    if (!entry || typeof entry.name !== 'string' || typeof entry.localized_name !== 'string' || !Number.isInteger(entry.id)) continue;
    const key = entry.name.replace(/^npc_dota_hero_/, '');
    const name = Object.keys(heroes).find(candidate => heroes[candidate] === key) || entry.localized_name;
    heroes[name] = key;
    for (const select of selects) {
      if (![...select.options].some(option => option.value === name)) option(select, name);
    }
    heroIds.set(name, entry.id);
    heroInfo.set(name, entry);
  }
  const aliases = new Map(Object.entries(items).map(([name, key]) => [key, name]));
  for (const [key, item] of Object.entries(data.items || {})) {
    if (!item || typeof item.dname !== 'string' || !Number.isInteger(item.id)) continue;
    itemInfo.set(key, item);
    if (!aliases.has(key) && (!Number.isInteger(item.cost) || key.startsWith('recipe_') || (item.cost === 0 && key !== 'ward_observer'))) continue;
    let name = aliases.get(key) || item.dname;
    if (Object.hasOwn(items, name) && items[name] !== key) {
      const upgrade = /^dagon_([2-5])$/.exec(key);
      if (!upgrade) continue;
      name += ' ' + upgrade[1];
    }
    items[name] = key;
    itemNames.set(String(item.id), name);
  }
  $('item-options').replaceChildren();
  for (const name of Object.keys(items).sort()) option($('item-options'), name);
  renderHeroes();
  updateHero();
  renderCatalog();
  renderBuilds();
  renderCounters();
  document.dispatchEvent(new Event('app:catalogs'));
}

let cachedCatalogs = readLocal(catalogStorage) || {};
let catalogRequest;
function loadCatalogs() {
  if (catalogRequest) return catalogRequest;
  catalogRequest = Promise.allSettled([
    getData('constants/heroes'), getData('constants/items'), getData('constants/patch')
  ]).then(([heroResult, itemResult, patchResult]) => {
    const updated = {...cachedCatalogs};
    const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
    const heroData = isRecord(heroResult.value) ? Object.fromEntries(Object.entries(heroResult.value).filter(
      ([, entry]) => isRecord(entry) && typeof entry.name === 'string' &&
        typeof entry.localized_name === 'string' && Number.isInteger(entry.id)
    )) : null;
    const itemData = isRecord(itemResult.value) ? Object.fromEntries(Object.entries(itemResult.value).filter(
      ([key, entry]) => /^\w+$/.test(key) && isRecord(entry) &&
        Number.isInteger(entry.id) && typeof entry.dname === 'string'
    ).map(([key, entry]) => [key, {
      id: entry.id, dname: entry.dname, cost: entry.cost, qual: entry.qual,
      components: Array.isArray(entry.components) ? entry.components.filter(key => typeof key === 'string') : []
    }])) : null;
    const patchName = Array.isArray(patchResult.value) ? patchResult.value.at(-1)?.name : null;
    const hasHeroes = heroData && Object.keys(heroData).length;
    const hasItems = itemData && Object.keys(itemData).length;
    if (hasHeroes) updated.heroes = heroData;
    if (hasItems) updated.items = itemData;
    if (typeof patchName === 'string') updated.patch = patchName;
    if (hasHeroes || hasItems || typeof patchName === 'string') {
      cachedCatalogs = updated;
      integrateCatalog(updated);
      writeLocal(catalogStorage, updated);
    }
    const patch = cachedCatalogs.patch;
    $('data-status').textContent = patch ? 'Патч в справочнике OpenDota: ' + patch : 'Номер патча OpenDota сейчас недоступен.';
    if (!hasHeroes || !hasItems) $('data-status').textContent += ' Используются сохранённые или встроенные справочники.';
  }).finally(() => { catalogRequest = null; });
  return catalogRequest;
}

let heroGuideData;
let guideVersion = 0;
async function renderHeroGuide() {
  const guide = $('hero-guide');
  if (!guide.open) return;
  const root = $('hero-guide-content');
  const version = ++guideVersion;
  const hero = $('hero').value;
  const slug = heroes[hero];
  root.textContent = 'Загружаем справочник…';
  if (!heroGuideData) {
    heroGuideData = Promise.all([getData('constants/hero_abilities'), getData('constants/abilities')]).catch(error => {
      heroGuideData = null;
      throw error;
    });
  }
  try {
    const [grouped, abilities] = await heroGuideData;
    if (version !== guideVersion) return;
    const guideData = grouped['npc_dota_hero_' + slug];
    root.replaceChildren();
    if (!guideData) {
      root.append(el('p', '', 'Для этого героя пока нет данных.'));
      return;
    }
    const attributes = heroInfo.get(hero);
    const attributeLabels = {str: 'Сила', agi: 'Ловкость', int: 'Интеллект', all: 'Универсал'};
    if (attributes) root.append(el('p', '', [
      attributeLabels[attributes.primary_attr], attributes.attack_type === 'Melee' ? 'Ближний бой' : 'Дальний бой',
      attributes.move_speed && 'Скорость ' + attributes.move_speed
    ].filter(Boolean).join(' · ')));
    for (const key of new Set(guideData.abilities || [])) {
      const ability = abilities[key];
      if (!ability?.dname || !ability.desc || !/^\w+$/.test(key)) continue;
      const row = el('details', 'ability-row');
      const title = el('summary');
      img(title, CDN + 'abilities/' + key + '.png', '');
      title.append(el('strong', '', ability.dname));
      row.append(title, el('p', '', ability.desc));
      const formats = [];
      if (ability.cd) formats.push('Перезарядка ' + [].concat(ability.cd).join(' / ') + ' с');
      if (ability.mc) formats.push('Мана ' + [].concat(ability.mc).join(' / '));
      if (formats.length) row.append(el('small', '', formats.join(' · ')));
      root.append(row);
    }
    const talents = (guideData.talents || []).filter(talent => abilities[talent.name]?.dname);
    if (talents.length) {
      const list = el('ul', 'talent-list');
      for (const level of [4, 3, 2, 1]) {
        const names = talents.filter(talent => talent.level === level).map(talent => abilities[talent.name].dname);
        if (names.length) list.append(el('li', '', (level * 5 + 5) + ' · ' + names.join(' / ')));
      }
      root.append(el('h3', '', 'Таланты'), list);
    }
    const link = el('a', '', 'Герой на сайте Dota 2 ↗');
    link.href = 'https://www.dota2.com/hero/' + slug;
    link.rel = 'noopener noreferrer';
    link.target = '_blank';
    root.append(link);
  } catch {
    if (version !== guideVersion) return;
    const retry = el('button', 'secondary', 'Повторить');
    retry.onclick = renderHeroGuide;
    root.replaceChildren(el('p', '', 'Справочник способностей временно недоступен.'), retry);
  }
}

document.querySelectorAll('[data-open]').forEach(button => {
  button.onclick = () => showPage(button.dataset.open);
});
$('hero-search').oninput = renderHeroes;
$('hero').addEventListener('change', resetAnalysis);
$('hero').addEventListener('change', renderHeroGuide);
$('hero-guide').ontoggle = renderHeroGuide;
$('enemies').addEventListener('change', () => {
  predictionRequest++;
  $('predictions').replaceChildren();
  renderPurchases();
  updatePurchaseAdvice();
});
$('role').addEventListener('change', updatePurchaseAdvice);
$('mode').addEventListener('change', updatePurchaseAdvice);
$('recommend').onclick = renderCounters;
document.addEventListener('savebuild', event => {
  Object.assign(event.detail, matchSnapshot(), {enemies: [...new Set(selectedEnemies())]});
});
function updatePurchaseAdvice() {
  renderCounters();
  saveMatch();
}
document.addEventListener('inventorychange', updatePurchaseAdvice);
$('priority').onchange = updatePurchaseAdvice;
$('match-stage').onchange = updatePurchaseAdvice;
$('match-gold').oninput = updatePurchaseAdvice;
$('popular').onclick = showPopularity;
$('match-popular').onclick = loadMatchPopularity;
$('predict').onclick = showPredictions;
$('record-item').onclick = () => {
  const owner = $('enemy-owner').value;
  const name = Object.keys(items).find(candidate => normalName(candidate) === normalName($('enemy-item').value));
  if (!owner || !name) {
    $('match-status').textContent = 'Выбери противника и введи предмет из каталога.';
    return;
  }
  if (!purchases.has(owner)) purchases.set(owner, new Set());
  purchases.get(owner).add(name);
  $('enemy-item').value = '';
  $('match-status').textContent = 'Покупка записана.';
  renderPurchases();
  updatePurchaseAdvice();
};

function confirmAction(message, action) {
  const sdk = window.Telegram?.WebApp;
  if (sdk?.initData && sdk.showConfirm && sdk.isVersionAtLeast?.('6.2')) {
    sdk.showConfirm(message, confirmed => { if (confirmed) action(); });
  } else if (window.confirm(message)) {
    action();
  }
}

document.addEventListener('deletebuild', event => {
  confirmAction('Удалить эту сборку с устройства?', () => {
    const index = builds.indexOf(event.detail);
    if (index < 0) return;
    if (persist(builds.filter((_, current) => current !== index))) {
      renderBuilds();
      notify('Сборка удалена.');
    } else {
      notify('Не удалось удалить сборку.');
    }
  });
});

document.addEventListener('openbuild', event => {
  const load = () => {
    applyMatch(event.detail);
    showPage('build');
    status('Сборка открыта. Сохранение создаст новую запись.');
  };
  if (inventory.length) confirmAction('Открыть сохранённую сборку и заменить текущий черновик?', load);
  else load();
});

$('new-match').onclick = () => {
  confirmAction('Очистить инвентарь, список противников и их покупки для нового матча?', () => {
    applyMatch({role: $('role').value});
    $('enemy-item').value = '';
    $('match-status').textContent = 'Новый матч. Укажи противников.';
  });
};

$('party-form').onsubmit = event => {
  event.preventDefault();
  const details = $('party-note').value.trim();
  const message = 'Ищу пати в Dota 2 · ' + $('party-mode').value + ' · ' + $('party-role').value +
    (details ? '\n' + details : '');
  const share = new URL('https://t.me/share/url');
  share.search = new URLSearchParams({
    url: 'https://juraman2145-cloud.github.io/Dota-build/',
    text: message
  }).toString();
  if (window.Telegram?.WebApp?.initData && window.Telegram.WebApp.openTelegramLink) {
    window.Telegram.WebApp.openTelegramLink(share.href);
  } else {
    window.open(share.href, '_blank', 'noopener,noreferrer');
  }
};

const savedMatch = readLocal(matchStorage);
const bundledGuides = window.DOTA_BUILD_GUIDES;
integrateCatalog({
  heroes: {...bundledGuides?.heroes, ...cachedCatalogs.heroes},
  items: {...bundledGuides?.items, ...cachedCatalogs.items}
});
if (savedMatch) applyMatch(savedMatch);
renderHeroes();
renderPurchases();
$('data-status').textContent = 'Загружаем справочники OpenDota…';
const catalogs = loadCatalogs();
const telegram = window.Telegram?.WebApp;
telegram?.ready?.();
telegram?.expand?.();
telegram?.BackButton?.onClick?.(() => showPage(pageHistory.pop() || 'home', false));
