import type { GameState } from '../core/state.ts';

export interface HudCallbacks {
  onStart: () => void;
  onToggleMute: () => void;
}

export function createHud(root: HTMLElement, callbacks: HudCallbacks) {
  root.innerHTML = `
    <div class="hud-top">
      <div class="hud-pill">
        <div class="hud-title">Larpathon • Tiny Globe</div>
        <div class="hud-sub" id="hud-status">Scaffold live • Ready to build</div>
      </div>
      <div style="display:flex;gap:8px;">
        <button class="hud-btn" id="btn-mute" type="button">Sound: On</button>
        <button class="hud-btn" id="btn-start" type="button">Start</button>
      </div>
    </div>
    <div class="hud-pill" style="align-self:flex-start;">
      <span class="hud-sub">WASD / Arrows to spin • Space action</span>
    </div>
  `;

  const statusEl = root.querySelector<HTMLElement>('#hud-status')!;
  const startBtn = root.querySelector<HTMLButtonElement>('#btn-start')!;
  const muteBtn = root.querySelector<HTMLButtonElement>('#btn-mute')!;

  startBtn.addEventListener('click', callbacks.onStart);
  muteBtn.addEventListener('click', callbacks.onToggleMute);

  return {
    update(state: GameState) {
      statusEl.textContent =
        state.phase === 'playing'
          ? `Playing • ${state.elapsed.toFixed(1)}s`
          : 'Scaffold live • Ready to build';
      startBtn.textContent = state.phase === 'playing' ? 'Restart' : 'Start';
      muteBtn.textContent = state.muted ? 'Sound: Off' : 'Sound: On';
    },
  };
}
