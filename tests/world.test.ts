import assert from 'node:assert/strict';
import test from 'node:test';
import { angularDistance, len } from '../src/core/sphere.ts';
import { COUNTS, GLOBE_RADIUS, RATIOS, SIZES } from '../src/world/ratios.ts';
import { generateWorldData, sampleSurfaceRadius } from '../src/world/terrain.ts';

test('world proportions follow documented ratios relative to GLOBE_RADIUS', () => {
  assert.equal(GLOBE_RADIUS, 60);
  assert.ok(Math.abs(SIZES.biplaneWingspan / GLOBE_RADIUS - RATIOS.biplaneWingspan) < 1e-6);
  assert.ok(Math.abs(SIZES.boatLength / GLOBE_RADIUS - RATIOS.boatLength) < 1e-6);
  assert.ok(Math.abs(SIZES.carpetLength / GLOBE_RADIUS - RATIOS.carpetLength) < 1e-6);
  assert.ok(SIZES.volcanoHeight > SIZES.hillMaxHeight * 1.5);
});

test('generateWorldData is deterministic per seed and hits target ocean/land ratio', () => {
  const a = generateWorldData(7);
  const b = generateWorldData(7);
  assert.equal(a.landRatio, b.landRatio);
  assert.equal(a.pines.length, b.pines.length);
  assert.deepEqual(a.volcanoDir, b.volcanoDir);

  for (const seed of [1, 7, 42, 99]) {
    const w = generateWorldData(seed);
    assert.ok(w.landRatio >= 0.35 && w.landRatio <= 0.58, `seed ${seed} landRatio=${w.landRatio}`);
    assert.equal(w.villages.length, COUNTS.villages);
    assert.equal(w.balloons.length, COUNTS.balloons);
    assert.equal(w.planetoids.length, COUNTS.planetoids);
    assert.equal(w.skyRings.length, COUNTS.skyRings);
    assert.ok(w.pines.length >= 260, `seed ${seed} pines=${w.pines.length}`);
    assert.ok(w.palms.length >= 30, `seed ${seed} palms=${w.palms.length}`);
  }
});

test('all terrain props and landmarks are planted on land and volcano is highest peak', () => {
  const w = generateWorldData(12);
  const volcanoRimSample = sampleSurfaceRadius(w.volcanoDir, w.noiseOffsets, w.seaLevelThreshold, w.volcanoDir);
  assert.ok(volcanoRimSample > GLOBE_RADIUS + SIZES.volcanoHeight * 0.6);

  for (const p of w.pines) {
    assert.ok(Math.abs(len(p.dir) - 1) < 1e-5);
    assert.ok(p.radius > GLOBE_RADIUS);
    assert.ok(angularDistance(p.dir, w.volcanoDir) >= RATIOS.volcanoRadiusAngle);
  }
  for (const v of w.villages) {
    assert.ok(v.houses.length >= 4);
    for (const h of v.houses) {
      assert.ok(h.radius > GLOBE_RADIUS);
    }
  }
  for (const palm of w.palms) {
    assert.ok(palm.radius > GLOBE_RADIUS);
  }
});
