import {
  add,
  angularDistance,
  createRng,
  cross,
  normalize,
  randomSphereDir,
  scale,
  tangentFrame,
  type Vec3,
} from '../core/sphere.ts';
import { COUNTS, GLOBE_RADIUS, RATIOS, SIZES } from './ratios.ts';

/** Single curated static world seed — checkpoints randomize per run, the planet stays handcrafted. */
export const STATIC_WORLD_SEED = 7;

export interface PlacedProp {
  dir: Vec3;
  radius: number;
  scale: number;
  yaw: number;
  variant: number;
}

export interface VillageData {
  center: Vec3;
  dockDir: Vec3;
  dockForward: Vec3;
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
  bushes: PlacedProp[];
  rocks: PlacedProp[];
  balloons: BalloonData[];
  planetoids: PlanetoidData[];
  /** Fixed scenic start points + forward headings for each mode. */
  biplaneDir: Vec3;
  biplaneForward: Vec3;
  boatDir: Vec3;
  boatForward: Vec3;
  carpetDir: Vec3;
  carpetForward: Vec3;
  landRatio: number;
  seaLevelThreshold: number;
}

/** Deterministic 3D smooth value noise for organic coastlines (zero sharp trig pinches). */
function hash3(ix: number, iy: number, iz: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function valueNoise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fy = fade(y - iy);
  const fz = fade(z - iz);

  const c000 = hash3(ix, iy, iz);
  const c100 = hash3(ix + 1, iy, iz);
  const c010 = hash3(ix, iy + 1, iz);
  const c110 = hash3(ix + 1, iy + 1, iz);
  const c001 = hash3(ix, iy, iz + 1);
  const c101 = hash3(ix + 1, iy, iz + 1);
  const c011 = hash3(ix, iy + 1, iz + 1);
  const c111 = hash3(ix + 1, iy + 1, iz + 1);

  return lerp(
    lerp(lerp(c000, c100, fx), lerp(c010, c110, fx), fy),
    lerp(lerp(c001, c101, fx), lerp(c011, c111, fx), fy),
    fz,
  ) * 2 - 1;
}

function fbm3(x: number, y: number, z: number): number {
  let sum = 0;
  let amp = 0.56;
  let freq = 1.0;
  for (let i = 0; i < 4; i++) {
    sum += valueNoise3(x * freq, y * freq, z * freq) * amp;
    freq *= 2.04;
    amp *= 0.48;
  }
  return sum;
}

/** Domain-warped 3D fBM elevation for natural sweeping coves and rounded islands. */
export function sampleRawElevation(dir: Vec3, offsets: [number, number, number, number]): number {
  const n = normalize(dir);
  const [ox, oy, oz, warpAmt] = offsets;
  const wx = fbm3(n.x * 1.4 + ox, n.y * 1.4 + oy, n.z * 1.4 + oz) * warpAmt;
  const wy = fbm3(n.x * 1.4 + oy + 5.2, n.y * 1.4 + oz + 1.3, n.z * 1.4 + ox) * warpAmt;
  const wz = fbm3(n.x * 1.4 + oz + 9.1, n.y * 1.4 + ox, n.z * 1.4 + oy + 2.8) * warpAmt;
  return fbm3((n.x + wx) * 1.85 + ox, (n.y + wy) * 1.85 + oy, (n.z + wz) * 1.85 + oz);
}

/** Volcano shaping: bold cone with open rounded crater rim. */
export function sampleVolcanoBoost(dir: Vec3, volcanoDir: Vec3): number {
  const ang = angularDistance(dir, volcanoDir);
  if (ang >= RATIOS.volcanoRadiusAngle) return 0;
  const t = 1 - ang / RATIOS.volcanoRadiusAngle;
  let cone = Math.pow(t, 1.32) * SIZES.volcanoHeight * 1.15;
  if (ang < RATIOS.volcanoCraterAngle * 1.15) {
    const inner = 1 - ang / (RATIOS.volcanoCraterAngle * 1.15);
    cone -= inner * inner * SIZES.volcanoHeight * 0.42;
  }
  return Math.max(0, cone);
}

