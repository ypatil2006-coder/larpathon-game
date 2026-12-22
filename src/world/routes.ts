import {
  add,
  angularDistance,
  createRng,
  normalize,
  scale,
  tangentFrame,
  type Vec3,
} from '../core/sphere.ts';
import { GLOBE_RADIUS, SIZES } from './ratios.ts';
import { sampleRawElevation, type WorldData } from './terrain.ts';

export type CheckpointKind = 'ring' | 'lantern' | 'wisp';

export interface RouteCheckpoint {
  id: number;
  kind: CheckpointKind;
  order: number;
  dir: Vec3;
  forward: Vec3;
  altitude: number;
}

export interface CheckpointRoute {
  routeSeed: number;
  rings: RouteCheckpoint[];
  lanterns: RouteCheckpoint[];
  wisps: RouteCheckpoint[];
}

/** Max spacing between consecutive checkpoints (rad) so the next 2–3 always guide the player cleanly. */
export const GUIDE_STEP_MIN_RAD = 0.16; // ~9.6 units on R=60
export const GUIDE_STEP_MAX_RAD = 0.25; // ~15.0 units on R=60

function stepAlongCurve(
  up: Vec3,
  forward: Vec3,
  stepAngle: number,
  yawTurn: number,
): { up: Vec3; forward: Vec3 } {
  const frame = tangentFrame(up, forward);
  const ct = Math.cos(yawTurn);
  const st = Math.sin(yawTurn);
  const steered = normalize(add(scale(frame.forward, ct), scale(frame.right, st)));
  const ca = Math.cos(stepAngle);
  const sa = Math.sin(stepAngle);
  const nextUp = normalize(add(scale(frame.up, ca), scale(steered, sa)));
  const nextForward = normalize(add(scale(steered, ca), scale(frame.up, -sa)));
  return { up: nextUp, forward: nextForward };
}

/**
 * Generates randomized, tightly-chained checkpoint routes starting right in front of
 * the static world's scenic spawn points so players always visually read the next goal.
 */
export function generateCheckpointRoute(world: WorldData, routeSeed: number): CheckpointRoute {
  const rng = createRng(routeSeed * 31337 + 509);
  let nextId = 1;

  // 1. Biplane sky ring chain (6 rings curving forward right from spawn)
  const rings: RouteCheckpoint[] = [];
  let rState = tangentFrame(world.biplaneDir, world.biplaneForward);
  const firstRingStep = 0.16;
  rState = tangentFrame(
    stepAlongCurve(rState.up, rState.forward, firstRingStep, (rng() - 0.5) * 0.25).up,
    rState.forward,
  );
  for (let i = 0; i < 6; i++) {
    rings.push({
      id: nextId++,
      kind: 'ring',
      order: i + 1,
      dir: rState.up,
      forward: rState.forward,
      altitude: SIZES.biplaneAltitude + 0.5 + Math.sin(i * 1.1) * 0.75,
    });
    const step = GUIDE_STEP_MIN_RAD + rng() * (GUIDE_STEP_MAX_RAD - GUIDE_STEP_MIN_RAD);
    const turn = (rng() - 0.5) * 0.65;
    const moved = stepAlongCurve(rState.up, rState.forward, step, turn);
    rState = tangentFrame(moved.up, moved.forward);
  }

  // 2. Boat ocean lantern chain (5 lanterns staying over water & close enough to guide)
  const lanterns: RouteCheckpoint[] = [];
  let lState = tangentFrame(world.boatDir, world.boatForward);
  const isWater = (d: Vec3) => sampleRawElevation(d, world.noiseOffsets) < world.seaLevelThreshold - 0.025;
  for (let i = 0; i < 5; i++) {
    const step = GUIDE_STEP_MIN_RAD + rng() * (GUIDE_STEP_MAX_RAD - GUIDE_STEP_MIN_RAD - 0.02);
    let bestMoved = stepAlongCurve(lState.up, lState.forward, step, 0);
    // Try gentle headings to hug open water coves cleanly
    const candidateTurns = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4];
    const jitter = (rng() - 0.5) * 0.3;
    for (const baseTurn of candidateTurns) {
      const m = stepAlongCurve(lState.up, lState.forward, step, baseTurn + jitter);
      if (isWater(m.up)) {
        bestMoved = m;
        break;
      }
    }
    lState = tangentFrame(bestMoved.up, bestMoved.forward);
    lanterns.push({
      id: nextId++,
      kind: 'lantern',
      order: i + 1,
      dir: lState.up,
      forward: lState.forward,
      altitude: 0.42,
    });
  }

  // 3. Carpet high-altitude starlight wisp chain (5 wisps sweeping over village & peaks)
  const wisps: RouteCheckpoint[] = [];
  let wState = tangentFrame(world.carpetDir, world.carpetForward);
  for (let i = 0; i < 5; i++) {
    const step = GUIDE_STEP_MIN_RAD + rng() * (GUIDE_STEP_MAX_RAD - GUIDE_STEP_MIN_RAD);
    const turn = (rng() - 0.5) * 0.7;
    const moved = stepAlongCurve(wState.up, wState.forward, step, turn);
    wState = tangentFrame(moved.up, moved.forward);
    wisps.push({
      id: nextId++,
      kind: 'wisp',
      order: i + 1,
      dir: wState.up,
      forward: wState.forward,
      altitude: SIZES.carpetAltitude + 0.35 + (i % 2) * 0.75,
    });
  }

  return { routeSeed, rings, lanterns, wisps };
}

export function maxChainGap(points: RouteCheckpoint[]): number {
  let max = 0;
  for (let i = 1; i < points.length; i++) {
    const d = angularDistance(points[i - 1].dir, points[i].dir);
    if (d > max) max = d;
  }
  return max;
}

export function chainArcLengthUnits(points: RouteCheckpoint[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) {
    sum += angularDistance(points[i - 1].dir, points[i].dir) * GLOBE_RADIUS;
  }
  return sum;
}
