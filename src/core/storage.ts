export type VehicleMode = 'biplane' | 'boat' | 'carpet';

export interface SaveData {
  version: 1;
  daysCleared: number;
  bestTimeSec: number | null;
  totalCalmSec: number;
  totalClearedItems: number;
  muted: boolean;
  lastMode: VehicleMode;
  daySeed: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const SAVE_KEY = 'clear-sky:v1';

export function createDefaultSave(): SaveData {
  return {
    version: 1,
    daysCleared: 0,
    bestTimeSec: null,
    totalCalmSec: 0,
    totalClearedItems: 0,
    muted: false,
    lastMode: 'biplane',
    daySeed: 1,
  };
}

function isVehicleMode(v: unknown): v is VehicleMode {
  return v === 'biplane' || v === 'boat' || v === 'carpet';
}

export function loadSaveData(storage?: StorageLike | null): SaveData {
  const fallback = createDefaultSave();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(SAVE_KEY);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;
    const rec = parsed as Record<string, unknown>;
    return {
      version: 1,
      daysCleared:
        typeof rec.daysCleared === 'number' && Number.isFinite(rec.daysCleared) && rec.daysCleared >= 0
          ? Math.floor(rec.daysCleared)
          : 0,
      bestTimeSec:
        typeof rec.bestTimeSec === 'number' && Number.isFinite(rec.bestTimeSec) && rec.bestTimeSec > 0
          ? rec.bestTimeSec
          : null,
      totalCalmSec:
        typeof rec.totalCalmSec === 'number' && Number.isFinite(rec.totalCalmSec) && rec.totalCalmSec >= 0
          ? rec.totalCalmSec
          : 0,
      totalClearedItems:
        typeof rec.totalClearedItems === 'number' &&
        Number.isFinite(rec.totalClearedItems) &&
        rec.totalClearedItems >= 0
          ? Math.floor(rec.totalClearedItems)
          : 0,
      muted: typeof rec.muted === 'boolean' ? rec.muted : false,
      lastMode: isVehicleMode(rec.lastMode) ? rec.lastMode : 'biplane',
      daySeed:
        typeof rec.daySeed === 'number' && Number.isFinite(rec.daySeed) && rec.daySeed >= 1
          ? Math.floor(rec.daySeed)
          : 1,
    };
  } catch {
    return fallback;
  }
}

export function persistSaveData(storage: StorageLike | null | undefined, data: SaveData): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SAVE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function getBrowserStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}
