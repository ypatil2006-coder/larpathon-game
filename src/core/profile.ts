import { getBrowserStorage, type StorageLike } from './storage.ts';
import type { VehicleMode } from './storage.ts';

export interface PlayerProfile {
  version: 1;
  name: string;
  selectedMode: VehicleMode;
  freeplay: boolean;
  levels: Record<VehicleMode, number>;
  recentEntries: string[];
}

export const PROFILE_KEY = 'clear-sky:profile:v1';

const ADJECTIVES = ['Quiet', 'Mellow', 'Sleepy', 'Warm', 'Gentle', 'Golden', 'Soft', 'Drift'];
const NOUNS = ['Cloud', 'Lantern', 'Cupcake', 'Harbor', 'Breeze', 'Sparrow', 'Pebble', 'Comet'];

const DEFAULT_ENTRIES = [
  'Quiet Cloud cleared the sky.',
  'Warm Lantern took a slow breather.',
  'Mellow Sparrow drifted past the lighthouse.',
  'Gentle Breeze found the cove route.',
  'Sleepy Pebble enjoyed a quiet orbit.',
];

export function generateCozyName(seed = Math.floor(Math.random() * 10000)): string {
  const adj = ADJECTIVES[Math.abs(seed) % ADJECTIVES.length];
  const noun = NOUNS[Math.abs(seed * 7 + 3) % NOUNS.length];
  return `${adj} ${noun}`;
}

export function createDefaultProfile(): PlayerProfile {
  return {
    version: 1,
    name: generateCozyName(Date.now() % 97),
    selectedMode: 'biplane',
    freeplay: false,
    levels: { biplane: 1, carpet: 1, boat: 1 },
    recentEntries: [...DEFAULT_ENTRIES],
  };
}

function isMode(v: unknown): v is VehicleMode {
  return v === 'biplane' || v === 'carpet' || v === 'boat';
}

export function loadProfile(storage: StorageLike | null = getBrowserStorage()): PlayerProfile {
  const fallback = createDefaultProfile();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(PROFILE_KEY);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;
    const rec = parsed as Record<string, unknown>;
    const lvlRaw = (rec.levels ?? {}) as Record<string, unknown>;
    const cleanLevel = (v: unknown) =>
      typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.floor(v) : 1;
    const entries = Array.isArray(rec.recentEntries)
      ? rec.recentEntries.filter((x): x is string => typeof x === 'string').slice(0, 5)
      : [...DEFAULT_ENTRIES];
    return {
      version: 1,
      name: typeof rec.name === 'string' && rec.name.trim().length > 0 ? rec.name.trim().slice(0, 24) : fallback.name,
      selectedMode: isMode(rec.selectedMode) ? rec.selectedMode : 'biplane',
      freeplay: typeof rec.freeplay === 'boolean' ? rec.freeplay : false,
      levels: {
        biplane: cleanLevel(lvlRaw.biplane),
        carpet: cleanLevel(lvlRaw.carpet),
        boat: cleanLevel(lvlRaw.boat),
      },
      recentEntries: entries.length > 0 ? entries : [...DEFAULT_ENTRIES],
    };
  } catch {
    return fallback;
  }
}

export function saveProfile(profile: PlayerProfile, storage: StorageLike | null = getBrowserStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota or private-mode errors cleanly.
  }
}
