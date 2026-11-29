import {readFile, writeFile} from 'node:fs/promises';

const guideDirectory = new URL('../data/', import.meta.url);
const valve = 'https://www.dota2.com/datafeed/';
const openDota = 'https://api.opendota.com/api/';
const starterPresets = {
  melee: ['quelling_blade', 'tango', 'circlet', 'branches', 'branches', 'faerie_fire'],
  ranged: ['tango', 'circlet', 'slippers', 'branches', 'branches', 'faerie_fire'],
  mid: ['tango', 'circlet', 'branches', 'branches', 'faerie_fire'],
  offlane: ['quelling_blade', 'tango', 'magic_stick', 'branches', 'branches', 'branches'],
  support: ['tango', 'blood_grenade', 'ward_sentry', 'branches', 'branches', 'faerie_fire'],
  roam: ['tango', 'wind_lace', 'blood_grenade', 'ward_sentry', 'branches']
};
const roles = new Set(['carry', 'mid', 'offlane', 'soft', 'hard']);
const modes = new Map([[22, 'ranked'], [23, 'turbo']]);
const minimumSample = 6;

async function fetchJson(url) {
  const response = await fetch(url, {signal: AbortSignal.timeout(25000)});
  if (!response.ok) throw new Error('HTTP ' + response.status + ' from ' + new URL(url).hostname);
  return response.json();
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

function summaries(matches, roster, shopItems, after) {
  const summaries = new Map();
  const seen = new Set();
  for (const match of matches) {
    const group = modes.get(match.game_mode);
    if (!group || !Number.isInteger(match.start_time) || match.start_time < after ||
        !Number.isSafeInteger(match.match_id) || seen.has(match.match_id) ||
        (group === 'ranked' && match.lobby_type !== 7)) continue;
    seen.add(match.match_id);
    for (const player of match.players || []) {
      if (!roster[player.hero_id] || !Array.isArray(player.purchase_log)) continue;
      const id = String(player.hero_id);
      const key = group + ':' + id;
      const entry = summaries.get(key) || {count: 0, items: new Map()};
      const purchased = new Set();
      for (const event of player.purchase_log) {
        const item = shopItems[event?.key];
        if (!item || item.cost < 1200 || item.qual === 'consumable' || !Number.isFinite(event.time) || event.time < 1 || purchased.has(event.key)) continue;
        purchased.add(event.key);
        entry.items.set(event.key, (entry.items.get(event.key) || 0) + 1);
      }
      entry.count++;
      summaries.set(key, entry);
    }
  }
  const output = {};
  for (const [key, entry] of summaries) {
    if (entry.count < minimumSample || !entry.items.size) continue;
    const [group, hero] = key.split(':');
    output[hero] ||= {};
    output[hero][group] = {
      count: entry.count,
      items: [...entry.items].filter(([, count]) => count >= 2)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en')).slice(0, 5)
    };
    if (!output[hero][group].items.length) delete output[hero][group];
  }
  return output;
}

const [sourceA, sourceB, valveHeroes, valveItems, valvePatches, dotaHeroes, dotaItems, matches] = await Promise.all([
  readJson(new URL('./guides-a.json', guideDirectory)),
  readJson(new URL('./guides-b.json', guideDirectory)),
  fetchJson(valve + 'herolist?language=english'),
  fetchJson(valve + 'itemlist?language=english'),
  fetchJson(valve + 'patchnoteslist?language=english'),
  fetchJson(openDota + 'constants/heroes'),
  fetchJson(openDota + 'constants/items'),
  process.argv[2] ? readJson(process.argv[2]) : Promise.resolve([])
]);

// A new Valve patch requires reviewing the authored guides before changing both values.
const patch = '7.42a';
const patchCutoff = 1795563544;
if (valvePatches.patches?.at(-1)?.patch_number !== patch) {
  throw new Error('Valve has released another patch. Review the guides before regenerating the snapshot.');
}

const heroes = Object.fromEntries(valveHeroes.result.data.heroes.map(hero => {
  const metadata = dotaHeroes[hero.id];
  return [hero.id, {
    id: hero.id, name: hero.name, localized_name: hero.name_loc,
    roles: metadata?.roles || [], primary_attr: metadata?.primary_attr,
    attack_type: metadata?.attack_type, move_speed: metadata?.move_speed
  }];
}));
const valveShop = new Set(valveItems.result.data.itemabilities.filter(item =>
  !item.is_innate && item.neutral_item_tier < 0 && !item.name.startsWith('item_recipe_')
).map(item => item.name.replace(/^item_/, '')));
const shopItems = Object.fromEntries(Object.entries(dotaItems).filter(([key, item]) =>
  valveShop.has(key) && typeof item.dname === 'string' && Number.isFinite(item.cost) && Number.isInteger(item.id) &&
  !/^(necronomicon(?:_\d+)?|diffusal_blade_2)$/.test(key)
).map(([key, item]) => [key, {
  id: item.id, dname: item.dname, cost: item.cost, qual: item.qual, components: item.components
}]));

const builds = {};
const selectedItems = new Set();
for (const [hero, role, presetName, early, mid, late] of [...sourceA, ...sourceB]) {
  const start = starterPresets[presetName];
  if (!heroes[hero] || !roles.has(role) || !start || builds[hero]?.some(entry => entry.role === role)) {
    throw new Error('Invalid or duplicate build ' + hero + '/' + role);
  }
  if ([early, mid, late].some(items => !Array.isArray(items) || items.length < 2 || items.length > 4 || new Set(items).size !== items.length)) {
    throw new Error('Invalid equipment progression ' + hero + '/' + role);
  }
  for (const key of [...start, ...early, ...mid, ...late]) {
    if (!shopItems[key]) throw new Error('Unknown shop item ' + key + ' in ' + hero + '/' + role);
    selectedItems.add(key);
  }
  if (start.reduce((cost, key) => cost + shopItems[key].cost, 0) > 600) {
    throw new Error('Starting loadout exceeds 600 gold: ' + presetName);
  }
  (builds[hero] ||= []).push({role, start, early, mid, late});
}
const missing = Object.values(heroes).filter(hero => !builds[hero.id]);
if (missing.length) throw new Error('Missing heroes: ' + missing.map(hero => hero.localized_name).join(', '));

const stats = summaries(matches, heroes, shopItems, patchCutoff);
for (const modeGroups of Object.values(stats)) {
  for (const group of Object.values(modeGroups)) for (const [key] of group.items) selectedItems.add(key);
}
for (const key of [...selectedItems]) {
  for (const component of shopItems[key].components || []) if (shopItems[component]) selectedItems.add(component);
}
const items = Object.fromEntries([...selectedItems].sort().flatMap(key => {
  const recipeKey = 'recipe_' + key;
  const recipe = dotaItems[recipeKey];
  const entries = [[key, shopItems[key]]];
  if (Number.isInteger(recipe?.id) && recipe.cost > 0 && recipe.dname) {
    entries.push([recipeKey, {id: recipe.id, dname: recipe.dname, cost: recipe.cost}]);
  }
  return entries;
}));
const snapshot = {patch, updatedAt: new Date().toISOString().slice(0, 10), heroes, items, builds, stats};
await writeFile(new URL('./current-guides.js', guideDirectory), '/* Generated by tools/publish-guide-snapshot.mjs */\nwindow.DOTA_BUILD_GUIDES = ' + JSON.stringify(snapshot) + ';\n');
console.log(Object.keys(heroes).length + ' heroes, ' + Object.values(builds).flat().length + ' builds, ' +
  [...Object.values(stats)].reduce((sum, groups) => sum + Object.keys(groups).length, 0) + ' match cohorts');
