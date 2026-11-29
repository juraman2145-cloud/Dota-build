(() => {
  'use strict';

  const root = $('draft-root');
  if (!root) return;
  const storageKey = '.build.draft.v1';
  const positionProfiles = {
    carry: ['Carry'],
    mid: ['Nuker', 'Carry', 'Escape'],
    offlane: ['Initiator', 'Durable', 'Disabler'],
    soft: ['Support', 'Disabler', 'Initiator'],
    hard: ['Support', 'Disabler']
  };
  const teamNeeds = new Map([
    ['Initiator', 'инициацию'], ['Disabler', 'контроль'], ['Pusher', 'давление на строения']
  ]);
  const sampleCache = new Map();
  let generation = 0;
  const saved = readLocal(storageKey);
  const allies = new Set(Array.isArray(saved?.allies) ? saved.allies.slice(0, 4) : []);
  const enemies = new Set(Array.isArray(saved?.enemies) ? saved.enemies.slice(0, 5) : []);

  const intro = el('p', '', 'Укажи известных героев. Подбор учитывает позицию, возможности союзников и результаты против выбранных врагов.');
  const grid = el('div', 'field-grid');
  const position = el('select');
  position.id = 'draft-role';
  for (const item of $('role').options) option(position, item.text, item.value);
  position.value = Object.hasOwn(roles, saved?.role) ? saved.role : $('role').value;
  const positionLabel = el('label', '', 'Твоя позиция');
  positionLabel.append(position);
  const side = el('select');
  side.id = 'draft-side';
  option(side, 'Враги', 'enemies');
  option(side, 'Союзники', 'allies');
  const sideLabel = el('label', '', 'Кого добавить');
  sideLabel.append(side);
  grid.append(positionLabel, sideLabel);

  const search = el('input');
  search.id = 'draft-search';
  search.placeholder = 'Начни вводить имя героя';
  search.autocomplete = 'off';
  const searchLabel = el('label', 'field', 'Поиск героя');
  searchLabel.append(search);
  const suggestions = el('div', 'draft-options');
  suggestions.id = 'draft-options';
  const selections = el('div');
  const loadMatch = el('button', 'secondary', 'Взять противников из матча');
  const submit = el('button', '', 'Найти подходящих героев');
  submit.id = 'draft-submit';
  const results = el('div', 'draft-results');
  results.id = 'draft-results';
  results.setAttribute('aria-live', 'polite');
  root.append(intro, grid, searchLabel, suggestions, selections, loadMatch, submit, results);

  function changed() {
    generation++;
    results.replaceChildren();
    submit.disabled = false;
    writeLocal(storageKey, {role: position.value, allies: [...allies], enemies: [...enemies]});
    renderSelections();
    renderOptions();
  }

  function renderSelections() {
    selections.replaceChildren();
    for (const [group, title, size] of [[allies, 'Союзники', 4], [enemies, 'Враги', 5]]) {
      const chips = el('div', 'enemy-items');
      for (const name of group) {
        const remove = el('button', 'secondary', name + ' ×');
        remove.setAttribute('aria-label', 'Убрать ' + name + ' из списка «' + title + '»');
        remove.onclick = () => { group.delete(name); changed(); };
        chips.append(remove);
      }
      selections.append(el('h3', '', title + ' · ' + group.size + '/' + size), chips);
    }
  }

  function renderOptions() {
    suggestions.replaceChildren();
    const query = search.value.trim().toLowerCase();
    if (!query) return;
    const group = side.value === 'allies' ? allies : enemies;
    if (group.size >= (side.value === 'allies' ? 4 : 5)) {
      suggestions.append(el('p', '', 'Все слоты этой команды заняты.'));
      return;
    }
    const available = Object.keys(heroes).filter(name => name.toLowerCase().includes(query) && !allies.has(name) && !enemies.has(name)).sort().slice(0, 8);
    for (const name of available) {
      const add = el('button', 'secondary', name);
      add.onclick = () => {
        group.add(name);
        search.value = '';
        changed();
        search.focus();
      };
      suggestions.append(add);
    }
    if (!available.length) suggestions.append(el('p', '', 'Подходящих героев нет.'));
  }

  function matchup(name) {
    const id = heroIds.get(name);
    if (!id) return Promise.resolve([]);
    if (!sampleCache.has(id)) {
      sampleCache.set(id, getData('heroes/' + id + '/matchups').catch(error => {
        sampleCache.delete(id);
        throw error;
      }));
    }
    return sampleCache.get(id);
  }

  function rate(name, samples, needs) {
    const traits = heroInfo.get(name)?.roles || [];
    const fit = positionProfiles[position.value].filter(trait => traits.includes(trait));
    const covers = needs.filter(trait => traits.includes(trait)).map(trait => teamNeeds.get(trait));
    const references = [];
    for (const [enemy, rows] of samples) {
      const entry = rows.get(heroIds.get(name));
      const count = entry?.games_played || 0;
      if (count < 25 || !Number.isFinite(entry.wins)) continue;
      const winRate = 100 * (count - entry.wins) / count;
      references.push({enemy, winRate, count, effect: (winRate - 50) * count / (count + 80)});
    }
    const totalEffect = references.reduce((sum, ref) => sum + ref.effect, 0) / Math.max(1, samples.size);
    return {name, fit, covers, references, score: totalEffect + fit.length * 1.5 + covers.length};
  }

  function renderPick(pick) {
    const card = el('div', 'rec');
    const visual = el('div');
    img(visual, CDN + 'heroes/' + heroes[pick.name] + '.png', '');
    const body = el('div');
    body.append(el('h3', '', pick.name));
    if (pick.fit.length) body.append(el('p', '', 'Роли героя подходят на позицию «' + roles[position.value] + '».'));
    if (pick.covers.length) body.append(el('p', '', 'Добавит команде ' + pick.covers.join(', ') + '.'));
    const format = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 1});
    for (const sample of pick.references) {
      body.append(el('p', '', 'Против ' + sample.enemy + ' · ' + format.format(sample.winRate) + '% побед · ' + sample.count + ' матчей.'));
    }
    const use = el('button', '', 'Выбрать для сборки');
    use.onclick = () => {
      choose($('hero'), pick.name);
      $('hero').dispatchEvent(new Event('change'));
      $('role').value = position.value;
      $('role').dispatchEvent(new Event('change'));
      enemySelects.forEach((select, index) => { select.value = [...enemies][index] || ''; });
      $('enemies').dispatchEvent(new Event('change', {bubbles: true}));
      showPage('match');
    };
    body.append(use);
    card.append(visual, body);
    return card;
  }

  async function suggest() {
    const version = ++generation;
    submit.disabled = true;
    results.textContent = 'Подбираем героев…';
    try {
      await catalogs;
      if (version !== generation) return;
      if (!heroInfo.size) await loadCatalogs();
      if (version !== generation) return;
      const roster = [...enemies];
      const matches = await Promise.allSettled(roster.map(matchup));
      if (version !== generation) return;
      const samples = new Map();
      matches.forEach((result, index) => {
        if (result.status === 'fulfilled' && Array.isArray(result.value) && result.value.length) {
          samples.set(roster[index], new Map(result.value.map(row => [row.hero_id, row])));
        }
      });
      const teamTraits = new Set([...allies].flatMap(name => heroInfo.get(name)?.roles || []));
      const needs = allies.size ? [...teamNeeds.keys()].filter(trait => !teamTraits.has(trait)) : [];
      const ranked = Object.keys(heroes).filter(name => !allies.has(name) && !enemies.has(name))
        .map(name => rate(name, samples, needs));
      const roleMatches = ranked.filter(pick => pick.fit.length);
      const options = roleMatches.length ? roleMatches : ranked.filter(pick => pick.references.length);
      const picks = options.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
        .slice(0, 6);
      results.replaceChildren();
      if (!picks.length) {
        results.append(el('p', '', 'Данные о ролях и противостояниях пока недоступны. Повтори запрос позже.'));
        return;
      }
      results.append(el('p', '', samples.size
        ? 'OpenDota: матчи без фильтра по патчу, позиции или режиму. Пары с выборкой меньше 25 матчей не учитываются.'
        : roster.length ? 'Статистика по выбранным врагам недоступна. Подбор опирается на роли и возможности героев.'
        : 'Подбор по ролям и возможностям героев. Добавь врагов, чтобы учесть очные встречи.'));
      if (!roleMatches.length) results.append(el('p', '', 'Данных о выбранной позиции нет. Показаны варианты по очным встречам.'));
      results.append(...picks.map(renderPick));
    } catch {
      if (version === generation) results.textContent = 'Подбор временно недоступен. Повтори запрос позже.';
    } finally {
      if (version === generation) submit.disabled = false;
    }
  }

  position.onchange = changed;
  side.onchange = renderOptions;
  search.oninput = renderOptions;
  loadMatch.onclick = () => {
    enemies.clear();
    for (const name of selectedEnemies()) {
      if (name !== $('hero').value && !allies.has(name)) enemies.add(name);
    }
    changed();
  };
  submit.onclick = suggest;
  document.addEventListener('app:catalogs', renderOptions);
  renderSelections();
})();
