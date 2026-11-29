import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const directory = new URL('../data/', import.meta.url);
const context = {window: {}};
vm.runInNewContext(await readFile(new URL('current-guides.js', directory), 'utf8'), context);
const {heroes, builds, items, stats, patch} = context.window.DOTA_BUILD_GUIDES;
const stages = ['start', 'early', 'mid', 'late'];
const roles = new Set(['carry', 'mid', 'offlane', 'soft', 'hard']);

test('the snapshot covers the full bundled hero roster with usable staged equipment', () => {
  assert.match(patch, /^\d+\.\d+[a-z]?$/);
  assert.equal(Object.keys(heroes).length, 127);
  assert.deepEqual(Object.keys(builds), Object.keys(heroes));
  assert.equal(heroes[145].localized_name, 'Kez');
  assert.equal(heroes[155].localized_name, 'Largo');
  for (const variants of Object.values(builds)) {
    assert.ok(variants.length);
    assert.equal(new Set(variants.map(variant => variant.role)).size, variants.length);
    for (const variant of variants) {
      assert.ok(roles.has(variant.role));
      for (const stage of stages) {
        assert.ok(variant[stage].length >= 2);
        for (const key of variant[stage]) assert.ok(items[key]?.dname, key);
      }
      assert.ok(variant.start.reduce((sum, key) => sum + items[key].cost, 0) <= 600);
    }
  }
});

test('the supplemental sample separates modes and only shows sufficiently observed items', () => {
  for (const [hero, modes] of Object.entries(stats)) {
    assert.ok(heroes[hero]);
    for (const [mode, cohort] of Object.entries(modes)) {
      assert.ok(['ranked', 'turbo'].includes(mode));
      assert.ok(cohort.count >= 6);
      assert.ok(cohort.items.length >= 1 && cohort.items.length <= 5);
      for (const [key, count] of cohort.items) assert.ok(items[key] && count >= 2 && count <= cohort.count);
    }
  }
});