/** Exact radial surface height shared by terrain mesh AND every prop/landmark. */
export function sampleSurfaceRadius(
  dir: Vec3,
  noiseOffsets: [number, number, number, number],
  seaLevelThreshold: number,
  volcanoDir: Vec3,
): number {
  const raw = sampleRawElevation(dir, noiseOffsets);
  const volcano = sampleVolcanoBoost(dir, volcanoDir);

  if (raw < seaLevelThreshold && volcano <= 0.01) {
    const depth = Math.min(1, (seaLevelThreshold - raw) * 2.8);
    return GLOBE_RADIUS - depth * 2.2;
  }

  const above = Math.max(0, raw - seaLevelThreshold);
  const landHeight = Math.pow(above, 0.88) * SIZES.hillMaxHeight * 2.25;
  return GLOBE_RADIUS + landHeight + volcano;
}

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
  return normalize(cross(u, raw));
}

function pickDir(
  rng: () => number,
  existing: Vec3[],
  minAngle: number,
  predicate: (d: Vec3) => boolean,
  tries = 550,
): Vec3 {
  for (let i = 0; i < tries; i++) {
    const c = randomSphereDir(rng);
    if (!predicate(c)) continue;
    if (existing.every((e) => angularDistance(c, e) >= minAngle)) return c;
  }
  for (let i = 0; i < tries; i++) {
    const c = randomSphereDir(rng);
    if (predicate(c)) return c;
  }
  return { x: 0, y: 1, z: 0 };
}

