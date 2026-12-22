import {
  add,
  angularDistance,
  createRng,
  cross,
  normalize,
  randomSphereDir,
  scale,
  type Vec3,
} from '../core/sphere.ts';
import { COUNTS, GLOBE_RADIUS, RATIOS, SIZES } from './ratios.ts';

export interface PlacedProp {
  dir: Vec3;
  radius: number; // radial distance from globe center
  scale: number;
  yaw: number;
  variant: number;
}

export interface VillageData {
  center: Vec3;
  houses: PlacedProp[];
}

export interface BalloonData {
  dir: Vec3;
  altitude: number;
  variant: number;
  phase: number;
}

export interface PlanetoidData {
  dir: Vec3;
  altitude: number;
  radius: number;
  spinSpeed: number;
  seed: number;
}

export interface SkyRingData {
  dir: Vec3;
  forward: Vec3;
  altitude: number;
}

export interface WorldData {
  seed: number;
  noiseOffsets: [number, number, number, number];
  volcanoDir: Vec3;
  lighthouseDir: Vec3;
  observatoryDir: Vec3;
  pyramidDir: Vec3;
  courtyardDir: Vec3;
  windmills: PlacedProp[];
  villages: VillageData[];
  pines: PlacedProp[];
  palms: PlacedProp[];
  rocks: PlacedProp[];
  balloons: BalloonData[];
  planetoids: PlanetoidData[];
  skyRings: SkyRingData[];
  /** Reference vehicle anchor directions to inspect real size ratios. */
  biplaneDir: Vec3;
  boatDir: Vec3;
  carpetDir: Vec3;
  /** Measured fraction of sampled sphere points above sea level. */
  landRatio: number;
  seaLevelThreshold: number;
}

/** Smooth continuous trigonometric heightfield on unit sphere (seed-shifted). */
export function sampleRawElevation(dir: Vec3, offsets: [number, number, number, number]): number {
  const n = normalize(dir);
  const [ox, oy, oz, phase] = offsets;
  // Large continents + wide inviting ocean coves
  const continents =
    Math.sin(n.x * 2.55 + ox) * Math.cos(n.z * 2.35 + oz) * 0.62 +
    Math.cos(n.y * 2.4 + oy) * Math.sin((n.x + n.z) * 1.9 + phase) * 0.48;
  // Secondary ridges and island chains
  const hills =
    Math.sin(n.x * 5.2 - n.y * 3.8 + oy) * Math.cos(n.z * 4.9 + ox) * 0.24 +
    Math.cos(n.x * 8.4 + n.z * 7.1 - phase) * 0.08;
  return continents + hills;
}

/** Volcano shaping: dramatic low-poly cone with crisp flat crater rim. */
export function sampleVolcanoBoost(dir: Vec3, volcanoDir: Vec3): number {
  const ang = angularDistance(dir, volcanoDir);
  if (ang >= RATIOS.volcanoRadiusAngle) return 0;
  const t = 1 - ang / RATIOS.volcanoRadiusAngle;
  let cone = Math.pow(t, 1.3) * SIZES.volcanoHeight * 1.15;
  if (ang < RATIOS.volcanoCraterAngle * 1.15) {
    const inner = 1 - ang / (RATIOS.volcanoCraterAngle * 1.15);
    cone -= inner * inner * SIZES.volcanoHeight * 0.42;
  }
  return Math.max(0, cone);
}

/**
 * Exact radial distance from globe center for any unit direction.
 * Shared by mesh displacement AND every prop/landmark placement.
 */
export function sampleSurfaceRadius(
  dir: Vec3,
  noiseOffsets: [number, number, number, number],
  seaLevelThreshold: number,
  volcanoDir: Vec3,
): number {
  const raw = sampleRawElevation(dir, noiseOffsets);
  const volcano = sampleVolcanoBoost(dir, volcanoDir);

  if (raw < seaLevelThreshold && volcano <= 0.01) {
    // Shallow seafloor trough down to -2.4 units below ocean surface
    const depth = Math.min(1, (seaLevelThreshold - raw) * 2.2);
    return GLOBE_RADIUS - depth * 2.4;
  }

  const above = Math.max(0, raw - seaLevelThreshold);
  // Smooth easing so coastlines rise gently into rolling green hills
  const landHeight = Math.pow(above, 0.85) * SIZES.hillMaxHeight * 1.45;
  return GLOBE_RADIUS + Math.max(landHeight, 0) + volcano;
}

