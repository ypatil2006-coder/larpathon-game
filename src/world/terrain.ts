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
  extraLighthouses: Vec3[];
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

interface IslandLobe {
  center: Vec3;
  radius: number; // angular radius in radians
  weight: number; // positive = island hill, negative = ocean cove carver
}

/**
 * Hand-sculpted original archipelago framing (hero view looks down +Z with +Y up):
 * - Wide open calm cerulean sea right behind the title & selector pill (+Z center)
 * - Northern Crown island ridge framing the top silhouette (observatory + windmills + volcano!)
 * - Western Crescent harbor wrapping the left edge (main village + cove dock + lighthouse!)
 * - Eastern Archipelago curving down the right edge (cove village + coastal lighthouse!)
 * - Southern Lantern Atoll framing the bottom sun glow (pyramid + courtyard + village!)
 * - Back hemisphere holds 2 lush sweeping islands so 360° flight feels rich everywhere.
 */
const SCULPTED_LOBES: IslandLobe[] = [
  // Slightly off-center hero ocean channel (natural winding sea, NEVER a rigid symmetric donut!)
  { center: normalize({ x: -0.06, y: 0.14, z: 0.98 }), radius: 0.50, weight: -0.74 },
  { center: normalize({ x: 0.12, y: -0.34, z: 0.92 }), radius: 0.44, weight: -0.62 },

  // Northern Crown (upper horizon silhouette at ~11:30–1:30 + peninsula dipping slightly down-center)
  { center: normalize({ x: -0.22, y: 0.88, z: 0.42 }), radius: 0.42, weight: 0.86 },
  { center: normalize({ x: 0.38, y: 0.78, z: 0.46 }), radius: 0.40, weight: 0.92 }, // Volcano ridge!
  { center: normalize({ x: 0.12, y: 0.58, z: 0.78 }), radius: 0.32, weight: 0.72 }, // Sweeping headland reaching inward!
  { center: normalize({ x: 0.04, y: 0.96, z: 0.18 }), radius: 0.32, weight: 0.65 },

  // Western Crescent ("Harbor Reach" wrapping left limb + curving mid-bay cape!)
  { center: normalize({ x: -0.82, y: 0.36, z: 0.44 }), radius: 0.46, weight: 0.92 },
  { center: normalize({ x: -0.78, y: -0.18, z: 0.56 }), radius: 0.44, weight: 0.86 },
  { center: normalize({ x: -0.46, y: -0.10, z: 0.86 }), radius: 0.28, weight: 0.68 }, // Organic cape into bay
  { center: normalize({ x: -0.62, y: -0.60, z: 0.48 }), radius: 0.36, weight: 0.70 },

  // Eastern Archipelago ("Sunburst Isle" sweeping dramatically inward on the right!)
  { center: normalize({ x: 0.82, y: 0.24, z: 0.50 }), radius: 0.42, weight: 0.88 },
  { center: normalize({ x: 0.50, y: 0.16, z: 0.84 }), radius: 0.30, weight: 0.70 }, // Dramatic eastern peninsula
  { center: normalize({ x: 0.84, y: -0.32, z: 0.42 }), radius: 0.44, weight: 0.90 },
  { center: normalize({ x: 0.58, y: 0.52, z: 0.62 }), radius: 0.26, weight: 0.50 },
  // Small charming mid-sea islet
  { center: normalize({ x: -0.32, y: 0.44, z: 0.82 }), radius: 0.18, weight: 0.62 },

  // Southern Lantern Atoll (organic curving bottom islands)
  { center: normalize({ x: -0.24, y: -0.84, z: 0.46 }), radius: 0.40, weight: 0.82 },
  { center: normalize({ x: 0.34, y: -0.78, z: 0.48 }), radius: 0.40, weight: 0.82 },
  { center: normalize({ x: 0.48, y: -0.56, z: 0.68 }), radius: 0.26, weight: 0.64 },

  // Back hemisphere lush archipelagos for 360° flight
  { center: normalize({ x: -0.45, y: 0.38, z: -0.80 }), radius: 0.56, weight: 0.94 },
  { center: normalize({ x: 0.42, y: -0.32, z: -0.85 }), radius: 0.58, weight: 0.96 },
  { center: normalize({ x: 0.08, y: 0.55, z: -0.82 }), radius: 0.42, weight: 0.66 },
  { center: normalize({ x: -0.18, y: -0.58, z: -0.78 }), radius: 0.36, weight: 0.62 },

  // Navigable ocean straits connecting the front hero bay seamlessly to the outer globe ocean
  // (ensures 100% of open water forms one connected sea so the boat can roam everywhere!)
  { center: normalize({ x: 0.05, y: -0.83, z: 0.55 }), radius: 0.20, weight: -0.72 },   // Southern Strait (Pyramid–Courtyard)
  { center: normalize({ x: -0.43, y: 0.77, z: 0.47 }), radius: 0.21, weight: -0.76 },   // North-West Strait (Observatory–Lighthouse 0)
  { center: normalize({ x: 0.71, y: -0.47, z: 0.53 }), radius: 0.23, weight: -0.74 },   // South-East Strait (below Sunburst Isle)
  // Widen pinched sandy bars near front-bay wind vortices so sailing inside the bay never snags
  { center: normalize({ x: -0.37, y: 0.43, z: 0.82 }), radius: 0.16, weight: -0.46 },
  { center: normalize({ x: 0.40, y: 0.17, z: 0.90 }), radius: 0.16, weight: -0.42 },
];