/** Builds the single curated static globe (always identical layout & framing). */
export function generateWorldData(seed = STATIC_WORLD_SEED): WorldData {
  const rng = createRng(seed * 48611 + 917);
  const noiseOffsets: [number, number, number, number] = [3.1, 7.4, 1.9, 0.36];

  const fib = sampleFibonacci(700);
  const elevations = fib.map((d) => sampleRawElevation(d, noiseOffsets)).sort((a, b) => a - b);
  const targetLandFraction = 0.45;
  const seaLevelThreshold = elevations[Math.floor(elevations.length * (1 - targetLandFraction))];

  const isAboveWater = (d: Vec3) => sampleRawElevation(d, noiseOffsets) > seaLevelThreshold + 0.025;
  const isShoreBand = (d: Vec3) => {
    const e = sampleRawElevation(d, noiseOffsets);
    return e > seaLevelThreshold + 0.008 && e < seaLevelThreshold + 0.11;
  };
  const isWater = (d: Vec3) => sampleRawElevation(d, noiseOffsets) < seaLevelThreshold - 0.02;

  const volcanoDir = pickDir(
    rng,
    [],
    0,
    (d) => sampleRawElevation(d, noiseOffsets) > seaLevelThreshold + 0.16,
  );
  const reserved: Vec3[] = [volcanoDir];

  const surfaceAt = (d: Vec3) => sampleSurfaceRadius(d, noiseOffsets, seaLevelThreshold, volcanoDir);
  const slopeAt = (d: Vec3) => sampleSlope(d, noiseOffsets, seaLevelThreshold, volcanoDir);
  const clearOfVolcano = (d: Vec3, min = RATIOS.volcanoRadiusAngle + 0.1) =>
    angularDistance(d, volcanoDir) > min;

  // Handpicked scenic landmarks
  const lighthouseDir = pickDir(
    rng,
    reserved,
    0.45,
    (d) => isShoreBand(d) && clearOfVolcano(d) && slopeAt(d) < 0.65,
  );
  reserved.push(lighthouseDir);

  const observatoryDir = pickDir(
    rng,
    reserved,
    0.55,
    (d) => sampleRawElevation(d, noiseOffsets) > seaLevelThreshold + 0.14 && clearOfVolcano(d),
  );
  reserved.push(observatoryDir);

  const pyramidDir = pickDir(
    rng,
    reserved,
    0.55,
    (d) => isAboveWater(d) && clearOfVolcano(d) && slopeAt(d) < 0.48,
  );
  reserved.push(pyramidDir);

  const courtyardDir = pickDir(
    rng,
    reserved,
    0.45,
    (d) => isAboveWater(d) && clearOfVolcano(d) && slopeAt(d) < 0.4,
  );
  reserved.push(courtyardDir);

  const windmillCenter = pickDir(
    rng,
    reserved,
    0.5,
    (d) => isAboveWater(d) && clearOfVolcano(d) && slopeAt(d) < 0.55,
  );
  reserved.push(windmillCenter);
  const windmills: PlacedProp[] = [0, 1].map((i) => {
    const offset = i === 0 ? { x: 0, y: 0, z: 0 } : scale(tangentDir(windmillCenter, rng), 0.1);
    const dir = normalize(add(windmillCenter, offset));
    return { dir, radius: surfaceAt(dir), scale: i === 0 ? 1.08 : 0.92, yaw: rng() * Math.PI * 2, variant: i };
  });

  // 3 coastal villages + wooden pier pointing into the nearest bay
  const villages: VillageData[] = [];
  for (let v = 0; v < COUNTS.villages; v++) {
    const center = pickDir(
      rng,
      reserved,
      0.55,
      (d) => isShoreBand(d) && clearOfVolcano(d) && slopeAt(d) < 0.6,
    );
    reserved.push(center);
    const count =
      COUNTS.housesPerVillageMin +
      Math.floor(rng() * (COUNTS.housesPerVillageMax - COUNTS.housesPerVillageMin + 1));
    const houses: PlacedProp[] = [];
    for (let h = 0; h < count; h++) {
      let placed = center;
      for (let attempt = 0; attempt < 36; attempt++) {
        const ang = rng() * Math.PI * 2;
        const dist = 0.024 + rng() * 0.1;
        const f = tangentFrame(center, { x: 1, y: 0, z: 0 });
        const candidate = normalize(
          add(center, add(scale(f.forward, Math.cos(ang) * dist), scale(f.right, Math.sin(ang) * dist))),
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
        scale: 0.78 + rng() * 0.5,
        yaw: rng() * Math.PI * 2,
        variant: h % 2 === 0 ? 0 : 1, // 0: house_dome, 1: house_cottage
      });
    }

    // Find shoreline direction pointing straight out into bay water for a cozy wooden dock
    let dockDir = center;
    let dockForward = tangentFrame(center, { x: 0, y: 0, z: 1 }).forward;
    const vFrame = tangentFrame(center, { x: 0.3, y: 0.5, z: 0.8 });
    outer: for (let s = 0; s < 16; s++) {
      const ang = (s / 16) * Math.PI * 2;
      const outDir = normalize(
        add(scale(vFrame.forward, Math.cos(ang)), scale(vFrame.right, Math.sin(ang))),
      );
      for (let d = 0.03; d <= 0.24; d += 0.015) {
        const sample = normalize(add(center, scale(outDir, d)));
        if (isWater(sample)) {
          dockDir = sample;
          dockForward = outDir;
          break outer;
        }
      }
    }
    villages.push({ center, dockDir, dockForward, houses });
  }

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

  // Dense lush teardrop pine groves (~920)
  const pines: PlacedProp[] = [];
  const groveCenters: Vec3[] = [];
  for (let g = 0; g < 26; g++) {
    groveCenters.push(pickDir(rng, groveCenters, 0.19, (d) => isAboveWater(d) && clearOfLandmarks(d), 140));
  }
  for (let i = 0; i < COUNTS.pineTrees; i++) {
    const useGrove = rng() < 0.84;
    let dir: Vec3 | null = null;
    for (let attempt = 0; attempt < 30; attempt++) {
      let c: Vec3;
      if (useGrove) {
        const gc = groveCenters[Math.floor(rng() * groveCenters.length)];
        const jitter = 0.02 + rng() * 0.22;
        const t = tangentDir(gc, rng);
        c = normalize(add(gc, scale(t, jitter)));
      } else {
        c = randomSphereDir(rng);
      }
      if (!isAboveWater(c) || !clearOfLandmarks(c)) continue;
      if (sampleRawElevation(c, noiseOffsets) < seaLevelThreshold + 0.04) continue;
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

  // Coastal palms (~85)
  const palms: PlacedProp[] = [];
  for (let i = 0; i < COUNTS.palmTrees * 22 && palms.length < COUNTS.palmTrees; i++) {
    const c = randomSphereDir(rng);
    if (!isShoreBand(c) || !clearOfLandmarks(c)) continue;
    palms.push({
      dir: c,
      radius: surfaceAt(c),
      scale: 0.72 + rng() * 0.45,
      yaw: rng() * Math.PI * 2,
      variant: Math.floor(rng() * 2),
    });
  }

  // Low rounded shrub/bush tufts breaking up open green meadows (~180)
  const bushes: PlacedProp[] = [];
  for (let i = 0; i < COUNTS.bushes * 6 && bushes.length < COUNTS.bushes; i++) {
    const c = randomSphereDir(rng);
    if (!isAboveWater(c) || !clearOfLandmarks(c)) continue;
    bushes.push({
      dir: c,
      radius: surfaceAt(c),
      scale: 0.42 + rng() * 0.48,
      yaw: rng() * Math.PI * 2,
      variant: Math.floor(rng() * 3),
    });
  }

  // Low-poly rocks (~100, kept off volcano crater rim lip)
  const rocks: PlacedProp[] = [];
  for (let i = 0; i < COUNTS.rocks * 4 && rocks.length < COUNTS.rocks; i++) {
    const c = randomSphereDir(rng);
    if (!isAboveWater(c)) continue;
    if (angularDistance(c, volcanoDir) < RATIOS.volcanoCraterAngle * 2.2) continue;
    if (villages.some((v) => angularDistance(c, v.center) < 0.095)) continue;
    rocks.push({
      dir: c,
      radius: surfaceAt(c),
      scale: SIZES.rockMinRadius + rng() * (SIZES.rockMaxRadius - SIZES.rockMinRadius),
      yaw: rng() * Math.PI * 2,
      variant: Math.floor(rng() * 3),
    });
  }

  // Hot-air balloons
  const balloons: BalloonData[] = [];
  const bDirs: Vec3[] = [];
  for (let i = 0; i < COUNTS.balloons; i++) {
    const d = pickDir(rng, bDirs, 0.7, () => true);
    bDirs.push(d);
    balloons.push({
      dir: d,
      altitude: SIZES.balloonMinAlt + rng() * (SIZES.balloonMaxAlt - SIZES.balloonMinAlt),
      variant: i % 3,
      phase: rng() * Math.PI * 2,
    });
  }

  // Floating mini-planetoids
  const planetoids: PlanetoidData[] = [];
  const pDirs: Vec3[] = [];
  for (let i = 0; i < COUNTS.planetoids; i++) {
    const d = pickDir(rng, pDirs, 0.25, () => true, 120);
    pDirs.push(d);
    const t = Math.pow(rng(), 1.6);
    planetoids.push({
      dir: d,
      altitude: SIZES.planetoidMinAlt + rng() * (SIZES.planetoidMaxAlt - SIZES.planetoidMinAlt),
      radius: SIZES.planetoidMinRadius + t * (SIZES.planetoidMaxRadius - SIZES.planetoidMinRadius),
      spinSpeed: (rng() - 0.5) * 0.25,
    });
  }

  // Scenic boat spawn: clear just off the village dock into the open cove, looking toward the lantern chain!
  const anchorVillage = villages[0];
  const boatDir = normalize(add(anchorVillage.dockDir, scale(anchorVillage.dockForward, 0.085)));
  const boatForward = tangentFrame(boatDir, anchorVillage.dockForward).forward;

  // Scenic biplane spawn: gliding over the bay approaching the lighthouse & guiding rings
  const biplaneDir = normalize(add(boatDir, scale(boatForward, 0.14)));
  const biplaneForward = tangentFrame(biplaneDir, boatForward).forward;

  // Scenic carpet spawn: hovering just above the main village overlooking the cove
  const carpetDir = normalize(add(anchorVillage.center, scale(anchorVillage.dockForward, -0.05)));
  const carpetForward = tangentFrame(carpetDir, anchorVillage.dockForward).forward;

  let landCount = 0;
  for (const d of fib) {
    if (surfaceAt(d) > GLOBE_RADIUS + 0.05) landCount++;
  }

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
    bushes,
    rocks,
    balloons,
    planetoids,
    biplaneDir,
    biplaneForward,
    boatDir,
    boatForward,
    carpetDir,
    carpetForward,
    landRatio: landCount / fib.length,
    seaLevelThreshold,
  };
}
