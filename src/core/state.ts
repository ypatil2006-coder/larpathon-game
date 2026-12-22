import {
  angularDistance,
  createRng,
  isLand,
  randomSphereDir,
  stepOnSphere,
  tangentFrame,
  type Vec3,
} from './sphere.ts';
import type { SaveData, VehicleMode } from './storage.ts';

export type GamePhase = 'title' | 'playing' | 'cleared' | 'freeroam';
export type TargetKind = 'ring' | 'lantern' | 'wisp' | 'storm';

export interface WorldTarget {
  id: number;
  kind: TargetKind;
  dir: Vec3;
  /** Offset above GLOBE_RADIUS. */
  altitude: number;
  label: string;
  cleared: boolean;
  /** Angular hit radius in radians. */
  hitAngle: number;
  /** Optional orientation tangent (used by sky rings). */
  forward: Vec3;
}

export interface ModeConfig {
  id: VehicleMode;
  name: string;
  shortLabel: string;
  role: string;
  altitude: number;
  baseSpeed: number;
  minSpeed: number;
  maxSpeed: number;
  turnRate: number;
  pulseRangeAngle: number;
  accent: string;
}

export const GLOBE_RADIUS = 12;
export const MAX_DT = 0.05;
export const PULSE_COOLDOWN = 2.0;

export const MODE_CONFIGS: Record<VehicleMode, ModeConfig> = {
  biplane: {
    id: 'biplane',
    name: 'Biplane',
    shortLabel: 'Fly',
    role: 'Clear sky rings & break storm clouds',
    altitude: 2.35,
    baseSpeed: 0.42,
    minSpeed: 0.22,
    maxSpeed: 0.66,
    turnRate: 2.15,
    pulseRangeAngle: 0.42,
    accent: '#5ce1e6',
  },
  boat: {
    id: 'boat',
    name: 'Fishing Boat',
    shortLabel: 'Drift',
    role: 'Slow down on the ocean & gather lanterns',
    altitude: 0.14,
    baseSpeed: 0.25,
    minSpeed: 0.0,
    maxSpeed: 0.42,
    turnRate: 2.4,
    pulseRangeAngle: 0.38,
    accent: '#ffd166',
  },
  carpet: {
    id: 'carpet',
    name: 'Cloud Carpet',
    shortLabel: 'Float',
    role: 'Glide high & collect starlight wisps',
    altitude: 3.45,
    baseSpeed: 0.34,
    minSpeed: 0.08,
    maxSpeed: 0.56,
    turnRate: 2.65,
    pulseRangeAngle: 0.48,
    accent: '#c792ea',
  },
};

export const STRESSOR_LABELS = [
  'Deadlines',
  'Exams',
  'Assignments',
  'Notifications',
  'Sleep Debt',
  'Overthinking',
] as const;

export const REMINDER_NOTES = [
  'Deep breath in. Let the shoulders drop.',
  'One small step beats staring at the whole mountain.',
  'Drink a sip of water — your brain will thank you.',
  'You are allowed to pause without guilt.',
  'Progress counts, even on messy days.',
  'Close two noisy tabs. Keep the quiet one.',
  'Rest is part of the work, not a failure.',
  'Unclench your jaw. Exhale slowly.',
  'Tomorrow can wait five quiet minutes.',
  'Look how much brighter the sky already feels.',
] as const;

export interface InputSnapshot {
  forward: number;
  turn: number;
  pulsePressed: boolean;
  modeSwitch: VehicleMode | null;
}

export type GameEvent =
  | { type: 'clearedTarget'; target: WorldTarget; note: string }
  | { type: 'pulse'; dir: Vec3; altitude: number; color: string; clearedCount: number }
  | { type: 'modeChanged'; mode: VehicleMode }
  | { type: 'dayCleared'; elapsed: number; isBest: boolean }
  | { type: 'calmBoost' };

export interface GameState {
  phase: GamePhase;
  seed: number;
  elapsed: number;
  mode: VehicleMode;
  playerUp: Vec3;
  playerForward: Vec3;
  playerRight: Vec3;
  playerAltitude: number;
  speed: number;
  bankAngle: number;
  boostTimer: number;
  pulseCooldown: number;
  pulseVisualTimer: number;
  /** Gentle fog veil when inside an active storm (never game-over). */
  fogIntensity: number;
  targets: WorldTarget[];
  clarity: number;
  activeNote: string;
  noteTimer: number;
  noteIndex: number;
  muted: boolean;
  /** Mirror of persisted local progress for UI display. */
  daysCleared: number;
  bestTimeSec: number | null;
  totalCalmSec: number;
  totalClearedItems: number;
  newBestThisRun: boolean;
  /** Last run stats on clear modal. */
  lastClearTimeSec: number;
}

