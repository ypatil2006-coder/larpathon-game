export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function v3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function len(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

export function normalize(a: Vec3): Vec3 {
  const l = len(a);
  if (l < 1e-8) return { x: 0, y: 1, z: 0 };
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function angularDistance(a: Vec3, b: Vec3): number {
  const d = Math.max(-1, Math.min(1, dot(normalize(a), normalize(b))));
  return Math.acos(d);
}

/**
 * Orthonormalizes forward vector onto the tangent plane at unit normal `up`,
 * then computes `right = normalize(forward x up)`. Safe everywhere including poles.
 */
export function tangentFrame(up: Vec3, forward: Vec3): { up: Vec3; forward: Vec3; right: Vec3 } {
  const u = normalize(up);
  let proj = add(forward, scale(u, -dot(forward, u)));
  if (len(proj) < 1e-6) {
    const fallback = Math.abs(u.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    proj = cross(fallback, u);
  }
  const f = normalize(proj);
  const r = normalize(cross(f, u));
  return { up: u, forward: f, right: r };
}

/**
 * Advances (up, forward) along a unit sphere using parallel transport with turn rate (rad/s)
 * and angular forward speed (rad/s). Gimbal-lock free.
 */
export function stepOnSphere(
  up: Vec3,
  forward: Vec3,
  angularSpeed: number,
  turnDelta: number,
  dt: number,
): { up: Vec3; forward: Vec3; right: Vec3 } {
  const base = tangentFrame(up, forward);
  // Yaw in the local tangent plane (positive turnDelta turns right).
  const ct = Math.cos(turnDelta);
  const st = Math.sin(turnDelta);
  const steeredForward = normalize(add(scale(base.forward, ct), scale(base.right, st)));

  const arc = angularSpeed * dt;
  const ca = Math.cos(arc);
  const sa = Math.sin(arc);
  const nextUp = normalize(add(scale(base.up, ca), scale(steeredForward, sa)));
  const nextForward = normalize(add(scale(steeredForward, ca), scale(base.up, -sa)));
  return tangentFrame(nextUp, nextForward);
}

/** Deterministic PRNG (mulberry32). */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Generates a unit direction on the sphere well-separated from existing directions. */
export function randomSphereDir(rng: () => number): Vec3 {
  const z = rng() * 2 - 1;
  const theta = rng() * Math.PI * 2;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return { x: r * Math.cos(theta), y: z, z: r * Math.sin(theta) };
}

/** Rough island height field shared between terrain mesh and object placement. */
export function sampleTerrainHeight(dir: Vec3): number {
  const n = normalize(dir);
  const w1 = Math.sin(n.x * 3.1 + 0.5) * Math.cos(n.z * 2.8 - 0.3) * Math.cos(n.y * 2.3 + 0.2);
  const w2 = Math.sin(n.x * 5.7 - n.y * 4.2 + 1.2) * Math.cos(n.z * 5.1 + 0.8) * 0.45;
  const w3 = Math.cos(n.y * 7.2 + n.x * 3.4 - n.z * 4.7) * 0.16;
  const ridge = w1 + w2 + w3;
  // Slightly depress poles to keep inviting ocean channels & balanced island bands.
  const polarPenalty = Math.pow(Math.abs(n.y), 3.2) * 0.42;
  return ridge - polarPenalty;
}

export const LAND_THRESHOLD = 0.24;

export function isLand(dir: Vec3): boolean {
  return sampleTerrainHeight(dir) >= LAND_THRESHOLD;
}

export function landElevation(dir: Vec3): number {
  const h = sampleTerrainHeight(dir);
  if (h < LAND_THRESHOLD) return 0;
  return Math.min(1.65, (h - LAND_THRESHOLD) * 2.35 + 0.16);
}
