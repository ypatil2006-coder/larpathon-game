import assert from 'node:assert/strict';
import test from 'node:test';
import { angularDistance, dot, len, tangentFrame } from '../src/core/sphere.ts';
import { COUNTS, GLOBE_RADIUS, RATIOS, SIZES } from '../src/world/ratios.ts';
import {
  generateCheckpointRoute,
  GUIDE_STEP_MAX_RAD,
  GUIDE_STEP_MIN_RAD,
  maxChainGap,
} from '../src/world/routes.ts';
import {
  generateWorldData,
  sampleRawElevation,
  sampleSurfaceRadius,
  STATIC_WORLD_SEED,
} from '../src/world/terrain.ts';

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
  assert.ok(a.landRatio >= 0.25 && a.landRatio <= 0.48, `landRatio=${a.landRatio}`);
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

  // First ring starts near the route start direction
  assert.ok(angularDistance(r1.start.dir, r1.rings[0].dir) <= 0.2);
});

test('checkpoint route start gate sits cross-track with ordered rings and plausible gaps', () => {
  const world = generateWorldData(STATIC_WORLD_SEED);
  const route = generateCheckpointRoute(world, 1);

  const crossTrack = Math.asin(Math.abs(dot(route.start.dir, tangentFrame(world.biplaneDir, world.biplaneForward).right)));
  assert.ok(crossTrack > 0.075, `crossTrack=${crossTrack}`);

  assert.equal(route.rings.length, 6);
  route.rings.forEach((ring, i) => {
    assert.equal(ring.kind, 'ring');
    assert.equal(ring.order, i + 1);
  });

  assert.ok(angularDistance(route.start.dir, route.finish.dir) > 0.1);
  const chain = [route.start, ...route.rings, route.finish];
  for (let i = 1; i < chain.length; i++) {
    const gap = angularDistance(chain[i - 1].dir, chain[i].dir);
    assert.ok(
      gap >= GUIDE_STEP_MIN_RAD - 0.01 && gap <= GUIDE_STEP_MAX_RAD + 0.01,
      `gap ${i}=${gap}`,
    );
  }
});

test('all major ocean basins stay connected so the boat can sail around the entire globe', () => {
  const w = generateWorldData(STATIC_WORLD_SEED);
  const sea = w.seaLevelThreshold;
  const N_LAT = 90;
  const N_LON = 180;
  const water: boolean[][] = Array.from({ length: N_LAT }, () => new Array(N_LON).fill(false));
  for (let i = 0; i < N_LAT; i++) {
    const lat = -Math.PI / 2 + ((i + 0.5) / N_LAT) * Math.PI;
    for (let j = 0; j < N_LON; j++) {
      const lon = -Math.PI + ((j + 0.5) / N_LON) * Math.PI * 2;
      const d = { x: Math.cos(lat) * Math.cos(lon), y: Math.sin(lat), z: Math.cos(lat) * Math.sin(lon) };
      // Boat can sail wherever elevation - seaLevel < 0.015 (match scene.ts collision check)
      water[i][j] = sampleRawElevation(d, w.noiseOffsets) - sea < 0.0;
    }
  }
  const visited: boolean[][] = Array.from({ length: N_LAT }, () => new Array(N_LON).fill(false));
  let totalWater = 0;
  const sizes: number[] = [];
  for (let i = 0; i < N_LAT; i++) {
    for (let j = 0; j < N_LON; j++) {
      if (!water[i][j]) continue;
      totalWater++;
      if (visited[i][j]) continue;
      const stack: [number, number][] = [[i, j]];
      visited[i][j] = true;
      let cnt = 0;
      while (stack.length > 0) {
        const [r, c] = stack.pop()!;
        cnt++;
        const nbrs: [number, number][] = [
          [r, (c + 1) % N_LON],
          [r, (c - 1 + N_LON) % N_LON],
        ];
        if (r > 0) nbrs.push([r - 1, c]);
        if (r < N_LAT - 1) nbrs.push([r + 1, c]);
        for (const [nr, nc] of nbrs) {
          if (water[nr][nc] && !visited[nr][nc]) {
            visited[nr][nc] = true;
            stack.push([nr, nc]);
          }
        }
      }
      sizes.push(cnt);
    }
  }
  sizes.sort((a, b) => b - a);
  const largestRatio = sizes[0] / totalWater;
  assert.ok(largestRatio > 0.995, `largest connected ocean covers only ${(largestRatio * 100).toFixed(2)}% (${sizes.slice(0, 5)})`);
});