export function clampDt(rawDt: number): number {
  if (!Number.isFinite(rawDt) || rawDt <= 0) return 0;
  return rawDt > MAX_DT ? MAX_DT : rawDt;
}

function pickWellSeparated(
  rng: () => number,
  existing: WorldTarget[],
  minAngle: number,
  predicate?: (dir: Vec3) => boolean,
): Vec3 {
  for (let i = 0; i < 160; i++) {
    const candidate = randomSphereDir(rng);
    if (predicate && !predicate(candidate)) continue;
    let ok = true;
    for (const item of existing) {
      if (angularDistance(candidate, item.dir) < minAngle) {
        ok = false;
        break;
      }
    }
    if (ok) return candidate;
  }
  return randomSphereDir(rng);
}

export function generateTargets(seed: number): WorldTarget[] {
  const rng = createRng(seed * 7919 + 137);
  const targets: WorldTarget[] = [];
  let id = 1;

  // 6 storm clouds (student stressors)
  for (let i = 0; i < STRESSOR_LABELS.length; i++) {
    const dir = pickWellSeparated(rng, targets, 0.56);
    const frame = tangentFrame(dir, { x: rng() - 0.5, y: rng() - 0.5, z: rng() - 0.5 });
    targets.push({
      id: id++,
      kind: 'storm',
      dir: frame.up,
      altitude: 2.35 + (i % 2) * 0.45,
      label: STRESSOR_LABELS[i],
      cleared: false,
      hitAngle: 0.25,
      forward: frame.forward,
    });
  }

  // 5 breath sky rings (biplane sweet spot)
  for (let i = 0; i < 5; i++) {
    const dir = pickWellSeparated(rng, targets, 0.48);
    const frame = tangentFrame(dir, { x: rng() - 0.5, y: rng() - 0.5, z: rng() - 0.5 });
    targets.push({
      id: id++,
      kind: 'ring',
      dir: frame.up,
      altitude: 2.35,
      label: 'Breath Ring',
      cleared: false,
      hitAngle: 0.23,
      forward: frame.forward,
    });
  }

  // 4 ocean lanterns (fishing boat sweet spot — strictly over water!)
  for (let i = 0; i < 4; i++) {
    const dir = pickWellSeparated(rng, targets, 0.45, (d) => !isLand(d));
    const frame = tangentFrame(dir, { x: 1, y: 0, z: 0 });
    targets.push({
      id: id++,
      kind: 'lantern',
      dir: frame.up,
      altitude: 0.28,
      label: 'Quiet Lantern',
      cleared: false,
      hitAngle: 0.24,
      forward: frame.forward,
    });
  }

  // 3 starlight wisps (cloud carpet sweet spot — high above islands/ocean)
  for (let i = 0; i < 3; i++) {
    const dir = pickWellSeparated(rng, targets, 0.65);
    const frame = tangentFrame(dir, { x: 0, y: 0, z: 1 });
    targets.push({
      id: id++,
      kind: 'wisp',
      dir: frame.up,
      altitude: 3.45,
      label: 'Starlight Wisp',
      cleared: false,
      hitAngle: 0.24,
      forward: frame.forward,
    });
  }

  return targets;
}

export function computeClarity(targets: WorldTarget[]): number {
  if (targets.length === 0) return 1;
  let cleared = 0;
  for (const t of targets) {
    if (t.cleared) cleared++;
  }
  return cleared / targets.length;
}

export function countByKind(targets: WorldTarget[], kind: TargetKind): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const t of targets) {
    if (t.kind !== kind) continue;
    total++;
    if (t.cleared) done++;
  }
  return { done, total };
}

export function createInitialState(save: SaveData): GameState {
  const startFrame = tangentFrame({ x: 0.12, y: 0.78, z: 0.61 }, { x: 0.9, y: -0.2, z: 0.3 });
  const mode = save.lastMode;
  const targets = generateTargets(save.daySeed);
  return {
    phase: 'title',
    seed: save.daySeed,
    elapsed: 0,
    mode,
    playerUp: startFrame.up,
    playerForward: startFrame.forward,
    playerRight: startFrame.right,
    playerAltitude: MODE_CONFIGS[mode].altitude,
    speed: MODE_CONFIGS[mode].baseSpeed,
    bankAngle: 0,
    boostTimer: 0,
    pulseCooldown: 0,
    pulseVisualTimer: 0,
    fogIntensity: 0,
    targets,
    clarity: 0,
    activeNote: '',
    noteTimer: 0,
    noteIndex: 0,
    muted: save.muted,
    daysCleared: save.daysCleared,
    bestTimeSec: save.bestTimeSec,
    totalCalmSec: save.totalCalmSec,
    totalClearedItems: save.totalClearedItems,
    newBestThisRun: false,
    lastClearTimeSec: 0,
  };
}

