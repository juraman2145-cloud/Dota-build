(() => {
  'use strict';

  const data = window.DOTA_BUILD_GUIDES;
  const root = $('current-guide');
  if (!data || !root) return;

  const stageGroups = [
    ['start', 'Старт'],
    ['early', 'Линия и первые предметы'],
    ['mid', 'Средняя игра'],
    ['late', 'Поздняя игра']
  ];
  const roleNames = {
    carry: '1 · Керри', mid: '2 · Мид', offlane: '3 · Оффлейн',
    soft: '4 · Саппорт', hard: '5 · Полный саппорт'
  };
  const selectedRoles = new Map();
  const permanentUpgrades = new Set(['aghanims_shard', 'ultimate_scepter_2']);
  const roleSelect = $('guide-role');
  const stageRoot = $('guide-stages');
  const statRoot = $('guide-current-stats');
  const coverage = $('guide-coverage');
  const patchLink = el('a', '', 'Патч ' + data.patch);
  patchLink.href = 'https://www.dota2.com/patches/' + encodeURIComponent(data.patch);
  patchLink.target = '_blank';
  patchLink.rel = 'noopener noreferrer';
  const snapshotDate = new Intl.DateTimeFormat('ru-RU', {timeZone: 'UTC', day: 'numeric', month: 'short'}).format(new Date(data.updatedAt));
  const updated = el('time', '', snapshotDate);
  updated.dateTime = data.updatedAt;
  $('guide-source').append('Рекомендации .build · ', patchLink, ' · ', updated);
  coverage.textContent = 'Готовые сборки для ' + Object.keys(data.builds).length + ' героев · ' + data.patch;

  function heroId() {
    const key = heroes[$('hero').value];
    return heroIds.get($('hero').value) ||
      Object.values(data.heroes).find(hero => hero.name === 'npc_dota_hero_' + key)?.id;
  }

  function labelFor(key) {
    return Object.keys(items).find(name => items[name] === key) || data.items[key]?.dname || key;
  }

  function addGuideItem(key) {
    const name = labelFor(key);
    if (inventory.length >= 6) {
      notify('Все 6 слотов заняты.');
      return;
    }
    addItem(name);
    notify('Добавлен: ' + name);
  }

  function itemTile(key, suffix) {
    const name = labelFor(key);
    const button = el('button', 'current-guide-item');
    img(button, CDN + 'items/' + key + '.png', '');
    button.append(el('span', '', name));
    if (suffix) button.append(el('small', '', suffix));
    button.type = 'button';
    button.setAttribute('aria-label', 'Добавить ' + name + ' в инвентарь');
    button.onclick = () => addGuideItem(key);
    return button;
  }

  function renderStats(id) {
    statRoot.replaceChildren();
    const turbo = $('mode').value === 'Turbo';
    const group = data.stats[id]?.[turbo ? 'turbo' : 'ranked'];
    if (!group) return;
    const details = el('details', 'guide-card');
    details.append(
      el('summary', '', 'Частые покупки в ' + (turbo ? 'Turbo' : 'рейтинге')),
      el('p', '', 'OpenDota · ' + data.patch + ' · выборка ' + group.count + ' матчей героя, все позиции.')
    );
    const grid = el('div', 'current-guide-grid');
    for (const [key, count] of group.items) grid.append(itemTile(key, count + '/' + group.count));
    details.append(grid);
    statRoot.append(details);
  }

  function render(keepRole = true) {
    const id = heroId();
    const guides = data.builds[id];
    const apply = $('guide-apply');
    root.hidden = !guides;
    if (!guides) return;
    const pinned = selectedRoles.get(id);
    const chosen = guides.find(entry => entry.role === (keepRole && pinned || $('role').value)) || guides[0];
    roleSelect.replaceChildren();
    for (const entry of guides) option(roleSelect, roleNames[entry.role], entry.role);
    roleSelect.value = chosen.role;
    stageRoot.replaceChildren();
    for (const [stage, heading] of stageGroups) {
      const group = el('div', 'current-guide-stage');
      group.dataset.guideStage = stage;
      const tiles = el('div', 'current-guide-grid');
      tiles.append(...chosen[stage].map(key => itemTile(key)));
      group.append(el('h4', '', heading), tiles);
      stageRoot.append(group);
    }
    $('guide-mode-note').textContent = $('mode').value === 'Turbo'
      ? 'Порядок для обычного матча. В Turbo предметы обычно покупают раньше.'
      : 'Покупай по порядку или выбери отдельный предмет для своего инвентаря.';
    apply.onclick = () => applyGuide(chosen);
    renderStats(id);
  }

  function applyGuide(guide) {
    const available = 6 - inventory.length;
    if (available <= 0) return notify('В инвентаре нет свободных слотов.');
    const owned = new Set(inventory.map(name => items[name]).filter(Boolean));
    const progression = [...guide.early.filter(key => bootItems.has(key) || data.items[key].cost >= 1600), ...guide.mid, ...guide.late];
    const equipment = progression.filter((key, index) => bootItems.has(key) ||
      !progression.slice(index + 1).some(upgrade => data.items[upgrade].components?.includes(key)));
    const tiers = [...new Set(equipment)];
    const candidates = new Set();
    let hasBoots = [...owned].some(key => bootItems.has(key));
    for (const key of tiers) {
      if (candidates.size === available) break;
      if (owned.has(key) || alreadyOwned(labelFor(key)) || data.items[key].qual === 'consumable' || permanentUpgrades.has(key)) continue;
      if (bootItems.has(key)) {
        if (hasBoots) continue;
        hasBoots = true;
      }
      candidates.add(key);
    }
    if (!candidates.size) return notify('Подходящие предметы уже есть в инвентаре.');
    if ($('role').value !== guide.role) {
      $('role').value = guide.role;
      $('role').dispatchEvent(new Event('change'));
    }
    for (const key of candidates) addItem(labelFor(key));
    notify('Добавлено из сборки: ' + candidates.size + '.');
  }

  roleSelect.addEventListener('change', () => {
    selectedRoles.set(heroId(), roleSelect.value);
    render();
    roleSelect.focus({preventScroll: true});
  });
  $('hero').addEventListener('change', () => render());
  $('role').addEventListener('change', () => {
    selectedRoles.delete(heroId());
    render(false);
  });
  $('mode').addEventListener('change', () => render());
  document.addEventListener('app:catalogs', () => render());
  document.addEventListener('app:page', event => {
    if (event.detail === 'build') render();
  });
  render();
})();
