import assert from 'node:assert/strict';
import test from 'node:test';
import { clampDt, createInitialState, startGame, stepGameState, toggleMute } from '../src/core/state.ts';

test('clampDt bounds invalid and oversized deltas', () => {
  assert.equal(clampDt(-1), 0);
  assert.equal(clampDt(Number.NaN), 0);
  assert.equal(clampDt(0.016), 0.016);
  assert.equal(clampDt(2.5), 0.05);
});

test('stepGameState advances elapsed only while playing', () => {
  const initial = createInitialState();
  assert.equal(stepGameState(initial, 0.02).elapsed, 0);

  const playing = startGame(initial);
  const next = stepGameState(playing, 0.02);
  assert.ok(Math.abs(next.elapsed - 0.02) < 1e-9);
});

test('toggleMute flips state and persists across restart', () => {
  const muted = toggleMute(createInitialState());
  assert.equal(muted.muted, true);
  assert.equal(startGame(muted).muted, true);
});