export function startNewDay(state: GameState, nextSeed?: number): GameState {
  const seed = nextSeed ?? state.seed + 1;
  const startFrame = tangentFrame({ x: 0.12, y: 0.78, z: 0.61 }, { x: 0.9, y: -0.2, z: 0.3 });
  const targets = generateTargets(seed);
  return {
    ...state,
    phase: 'playing',
    seed,
    elapsed: 0,
    playerUp: startFrame.up,
    playerForward: startFrame.forward,
    playerRight: startFrame.right,
    playerAltitude: MODE_CONFIGS[state.mode].altitude,
    speed: MODE_CONFIGS[state.mode].baseSpeed,
    bankAngle: 0,
    boostTimer: 0,
    pulseCooldown: 0,
    pulseVisualTimer: 0,
    fogIntensity: 0,
    targets,
    clarity: 0,
    activeNote: 'Stormy headspace ahead. Fly, drift, or float to clear the sky.',
    noteTimer: 4.5,
    newBestThisRun: false,
  };
}

export function beginPlayFromTitle(state: GameState): GameState {
  if (state.phase !== 'title') return state;
  return {
    ...state,
    phase: 'playing',
    activeNote: 'Fly through Breath Rings or press Space to exhale the fog.',
    noteTimer: 4.5,
  };
}

export function enterFreeRoam(state: GameState): GameState {
  return {
    ...state,
    phase: 'freeroam',
    activeNote: 'Enjoy the clear sky as long as you want.',
    noteTimer: 4.0,
  };
}

export function switchMode(state: GameState, mode: VehicleMode): GameState {
  if (state.mode === mode) return state;
  return {
    ...state,
    mode,
    speed: Math.min(MODE_CONFIGS[mode].maxSpeed, Math.max(MODE_CONFIGS[mode].minSpeed, state.speed)),
  };
}

export function toSaveData(state: GameState): SaveData {
  return {
    version: 1,
    daysCleared: state.daysCleared,
    bestTimeSec: state.bestTimeSec,
    totalCalmSec: state.totalCalmSec,
    totalClearedItems: state.totalClearedItems,
    muted: state.muted,
    lastMode: state.mode,
    daySeed: state.seed,
  };
}