/** Hand-sculpted spherical continent lobes layered with multi-octave rocky ridges & organic coves. */
export function sampleRawElevation(dir: Vec3, offsets: [number, number, number, number]): number {
  const n = normalize(dir);
  const [ox, oy, oz, warpAmt] = offsets;
  const wx = fbm3(n.x * 2.2 + ox, n.y * 2.2 + oy, n.z * 2.2 + oz) * warpAmt * 0.92;
  const wy = fbm3(n.x * 2.2 + oy + 5.2, n.y * 2.2 + oz + 1.3, n.z * 2.2 + ox) * warpAmt * 0.92;
  const wz = fbm3(n.x * 2.2 + oz + 9.1, n.y * 2.2 + ox, n.z * 2.2 + oy + 2.8) * warpAmt * 0.92;
  const detail = fbm3((n.x + wx) * 3.2 + ox, (n.y + wy) * 3.2 + oy, (n.z + wz) * 3.2 + oz) * 0.42;
  // Crisp higher-frequency ridge detail breaks up smooth clay hills into real sculpted terrain!
  const ridgeBase = Math.abs(valueNoise3((n.x + wx) * 6.8 + oy, (n.y + wy) * 6.8 + oz, (n.z + wz) * 6.8 + ox));
  const ridge = (1.0 - ridgeBase * ridgeBase) * 0.14 - 0.05;
  const micro = valueNoise3(n.x * 13.5 + oz, n.y * 13.5 + ox, n.z * 13.5 + oy) * 0.045;

  let macro = -0.35;
  for (const lobe of SCULPTED_LOBES) {
    const d = angularDistance(n, lobe.center);
    if (d < lobe.radius * 1.35) {
      const t = d / lobe.radius;
      macro += Math.exp(-t * t * 1.85) * lobe.weight;
    }
  }
  return macro + detail + ridge + micro;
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

  // Continuous signed profile: smooth sloped shore on land, shallow shelf curving gently into the sea.
  // Signed depth (GLOBE_RADIUS - radius) is exact for the ocean shader; volcano adds on top unchanged.
  const signed = raw - seaLevelThreshold;
  let base: number;
  if (signed >= 0) {
    base = (signed / (1 + signed * 0.1)) * SIZES.hillMaxHeight * 2.15;
  } else {
    const t = Math.min(1, -signed * 2.8);
    base = -Math.pow(t, 1.45) * 2.2;
  }
  return GLOBE_RADIUS + base + volcano;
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
  const targetLandFraction = 0.34;
  const seaLevelThreshold = elevations[Math.floor(elevations.length * (1 - targetLandFraction))];

  const isAboveWater = (d: Vec3) => sampleRawElevation(d, noiseOffsets) > seaLevelThreshold + 0.025;
  const isShoreBand = (d: Vec3) => {
    const e = sampleRawElevation(d, noiseOffsets);
    return e > seaLevelThreshold + 0.008 && e < seaLevelThreshold + 0.11;
  };
  const isWater = (d: Vec3) => sampleRawElevation(d, noiseOffsets) < seaLevelThreshold - 0.02;

  // Hand-anchored scenic landmarks aligned to the sculpted globe silhouette:
  // Snap a target hint to the nearest valid spot matching `predicate`.
  const snapNear = (hint: Vec3, maxStep: number, predicate: (d: Vec3) => boolean): Vec3 => {
    const base = normalize(hint);
    if (predicate(base)) return base;
    const f = tangentFrame(base, { x: 0.2, y: 0.9, z: 0.1 });
    for (let rad = 0.04; rad <= maxStep; rad += 0.04) {
      for (let s = 0; s < 16; s++) {
        const ang = (s / 16) * Math.PI * 2;
        const c = normalize(
          add(base, add(scale(f.forward, Math.cos(ang) * rad), scale(f.right, Math.sin(ang) * rad))),
        );
        if (predicate(c)) return c;
      }
    }
    return pickDir(rng, reserved, 0.35, predicate);
  };

  // Volcano crowns the upper-right Northern Crown skyline (sparks glow against aurora night!)
  const volcanoDir = snapNear({ x: 0.38, y: 0.80, z: 0.42 }, 0.35, (d) =>
    sampleRawElevation(d, noiseOffsets) > seaLevelThreshold + 0.14,
  );
  const reserved: Vec3[] = [volcanoDir];

  const surfaceAt = (d: Vec3) => sampleSurfaceRadius(d, noiseOffsets, seaLevelThreshold, volcanoDir);
  const slopeAt = (d: Vec3) => sampleSlope(d, noiseOffsets, seaLevelThreshold, volcanoDir);
  const clearOfVolcano = (d: Vec3, min = RATIOS.volcanoRadiusAngle + 0.1) =>
    angularDistance(d, volcanoDir) > min;

  // 3 Coastal lighthouses framed clearly on outer headlands (left bay, right cliff, back horizon!)
  const lighthouseDir = snapNear({ x: -0.82, y: 0.18, z: 0.54 }, 0.45, (d) =>
    isShoreBand(d) && clearOfVolcano(d) && slopeAt(d) < 0.78,
  );
  reserved.push(lighthouseDir);

  const extraLighthouses: Vec3[] = [
    snapNear({ x: 0.80, y: -0.18, z: 0.56 }, 0.45, (d) =>
      isShoreBand(d) && clearOfVolcano(d) && slopeAt(d) < 0.78 && angularDistance(d, lighthouseDir) > 0.9,
    ),
    snapNear({ x: -0.35, y: 0.18, z: -0.92 }, 0.55, (d) =>
      isShoreBand(d) && clearOfVolcano(d) && slopeAt(d) < 0.78,
    ),
  ];
  reserved.push(...extraLighthouses);

  // Observatory crowns the upper-left Northern Crown skyline
  const observatoryDir = snapNear({ x: -0.24, y: 0.88, z: 0.38 }, 0.38, (d) =>
    isAboveWater(d) && clearOfVolcano(d),
  );
  reserved.push(observatoryDir);

  // Stepped pyramid anchors the Southern Lantern Atoll
  const pyramidDir = snapNear({ x: 0.28, y: -0.80, z: 0.50 }, 0.42, (d) =>
    isAboveWater(d) && clearOfVolcano(d) && slopeAt(d) < 0.58,
  );
  reserved.push(pyramidDir);

  const courtyardDir = snapNear({ x: -0.24, y: -0.82, z: 0.48 }, 0.42, (d) =>
    isAboveWater(d) && clearOfVolcano(d) && slopeAt(d) < 0.55 && angularDistance(d, pyramidDir) > 0.32,
  );
  reserved.push(courtyardDir);

  // Twin windmills frame the upper-left skyline & eastern ridge
  const windmillCenter = snapNear({ x: 0.04, y: 0.94, z: 0.28 }, 0.42, (d) =>
    isAboveWater(d) && clearOfVolcano(d) && angularDistance(d, observatoryDir) > 0.2,
  );
  reserved.push(windmillCenter);
  const windmills: PlacedProp[] = [0, 1].map((i) => {
    const offset = i === 0 ? { x: 0, y: 0, z: 0 } : scale(tangentDir(windmillCenter, rng), 0.1);
    const dir = normalize(add(windmillCenter, offset));
    return { dir, radius: surfaceAt(dir), scale: i === 0 ? 1.08 : 0.92, yaw: rng() * Math.PI * 2, variant: i };
  });

  // 4 hand-anchored coastal villages nestled in scenic bays across the globe!
  const villageHints: Vec3[] = [
    { x: -0.78, y: -0.14, z: 0.58 }, // Main Harbor Reach cove (front-left)
    { x: 0.78, y: 0.22, z: 0.56 },   // Sunburst Isle cove (front-right)
    { x: -0.58, y: -0.52, z: 0.58 }, // Lower-left coastal bluff
    { x: 0.40, y: -0.26, z: -0.86 }, // Back-hemisphere bay
  ];
  const villages: VillageData[] = [];
  for (let v = 0; v < COUNTS.villages; v++) {
    const center = snapNear(villageHints[v % villageHints.length], 0.45, (d) => {
      const e = sampleRawElevation(d, noiseOffsets);
      return (
        e > seaLevelThreshold + 0.045 &&
        e < seaLevelThreshold + 0.45 &&
        clearOfVolcano(d) &&
        slopeAt(d) < 0.75 &&
        reserved.every((prev) => angularDistance(prev, d) > 0.22)
      );
    });
    reserved.push(center);
    const count =
      COUNTS.housesPerVillageMin +
      Math.floor(rng() * (COUNTS.housesPerVillageMax - COUNTS.housesPerVillageMin + 1));
    const houses: PlacedProp[] = [];
    for (let h = 0; h < count; h++) {
      let placed = center;
      for (let attempt = 0; attempt < 48; attempt++) {
        const ang = rng() * Math.PI * 2;
        const dist = 0.018 + rng() * 0.085;
        const f = tangentFrame(center, { x: 1, y: 0, z: 0 });
        const candidate = normalize(
          add(center, add(scale(f.forward, Math.cos(ang) * dist), scale(f.right, Math.sin(ang) * dist))),
        );
        if (!isAboveWater(candidate)) continue;
        if (houses.some((prev) => angularDistance(prev.dir, candidate) < 0.022)) continue;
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

    // Find the NEAREST shoreline water point from this village center so the dock actually sits on the coast!
    let dockDir = center;
    let dockForward = tangentFrame(center, { x: 0, y: 0, z: 1 }).forward;
    const vFrame = tangentFrame(center, { x: 0.3, y: 0.5, z: 0.8 });
    let bestDist = Infinity;
    for (let s = 0; s < 24; s++) {
      const ang = (s / 24) * Math.PI * 2;
      const outDir = normalize(
        add(scale(vFrame.forward, Math.cos(ang)), scale(vFrame.right, Math.sin(ang))),
      );
      for (let d = 0.04; d <= 0.62; d += 0.02) {
        const sample = normalize(add(center, scale(outDir, d)));
        if (isWater(sample)) {
          if (d < bestDist) {
            bestDist = d;
            dockDir = sample;
            dockForward = outDir;
          }
          break;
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

  // Dense lush conifer groves (~2400 slender pines hugging ridges in tight organic clusters!)
  const pines: PlacedProp[] = [];
  const groveCenters: Vec3[] = [];
  for (let g = 0; g < 40; g++) {
    groveCenters.push(pickDir(rng, groveCenters, 0.13, (d) => isAboveWater(d) && clearOfLandmarks(d), 140));
  }
  for (let i = 0; i < COUNTS.pineTrees; i++) {
    const useGrove = rng() < 0.9;
    let dir: Vec3 | null = null;
    let groveDist = 0.08;
    for (let attempt = 0; attempt < 28; attempt++) {
      let c: Vec3;
      if (useGrove) {
        const gc = groveCenters[Math.floor(rng() * groveCenters.length)];
        // Bias scatter toward grove heart (power curve = denser core, soft tapered edge)
        const jitter = 0.008 + Math.pow(rng(), 1.35) * 0.14;
        groveDist = jitter;
        const t = tangentDir(gc, rng);
        c = normalize(add(gc, scale(t, jitter)));
      } else {
        c = randomSphereDir(rng);
        groveDist = 0.1;
      }
      if (!isAboveWater(c) || !clearOfLandmarks(c)) continue;
      if (sampleRawElevation(c, noiseOffsets) < seaLevelThreshold + 0.025) continue;
      dir = c;
      break;
    }
    if (!dir) continue;
    // Mature taller trees cluster inside grove centers; shorter saplings taper naturally at edges
    const edgeFactor = Math.max(0.66, 1.0 - groveDist * 2.1);
    const baseScale = SIZES.pineMinHeight + rng() * (SIZES.pineMaxHeight - SIZES.pineMinHeight);
    pines.push({
      dir,
      radius: surfaceAt(dir),
      scale: baseScale * edgeFactor,
      yaw: rng() * Math.PI * 2,
      variant: Math.floor(rng() * 5),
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

  // Low-poly rocks (~110): bias 65% along rocky coastlines so beaches/cliffs break sharply into the sea!
  const rocks: PlacedProp[] = [];
  for (let i = 0; i < COUNTS.rocks * 10 && rocks.length < COUNTS.rocks; i++) {
    const c = randomSphereDir(rng);
    const wantCoastal = rocks.length < Math.floor(COUNTS.rocks * 0.65);
    const e = sampleRawElevation(c, noiseOffsets);
    if (wantCoastal) {
      if (e < seaLevelThreshold - 0.015 || e > seaLevelThreshold + 0.085) continue;
    } else if (!isAboveWater(c)) {
      continue;
    }
    if (angularDistance(c, volcanoDir) < RATIOS.volcanoCraterAngle * 2.2) continue;
    if (villages.some((v) => angularDistance(c, v.center) < 0.095)) continue;
    rocks.push({
      dir: c,
      radius: Math.max(GLOBE_RADIUS - 0.05, surfaceAt(c)),
      scale: (wantCoastal ? 1.15 : 1.0) * (SIZES.rockMinRadius + rng() * (SIZES.rockMaxRadius - SIZES.rockMinRadius)),
      yaw: rng() * Math.PI * 2,
      variant: Math.floor(rng() * 3),
    });
  }

  // Hot-air balloons (paired near scenic island ridges for balanced framing!)
  const balloonHints: Vec3[] = [
    { x: -0.58, y: 0.78, z: 0.24 }, // paired left-upper sky
    { x: -0.46, y: 0.84, z: 0.28 },
    { x: 0.76, y: 0.62, z: 0.18 },  // eastern sunlit sky
    { x: 0.82, y: 0.52, z: 0.22 },
    { x: -0.92, y: -0.26, z: 0.24 },
    { x: 0.88, y: -0.44, z: 0.18 },
    { x: -0.35, y: 0.62, z: -0.70 },
    { x: 0.55, y: 0.42, z: -0.72 },
    { x: -0.22, y: -0.72, z: -0.66 },
    { x: 0.42, y: -0.58, z: -0.69 },
  ];
  const balloons: BalloonData[] = balloonHints.slice(0, COUNTS.balloons).map((h, i) => ({
    dir: normalize(h),
    altitude: SIZES.balloonMinAlt + rng() * (SIZES.balloonMaxAlt - SIZES.balloonMinAlt),
    variant: i % 4,
    phase: rng() * Math.PI * 2,
  }));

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

  // Scenic boat spawn: guaranteed clear open bay water just past the village dock, facing out along the coast!
  const anchorVillage = villages[0];
  let boatDir = normalize(add(anchorVillage.dockDir, scale(anchorVillage.dockForward, 0.085)));
  for (let step = 0.05; step <= 0.55; step += 0.025) {
    const cand = normalize(add(anchorVillage.dockDir, scale(anchorVillage.dockForward, step)));
    if (sampleRawElevation(cand, noiseOffsets) < seaLevelThreshold - 0.065) {
      boatDir = cand;
      break;
    }
  }
  const boatForward = tangentFrame(boatDir, anchorVillage.dockForward).forward;

  const negBoatForward = scale(boatForward, -1);
  const clearOfBoatPath = (dir: Vec3) => {
    const along = Math.atan2(
      dir.x * negBoatForward.x + dir.y * negBoatForward.y + dir.z * negBoatForward.z,
      dir.x * boatDir.x + dir.y * boatDir.y + dir.z * boatDir.z,
    );
    const t = Math.max(0, Math.min(0.11, along));
    const closest = normalize(add(scale(boatDir, Math.cos(t)), scale(negBoatForward, Math.sin(t))));
    return angularDistance(dir, closest) > 0.045;
  };
  for (const arr of [pines, palms, bushes]) {
    const kept = arr.filter((prop) => clearOfBoatPath(prop.dir));
    arr.splice(0, arr.length, ...kept);
  }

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
    extraLighthouses,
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