/** Estimates slope in radians-equivalent by finite differences on the sphere tangent plane. */
export function sampleSlope(
  dir: Vec3,
  noiseOffsets: [number, number, number, number],
  seaLevelThreshold: number,
  volcanoDir: Vec3,
): number {
  const u = normalize(dir);
  const ref = Math.abs(u.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const t1 = normalize(cross(ref, u));
  const t2 = normalize(cross(u, t1));
  const eps = 0.025;
  const r0 = sampleSurfaceRadius(u, noiseOffsets, seaLevelThreshold, volcanoDir);
  const r1 = sampleSurfaceRadius(normalize(add(u, scale(t1, eps))), noiseOffsets, seaLevelThreshold, volcanoDir);
  const r2 = sampleSurfaceRadius(normalize(add(u, scale(t2, eps))), noiseOffsets, seaLevelThreshold, volcanoDir);
  return Math.hypot(r1 - r0, r2 - r0) / (GLOBE_RADIUS * eps);
}

/** Fibonacci sphere sampler for accurate land/ocean ratio calibration. */
function sampleFibonacci(count: number): Vec3[] {
  const pts: Vec3[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const th = goldenAngle * i;
    pts.push({ x: Math.cos(th) * r, y, z: Math.sin(th) * r });
  }
  return pts;
}

function tangentDir(dir: Vec3, rng: () => number): Vec3 {
  const u = normalize(dir);
  const raw = randomSphereDir(rng);
  const proj = cross(u, raw);
  return normalize(proj);
}

function pickDir(
  rng: () => number,
  existing: Vec3[],
  minAngle: number,
  predicate: (d: Vec3) => boolean,
  tries = 450,
): Vec3 {
  for (let i = 0; i < tries; i++) {
    const c = randomSphereDir(rng);
    if (!predicate(c)) continue;
    let ok = true;
    for (const e of existing) {
      if (angularDistance(c, e) < minAngle) {
        ok = false;
        break;
      }
    }
    if (ok) return c;
  }
  // Relax separation slightly as fallback so generation always succeeds deterministically
  for (let i = 0; i < tries; i++) {
    const c = randomSphereDir(rng);
    if (predicate(c)) return c;
  }
  return { x: 0, y: 1, z: 0 };
}

/** Generates a complete deterministic world matching the reference proportions. */
export function generateWorldData(seed: number): WorldData {
  const rng = createRng(seed * 48611 + 917);
  const noiseOffsets: [number, number, number, number] = [
    rng() * Math.PI * 2,
    rng() * Math.PI * 2,
    rng() * Math.PI * 2,
    rng() * Math.PI * 2,
  ];

  // Calibrate seaLevelThreshold precisely to hit ~45% land / ~55% ocean on every seed!
  const fib = sampleFibonacci(600);
  const elevations = fib.map((d) => sampleRawElevation(d, noiseOffsets)).sort((a, b) => a - b);
  const targetLandFraction = 0.45;
  const thresholdIndex = Math.floor(elevations.length * (1 - targetLandFraction));
  const seaLevelThreshold = elevations[thresholdIndex];

  const isAboveWater = (d: Vec3) => sampleRawElevation(d, noiseOffsets) > seaLevelThreshold + 0.03;
  const isShoreBand = (d: Vec3) => {
    const e = sampleRawElevation(d, noiseOffsets);
    return e > seaLevelThreshold + 0.01 && e < seaLevelThreshold + 0.14;
  };

  // 1. Place dominant Volcano inland on a solid continent patch
  const volcanoDir = pickDir(
    rng,
    [],
    0,
    (d) => sampleRawElevation(d, noiseOffsets) > seaLevelThreshold + 0.24,
  );
  const reserved: Vec3[] = [volcanoDir];

  const surfaceAt = (d: Vec3) => sampleSurfaceRadius(d, noiseOffsets, seaLevelThreshold, volcanoDir);
  const slopeAt = (d: Vec3) => sampleSlope(d, noiseOffsets, seaLevelThreshold, volcanoDir);
  const clearOfVolcano = (d: Vec3, min = RATIOS.volcanoRadiusAngle + 0.1) =>
    angularDistance(d, volcanoDir) > min;

  // 2. Lighthouse on prominent coastal headland
  const lighthouseDir = pickDir(
    rng,
    reserved,
    0.45,
    (d) => isShoreBand(d) && clearOfVolcano(d) && slopeAt(d) < 0.65,
  );
  reserved.push(lighthouseDir);

  // 3. Observatory on a quiet high ridge
  const observatoryDir = pickDir(
    rng,
    reserved,
    0.55,
    (d) => sampleRawElevation(d, noiseOffsets) > seaLevelThreshold + 0.22 && clearOfVolcano(d),
  );
  reserved.push(observatoryDir);

  // 4. Stepped Pyramid on a gentle plateau
  const pyramidDir = pickDir(
    rng,
    reserved,
    0.55,
    (d) => isAboveWater(d) && clearOfVolcano(d) && slopeAt(d) < 0.45,
  );
  reserved.push(pyramidDir);

  // 5. Stone Courtyard / Pool shelf near shore
  const courtyardDir = pickDir(
    rng,
    reserved,
    0.45,
    (d) => isAboveWater(d) && clearOfVolcano(d) && slopeAt(d) < 0.35,
  );
  reserved.push(courtyardDir);

  // 6. Windmills (2 on breezy grassy ridge)
  const windmillCenter = pickDir(
    rng,
    reserved,
    0.5,
    (d) => isAboveWater(d) && clearOfVolcano(d) && slopeAt(d) < 0.5,
  );
  reserved.push(windmillCenter);
  const windmills: PlacedProp[] = [0, 1].map((i) => {
    const offset = i === 0 ? { x: 0, y: 0, z: 0 } : scale(tangentDir(windmillCenter, rng), 0.1);
    const dir = normalize(add(windmillCenter, offset));
    return { dir, radius: surfaceAt(dir), scale: 1 + (i === 0 ? 0.1 : -0.06), yaw: rng() * Math.PI * 2, variant: i };
  });

  // 7. Three coastal villages (clustered white & blue-dome cottages)
  const villages: VillageData[] = [];
  for (let v = 0; v < COUNTS.villages; v++) {
    const center = pickDir(
      rng,
      reserved,
      0.55,
      (d) => isShoreBand(d) && clearOfVolcano(d) && slopeAt(d) < 0.55,
    );
    reserved.push(center);
    const count =
      COUNTS.housesPerVillageMin +
      Math.floor(rng() * (COUNTS.housesPerVillageMax - COUNTS.housesPerVillageMin + 1));
    const houses: PlacedProp[] = [];
    for (let h = 0; h < count; h++) {
      let placed = center;
      for (let attempt = 0; attempt < 30; attempt++) {
        const ang = rng() * Math.PI * 2;
        const dist = 0.025 + rng() * 0.1;
        const t1 = tangentDir(center, () => 0.25);
        const t2 = normalize(cross(center, t1));
        const candidate = normalize(
          add(center, add(scale(t1, Math.cos(ang) * dist), scale(t2, Math.sin(ang) * dist))),
        );
        if (!isAboveWater(candidate)) continue;
        if (houses.some((prev) => angularDistance(prev.dir, candidate) < 0.028)) continue;
        placed = candidate;
        break;
      }
      if (!isAboveWater(placed)) continue;
      houses.push({
        dir: placed,
        radius: surfaceAt(placed),
        scale: 0.78 + rng() * 0.55,
        yaw: rng() * Math.PI * 2,
        variant: Math.floor(rng() * 3), // 0: dome house, 1: flat cube, 2: twin cottage
      });
    }
    villages.push({ center, houses });
  }

  // Keep forests away from landmark footprints & villages
  const clearOfLandmarks = (d: Vec3) => {
    if (angularDistance(d, volcanoDir) < RATIOS.volcanoRadiusAngle + 0.02) return false;
    if (angularDistance(d, lighthouseDir) < 0.085) return false;
    if (angularDistance(d, observatoryDir) < 0.085) return false;
    if (angularDistance(d, pyramidDir) < 0.1) return false;
    if (angularDistance(d, courtyardDir) < 0.095) return false;
    if (angularDistance(d, windmillCenter) < 0.12) return false;
    for (const v of villages) {
      if (angularDistance(d, v.center) < 0.125) return false;
    }
    return true;
  };

  // 8. Dense clustered rounded pine groves (~820 trees)
  const pines: PlacedProp[] = [];
  const groveCenters: Vec3[] = [];
  for (let g = 0; g < 24; g++) {
    groveCenters.push(
      pickDir(rng, groveCenters, 0.2, (d) => isAboveWater(d) && clearOfLandmarks(d), 120),
    );
  }
  for (let i = 0; i < COUNTS.pineTrees; i++) {
    const useGrove = rng() < 0.82;
    let dir: Vec3 | null = null;
    for (let attempt = 0; attempt < 25; attempt++) {
      let c: Vec3;
      if (useGrove) {
        const gc = groveCenters[Math.floor(rng() * groveCenters.length)];
        const jitter = 0.03 + rng() * 0.2;
        const t = tangentDir(gc, rng);
        c = normalize(add(gc, scale(t, jitter)));
      } else {
        c = randomSphereDir(rng);
      }
      if (!isAboveWater(c) || !clearOfLandmarks(c)) continue;
      if (sampleRawElevation(c, noiseOffsets) < seaLevelThreshold + 0.06) continue;
      dir = c;
      break;
    }
    if (!dir) continue;
    pines.push({
      dir,
      radius: surfaceAt(dir),
      scale: SIZES.pineMinHeight + rng() * (SIZES.pineMaxHeight - SIZES.pineMinHeight),
      yaw: rng() * Math.PI * 2,
      variant: Math.floor(rng() * 3),
    });
  }

  // 9. Coastal palm trees (~60)
  const palms: PlacedProp[] = [];
  for (let i = 0; i < COUNTS.palmTrees * 18 && palms.length < COUNTS.palmTrees; i++) {
    const c = randomSphereDir(rng);
    if (!isShoreBand(c) || !clearOfLandmarks(c)) continue;
    palms.push({
      dir: c,
      radius: surfaceAt(c),
      scale: SIZES.palmMinHeight + rng() * (SIZES.palmMaxHeight - SIZES.palmMinHeight),
      yaw: rng() * Math.PI * 2,
      variant: Math.floor(rng() * 2),
    });
  }

  // 10. Low-poly rocks (~95 along shores and hills, kept off crater rim edge)
  const rocks: PlacedProp[] = [];
  for (let i = 0; i < COUNTS.rocks * 4 && rocks.length < COUNTS.rocks; i++) {
    const c = randomSphereDir(rng);
    if (!isAboveWater(c)) continue;
    if (angularDistance(c, volcanoDir) < RATIOS.volcanoCraterAngle * 2.2) continue;
    if (villages.some((v) => angularDistance(c, v.center) < 0.1)) continue;
    rocks.push({
      dir: c,
      radius: surfaceAt(c),
      scale: SIZES.rockMinRadius + rng() * (SIZES.rockMaxRadius - SIZES.rockMinRadius),
      yaw: rng() * Math.PI * 2,
      variant: Math.floor(rng() * 3),
    });
  }

  // 11. Striped Hot-Air Balloons
  const balloons: BalloonData[] = [];
  const bDirs: Vec3[] = [];
  for (let i = 0; i < COUNTS.balloons; i++) {
    const d = pickDir(rng, bDirs, 0.72, () => true);
    bDirs.push(d);
    balloons.push({
      dir: d,
      altitude: SIZES.balloonMinAlt + rng() * (SIZES.balloonMaxAlt - SIZES.balloonMinAlt),
      variant: i % 3,
      phase: rng() * Math.PI * 2,
    });
  }

  // 12. Floating mini-planetoids orbiting above the globe
  const planetoids: PlanetoidData[] = [];
  const pDirs: Vec3[] = [];
  for (let i = 0; i < COUNTS.planetoids; i++) {
    const d = pickDir(rng, pDirs, 0.28, () => true, 120);
    pDirs.push(d);
    const t = Math.pow(rng(), 1.6); // more small ones, fewer medium ones
    planetoids.push({
      dir: d,
      altitude: SIZES.planetoidMinAlt + rng() * (SIZES.planetoidMaxAlt - SIZES.planetoidMinAlt),
      radius: SIZES.planetoidMinRadius + t * (SIZES.planetoidMaxRadius - SIZES.planetoidMinRadius),
      spinSpeed: (rng() - 0.5) * 0.25,
      seed: Math.floor(rng() * 10000),
    });
  }

  // 13. Sky ring silhouettes
  const skyRings: SkyRingData[] = [];
  const rDirs: Vec3[] = [];
  for (let i = 0; i < COUNTS.skyRings; i++) {
    const d = pickDir(rng, rDirs, 0.9, () => true);
    rDirs.push(d);
    skyRings.push({
      dir: d,
      forward: tangentDir(d, rng),
      altitude: SIZES.biplaneAltitude + 0.6,
    });
  }

  // Place reference boat in a scenic cove near coastlines (not empty mid-ocean)
  const boatDir = pickDir(
    rng,
    [volcanoDir],
    0.25,
    (d) => {
      const e = sampleRawElevation(d, noiseOffsets);
      return e < seaLevelThreshold - 0.04 && e > seaLevelThreshold - 0.22;
    },
  );
  const biplaneDir = normalize(add(boatDir, scale(tangentDir(boatDir, rng), 0.2)));
  const carpetDir = normalize(add(villages[0]?.center ?? observatoryDir, scale(tangentDir(observatoryDir, rng), 0.12)));

  // Final actual land ratio (including volcano cone)
  let landCount = 0;
  for (const d of fib) {
    if (surfaceAt(d) > GLOBE_RADIUS + 0.05) landCount++;
  }
  const landRatio = landCount / fib.length;

  return {
    seed,
    noiseOffsets,
    volcanoDir,
    lighthouseDir,
    observatoryDir,
    pyramidDir,
    courtyardDir,
    windmills,
    villages,
    pines,
    palms,
    rocks,
    balloons,
    planetoids,
    skyRings,
    biplaneDir,
    boatDir,
    carpetDir,
    landRatio,
    seaLevelThreshold,
  };
}