export function stepGame(
  state: GameState,
  input: InputSnapshot,
  rawDt: number,
): { state: GameState; events: GameEvent[] } {
  const dt = clampDt(rawDt);
  const events: GameEvent[] = [];
  if (dt === 0) return { state, events };

  let next = state;

  // Ambient orbit on title screen so the opening frame feels alive immediately.
  if (next.phase === 'title') {
    const moved = stepOnSphere(next.playerUp, next.playerForward, 0.14, 0.12 * dt, dt);
    return {
      state: {
        ...next,
        playerUp: moved.up,
        playerForward: moved.forward,
        playerRight: moved.right,
        playerAltitude: next.playerAltitude + (MODE_CONFIGS[next.mode].altitude - next.playerAltitude) * Math.min(1, dt * 4),
      },
      events,
    };
  }

  // Handle mode switching during active play / cleared / freeroam.
  if (input.modeSwitch && input.modeSwitch !== next.mode) {
    next = switchMode(next, input.modeSwitch);
    events.push({ type: 'modeChanged', mode: next.mode });
  }

  const cfg = MODE_CONFIGS[next.mode];

  // Smooth altitude interpolation toward vehicle cruising layer.
  const targetAlt = cfg.altitude;
  const playerAltitude = next.playerAltitude + (targetAlt - next.playerAltitude) * Math.min(1, dt * 4.5);

  // Speed & gentle banking feel.
  let boostTimer = Math.max(0, next.boostTimer - dt);
  let speedGoal = cfg.baseSpeed;
  if (input.forward > 0) speedGoal = cfg.maxSpeed;
  else if (input.forward < 0) speedGoal = cfg.minSpeed;
  if (boostTimer > 0) speedGoal += 0.24;

  const speed = next.speed + (speedGoal - next.speed) * Math.min(1, dt * 4.2);
  const bankTarget = -input.turn * 0.42;
  const bankAngle = next.bankAngle + (bankTarget - next.bankAngle) * Math.min(1, dt * 6.5);

  const moved = stepOnSphere(next.playerUp, next.playerForward, speed, input.turn * cfg.turnRate * dt, dt);

  let pulseCooldown = Math.max(0, next.pulseCooldown - dt);
  let pulseVisualTimer = Math.max(0, next.pulseVisualTimer - dt);
  let fogIntensity = next.fogIntensity;
  let activeNote = next.activeNote;
  let noteTimer = Math.max(0, next.noteTimer - dt);
  let noteIndex = next.noteIndex;
  let totalClearedItems = next.totalClearedItems;
  let targets = next.targets;
  let didMutateTargets = false;

  const markCleared = (idx: number) => {
    if (!didMutateTargets) {
      targets = next.targets.slice();
      didMutateTargets = true;
    }
    const target = { ...targets[idx], cleared: true };
    targets[idx] = target;
    totalClearedItems++;
    const note =
      target.kind === 'storm'
        ? `${target.label} cleared — ${REMINDER_NOTES[noteIndex % REMINDER_NOTES.length]}`
        : REMINDER_NOTES[noteIndex % REMINDER_NOTES.length];
    noteIndex++;
    activeNote = note;
    noteTimer = 4.6;
    events.push({ type: 'clearedTarget', target, note });
    return target;
  };

  // Exhale / Calm Pulse dissolves nearby storm clouds & boosts gently.
  if (input.pulsePressed && pulseCooldown <= 0) {
    pulseCooldown = PULSE_COOLDOWN;
    pulseVisualTimer = 0.9;
    boostTimer = Math.max(boostTimer, 0.85);
    fogIntensity = Math.max(0, fogIntensity - 0.65);

    let clearedCount = 0;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (t.cleared) continue;
      if (angularDistance(moved.up, t.dir) <= cfg.pulseRangeAngle) {
        markCleared(i);
        clearedCount++;
      }
    }
    events.push({
      type: 'pulse',
      dir: moved.up,
      altitude: playerAltitude,
      color: cfg.accent,
      clearedCount,
    });
  }

  // Passive collection & gentle storm-fog interaction while moving.
  let insideStorm = false;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (t.cleared) continue;
    const ang = angularDistance(moved.up, t.dir);
    if (t.kind === 'storm') {
      // Flying straight into a storm cloud either clears it (during boost/exhale) or gently fogs view.
      if (ang <= t.hitAngle) {
        if (boostTimer > 0) {
          markCleared(i);
          events.push({ type: 'calmBoost' });
        } else {
          insideStorm = true;
        }
      }
    } else if (ang <= t.hitAngle) {
      markCleared(i);
      if (t.kind === 'ring') {
        boostTimer = Math.max(boostTimer, 1.0);
        events.push({ type: 'calmBoost' });
      }
    }
  }

  if (insideStorm) {
    fogIntensity = Math.min(0.68, fogIntensity + dt * 0.42);
  } else {
    fogIntensity = Math.max(0, fogIntensity - dt * 0.5);
  }

  const clarity = computeClarity(targets);
  let phase = next.phase;
  let elapsed = next.elapsed;
  let totalCalmSec = next.totalCalmSec;
  let daysCleared = next.daysCleared;
  let bestTimeSec = next.bestTimeSec;
  let newBestThisRun = next.newBestThisRun;
  let lastClearTimeSec = next.lastClearTimeSec;

  if (phase === 'playing') {
    elapsed += dt;
    totalCalmSec += dt;
    if (clarity >= 1) {
      phase = 'cleared';
      daysCleared += 1;
      lastClearTimeSec = elapsed;
      if (bestTimeSec === null || elapsed < bestTimeSec) {
        bestTimeSec = elapsed;
        newBestThisRun = true;
      }
      activeNote = 'The sky is clear. Take one slow breath before heading back.';
      noteTimer = 6.0;
      events.push({ type: 'dayCleared', elapsed, isBest: newBestThisRun });
    }
  } else if (phase === 'freeroam') {
    totalCalmSec += dt;
  }

  if (noteTimer <= 0 && activeNote) {
    activeNote = '';
  }

  return {
    state: {
      ...next,
      phase,
      elapsed,
      playerUp: moved.up,
      playerForward: moved.forward,
      playerRight: moved.right,
      playerAltitude,
      speed,
      bankAngle,
      boostTimer,
      pulseCooldown,
      pulseVisualTimer,
      fogIntensity,
      targets,
      clarity,
      activeNote,
      noteTimer,
      noteIndex,
      daysCleared,
      bestTimeSec,
      totalCalmSec,
      totalClearedItems,
      newBestThisRun,
      lastClearTimeSec,
    },
    events,
  };
}

export function findNearestActiveTarget(state: GameState): WorldTarget | null {
  let best: WorldTarget | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const t of state.targets) {
    if (t.cleared) continue;
    const d = angularDistance(state.playerUp, t.dir);
    if (d < bestDist) {
      bestDist = d;
      best = t;
    }
  }
  return best;
}
