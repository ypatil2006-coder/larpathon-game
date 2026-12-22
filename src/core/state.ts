export type GamePhase = 'title' | 'playing' | 'won' | 'lost';

export interface GameState {
  phase: GamePhase;
  elapsed: number;
  score: number;
  muted: boolean;
}

export const MAX_DT = 0.05;

export function createInitialState(): GameState {
  return {
    phase: 'title',
    elapsed: 0,
    score: 0,
    muted: false,
  };
}

export function clampDt(rawDt: number): number {
  if (!Number.isFinite(rawDt) || rawDt <= 0) return 0;
  return rawDt > MAX_DT ? MAX_DT : rawDt;
}

export function stepGameState(state: GameState, rawDt: number): GameState {
  const dt = clampDt(rawDt);
  if (state.phase !== 'playing' || dt === 0) return state;
  return {
    ...state,
    elapsed: state.elapsed + dt,
  };
}

export function startGame(state: GameState): GameState {
  return {
    ...createInitialState(),
    muted: state.muted,
    phase: 'playing',
  };
}

export function toggleMute(state: GameState): GameState {
  return {
    ...state,
    muted: !state.muted,
  };
}
