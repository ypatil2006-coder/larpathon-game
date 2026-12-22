import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultProfile, loadProfile, saveProfile } from '../src/core/profile.ts';
import type { StorageLike } from '../src/core/storage.ts';

function memoryStorage(seed?: Record<string, string>): StorageLike {
  const map = new Map<string, string>(Object.entries(seed ?? {}));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

test('profile persists name, selectedMode, freeplay, and vehicle levels locally', () => {
  const store = memoryStorage();
  const base = createDefaultProfile();
  saveProfile({ ...base, name: 'Night Tea', selectedMode: 'carpet', freeplay: true, levels: { biplane: 3, carpet: 2, boat: 1 } }, store);

  const loaded = loadProfile(store);
  assert.equal(loaded.name, 'Night Tea');
  assert.equal(loaded.selectedMode, 'carpet');
  assert.equal(loaded.freeplay, true);
  assert.equal(loaded.levels.biplane, 3);
  assert.equal(loaded.levels.carpet, 2);
  assert.equal(loaded.recentEntries.length, 5);
});

test('profile recovers gracefully from corrupt localStorage JSON', () => {
  const broken = memoryStorage({ 'clear-sky:profile:v1': '{broken' });
  const loaded = loadProfile(broken);
  assert.ok(loaded.name.length > 0);
  assert.equal(loaded.selectedMode, 'biplane');
  assert.equal(loaded.freeplay, false);
});
