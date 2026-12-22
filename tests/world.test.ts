import assert from 'node:assert/strict';
import test from 'node:test';
import { angularDistance, len } from '../src/core/sphere.ts';
import { COUNTS, GLOBE_RADIUS, RATIOS, SIZES } from '../src/world/ratios.ts';
import {
  generateCheckpointRoute,
  GUIDE_STEP_MAX_RAD,
  maxChainGap,
} from '../src/world/routes.ts';
import { generateWorldData, sampleSurfaceRadius, STATIC_WORLD_SEED } from '../src/world/terrain.ts';

test('world proportions follow documented ratios relative to GLOBE_RADIUS', () => {
  assert.equal(GLOBE_RADIUS, 60);
  assert.ok(Math.abs(SIZES.biplaneWingspan / GLOBE_RADIUS - RATIOS.biplaneWingspan) < 1e-6);
  assert.ok(Math.abs(SIZES.boatLength / GLOBE_RADIUS - RATIOS.boatLength) < 1e-6);
  assert.ok(Math.abs(SIZES.carpetLength / GLOBE_RADIUS - RATIOS.carpetLength) < 1e-6);
  assert.ok(SIZES.volcanoHeight > SIZES.hillMaxHeight * 1.5);
});

test('static world is deterministic and hits target ocean/land ratio', () => {
  const a = generateWorldData(STATIC_WORLD_SEED);
  const b = generateWorldData(STATIC_WORLD_SEED);
  assert.equal(a.landRatio, b.landRatio);
  assert.deepEqual(a.volcanoDir, b.volcanoDir);
  assert.ok(a.landRatio >= 0.35 && a.landRatio <= 0.58, `landRatio=${a.landRatio}`);
  assert.equal(a.villages.length, COUNTS.villages);
  assert.equal(a.balloons.length, COUNTS.balloons);
  assert.equal(a.planetoids.length, COUNTS.planetoids);
  assert.ok(a.pines.length >= 600);
  assert.ok(a.palms.length >= 50);
  assert.ok(a.bushes.length >= 120);
});

test('all terrain props and landmarks are planted on land and volcano is highest peak', () => {
  const w = generateWorldData(STATIC_WORLD_SEED);
  const volcanoTop = sampleSurfaceRadius(w.volcanoDir, w.noiseOffsets, w.seaLevelThreshold, w.volcanoDir);
  assert.ok(volcanoTop > GLOBE_RADIUS + SIZES.volcanoHeight * 0.6);

  for (const p of w.pines) {
    assert.ok(Math.abs(len(p.dir) - 1) < 1e-5);
    assert.ok(p.radius > GLOBE_RADIUS);
    assert.ok(angularDistance(p.dir, w.volcanoDir) >= RATIOS.volcanoRadiusAngle);
  }
  for (const v of w.villages) {
    assert.ok(v.houses.length >= 4);
    for (const h of v.houses) assert.ok(h.radius > GLOBE_RADIUS);
  }
  for (const palm of w.palms) assert.ok(palm.radius > GLOBE_RADIUS);
});

test('checkpoint routes randomize per run and stay tightly chained to guide the player', () => {
  const world = generateWorldData(STATIC_WORLD_SEED);
  const r1 = generateCheckpointRoute(world, 1);
  const r2 = generateCheckpointRoute(world, 2);

  assert.equal(r1.rings.length, 6);
  assert.equal(r1.lanterns.length, 5);
  assert.equal(r1.wisps.length, 5);

  // Randomized routes differ across route seeds
  assert.ok(angularDistance(r1.rings[2].dir, r2.rings[2].dir) > 0.01);

  // Every consecutive gap stays compact so the next checkpoints remain visible ahead
  for (const r of [r1, r2]) {
    assert.ok(maxChainGap(r.rings) <= GUIDE_STEP_MAX_RAD + 0.01);
    assert.ok(maxChainGap(r.lanterns) <= GUIDE_STEP_MAX_RAD + 0.01);
    assert.ok(maxChainGap(r.wisps) <= GUIDE_STEP_MAX_RAD + 0.01);
  }

  // First ring starts straight ahead of biplane spawn!
  assert.ok(angularDistance(world.biplaneDir, r1.rings[0].dir) <= 0.2);
});
