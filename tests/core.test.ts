import assert from 'node:assert/strict';
import test from 'node:test';
import {
  beginPlayFromTitle,
  clampDt,
  countByKind,
  createInitialState,
  enterFreeRoam,
  findNearestActiveTarget,
  startNewDay,
  stepGame,
  switchMode,
  toSaveData,
} from '../src/core/state.ts';
import { angularDistance, dot, len, stepOnSphere } from '../src/core/sphere.ts';
import {
  createDefaultSave,
  loadSaveData,
  persistSaveData,
  type StorageLike,
} from '../src/core/storage.ts';

function memoryStorage(seed?: Record<string, string>): StorageLike {
  const map = new Map<string, string>(Object.entries(seed ?? {}));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

test('clampDt bounds invalid and oversized deltas', () => {
  assert.equal(clampDt(-1), 0);
  assert.equal(clampDt(Number.NaN), 0);
  assert.equal(clampDt(0.016), 0.016);
  assert.equal(clampDt(2.5), 0.05);
});

test('sphere parallel transport stays unit orthonormal across the north pole', () => {
  let up = { x: 0, y: 0.99, z: 0.141 };
  let forward = { x: 0, y: -0.141, z: 0.99 };
  for (let i = 0; i < 80; i++) {
    const next = stepOnSphere(up, forward, 0.5, 0.02, 0.05);
    up = next.up;
    forward = next.forward;
    assert.ok(Math.abs(len(up) - 1) < 1e-5);
    assert.ok(Math.abs(len(forward) - 1) < 1e-5);
    assert.ok(Math.abs(dot(up, forward)) < 1e-5);
  }
});

test('localStorage save/load persists progress and recovers from corrupt JSON', () => {
  const store = memoryStorage();
  const base = createDefaultSave();
  assert.equal(persistSaveData(store, { ...base, daysCleared: 3, bestTimeSec: 94.5, muted: true, lastMode: 'carpet' }), true);

  const loaded = loadSaveData(store);
  assert.equal(loaded.daysCleared, 3);
  assert.equal(loaded.bestTimeSec, 94.5);
  assert.equal(loaded.muted, true);
  assert.equal(loaded.lastMode, 'carpet');

  const broken = memoryStorage({ 'clear-sky:v1': '{not-json' });
  assert.deepEqual(loadSaveData(broken), createDefaultSave());
});

test('generated day contains all 4 calming target groups totaling 18', () => {
  const state = createInitialState(createDefaultSave());
  assert.equal(state.targets.length, 18);
  assert.equal(countByKind(state.targets, 'storm').total, 6);
  assert.equal(countByKind(state.targets, 'ring').total, 5);
  assert.equal(countByKind(state.targets, 'lantern').total, 4);
  assert.equal(countByKind(state.targets, 'wisp').total, 3);
});

test('Exhale pulse clears nearby storm cloud and lowers fog without game over', () => {
  let state = beginPlayFromTitle(createInitialState(createDefaultSave()));
  const storm = state.targets.find((t) => t.kind === 'storm')!;
  state = {
    ...state,
    playerUp: storm.dir,
    fogIntensity: 0.55,
  };
  const res = stepGame(state, { forward: 0, turn: 0, pulsePressed: true, modeSwitch: null }, 0.016);
  const updatedStorm = res.state.targets.find((t) => t.id === storm.id)!;
  assert.equal(updatedStorm.cleared, true);
  assert.ok(res.state.fogIntensity < 0.1);
  assert.equal(res.state.phase, 'playing');
  assert.ok(res.events.some((e) => e.type === 'pulse' && e.clearedCount >= 1));
});

test('switching modes smoothly changes target cruising altitude and emits event', () => {
  const state = beginPlayFromTitle(createInitialState(createDefaultSave()));
  const res = stepGame(state, { forward: 0, turn: 0, pulsePressed: false, modeSwitch: 'carpet' }, 0.05);
  assert.equal(res.state.mode, 'carpet');
  assert.ok(res.events.some((e) => e.type === 'modeChanged' && e.mode === 'carpet'));
  assert.ok(res.state.playerAltitude > state.playerAltitude);
  assert.equal(switchMode(res.state, 'boat').mode, 'boat');
});

test('clearing final target completes day, records best time locally, and supports freeroam / new day', () => {
  let state = beginPlayFromTitle(createInitialState(createDefaultSave()));
  const almostDone = state.targets.map((t, i) => (i === 0 ? t : { ...t, cleared: true }));
  const last = almostDone[0];
  state = {
    ...state,
    elapsed: 42,
    targets: almostDone,
    playerUp: last.dir,
  };
  const res = stepGame(state, { forward: 0, turn: 0, pulsePressed: true, modeSwitch: null }, 0.02);
  assert.equal(res.state.phase, 'cleared');
  assert.equal(res.state.clarity, 1);
  assert.equal(res.state.daysCleared, 1);
  assert.equal(res.state.newBestThisRun, true);
  assert.ok(res.state.bestTimeSec !== null && res.state.bestTimeSec >= 42);
  assert.equal(toSaveData(res.state).daysCleared, 1);
  assert.equal(findNearestActiveTarget(res.state), null);

  const roam = enterFreeRoam(res.state);
  assert.equal(roam.phase, 'freeroam');
  const nextDay = startNewDay(roam);
  assert.equal(nextDay.phase, 'playing');
  assert.equal(nextDay.seed, state.seed + 1);
  assert.equal(nextDay.clarity, 0);
  assert.ok(angularDistance(nextDay.playerUp, nextDay.targets[0].dir) >= 0);
});
