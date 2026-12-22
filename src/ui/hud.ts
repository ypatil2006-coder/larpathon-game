import type { VehicleMode } from '../core/storage.ts';
import type { CameraPreset, LiveGameSnapshot, WeatherMode, WorldStats } from '../world/scene.ts';

export interface HudCallbacks {
  onPreset(preset: CameraPreset): void;
  onSwitchVehicle(mode: VehicleMode): void;
  onExhale(): void;
  onCycleWeather(): void;
  onToggleOrbit(): void;
  onToggleMute(): void;
  onNewRoute(): void;
  onBackToTitle(): void;
  onTouchSteer?(turn: number, forward: number, climb: number): void;
}

const PRESETS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'village', label: 'Village' },
  { id: 'volcano', label: 'Volcano' },
  { id: 'lighthouse', label: 'Lighthouse' },
];

const WEATHER_LABELS: Record<WeatherMode, string> = {
  clear: 'Clear',
  breezy: 'Breeze',
  rain: 'Rain',
  mist: 'Mist',
};

const MODE_LABELS: Record<VehicleMode, string> = {
  biplane: 'Biplane',
  carpet: 'Carpet',
  boat: 'Boat',
};

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export function createHud(root: HTMLElement, callbacks: HudCallbacks) {
  const presetBtnsHtml = PRESETS.map(
    (p) => `<button class="hud-btn preset-btn" data-preset="${p.id}" type="button">${p.label}</button>`,
  ).join('');

  root.innerHTML = `
    <div class="hud-top">
      <div class="hud-quiet-meta">
        <div class="quiet-area">Clear Sky <span class="quiet-timer" id="hud-timer">0:00</span></div>
        <div class="quiet-line" id="hud-counters">◎ Rings 0/6 &nbsp;·&nbsp; ◇ Lanterns 0/5 &nbsp;·&nbsp; ✦ Wisps 0/5</div>
      </div>

      <div class="hud-toast is-hidden" id="hud-toast" role="status" aria-live="polite"></div>

      <div class="hud-actions">
        <button class="hud-btn icon-pill" id="btn-weather" type="button" title="Cycle weather">Breeze</button>
        <button class="hud-btn icon-pill" id="btn-mute" type="button" title="Mute audio (M)">Sound</button>
        <button class="hud-btn icon-pill" id="btn-orbit" type="button" title="Toggle Free Orbit camera (C)">Orbit</button>
        <button class="hud-btn icon-pill accent" id="btn-route" type="button" title="New checkpoint route (R)">Route</button>
        <button class="hud-btn icon-pill" id="btn-menu" type="button">Menu</button>
      </div>
    </div>

    <div class="clear-card is-hidden" id="clear-card" role="dialog" aria-label="Sky Cleared">
      <div class="clear-kicker">Calm Achieved</div>
      <div class="clear-title">Clear Sky!</div>
      <div class="clear-sub" id="clear-summary">All 16 markers gathered locally.</div>
      <div class="clear-actions">
        <button class="hud-btn accent" id="btn-clear-next" type="button">New Route</button>
        <button class="hud-btn" id="btn-clear-free" type="button">Keep Drifting</button>
        <button class="hud-btn" id="btn-clear-menu" type="button">Title Menu</button>
      </div>
    </div>

    <div class="hud-bottom">
      <div class="hud-mode-cluster">
        <button class="hud-btn mode-btn" data-mode="biplane" type="button">1 Biplane</button>
        <button class="hud-btn mode-btn" data-mode="carpet" type="button">2 Carpet</button>
        <button class="hud-btn mode-btn" data-mode="boat" type="button">3 Boat</button>
        <button class="hud-btn exhale-btn" id="btn-exhale" type="button">Exhale</button>
      </div>

      <div class="hud-xp-pill">
        <div class="xp-row">
          <span class="xp-lvl" id="hud-mode-title">LVL 1 · Biplane</span>
          <span class="xp-alt" id="hud-alt">Alt 55m</span>
        </div>
        <div class="hud-bar-track"><div class="hud-bar-fill" id="hud-bar-fill"></div></div>
      </div>

      <div class="hud-pill hud-presets is-hidden" id="orbit-presets">${presetBtnsHtml}</div>

      <div class="hud-controls-legend" aria-label="Controls">
        <div class="legend-heading">CONTROLS</div>
        <div class="legend-row"><kbd>W</kbd> Throttle</div>
        <div class="legend-row"><kbd>S</kbd> Slow / Stop</div>
        <div class="legend-row"><kbd>A</kbd><kbd>D</kbd> Turn</div>
        <div class="legend-row"><kbd>↑</kbd> Climb</div>
        <div class="legend-row"><kbd>Space</kbd> Exhale</div>
      </div>

      <div class="hud-touch-pad" aria-label="Touch steering">
        <button class="hud-btn touch-btn" id="touch-left" type="button" aria-label="Turn left">◀</button>
        <button class="hud-btn touch-btn" id="touch-go" type="button" aria-label="Throttle">W</button>
        <button class="hud-btn touch-btn" id="touch-up" type="button" aria-label="Climb">↑</button>
        <button class="hud-btn touch-btn" id="touch-right" type="button" aria-label="Turn right">▶</button>
      </div>
    </div>
  `;

  const modeTitleEl = root.querySelector<HTMLElement>('#hud-mode-title')!;
  const altEl = root.querySelector<HTMLElement>('#hud-alt')!;
  const timerEl = root.querySelector<HTMLElement>('#hud-timer')!;
  const barFillEl = root.querySelector<HTMLElement>('#hud-bar-fill')!;
  const countersEl = root.querySelector<HTMLElement>('#hud-counters')!;
  const toastEl = root.querySelector<HTMLElement>('#hud-toast')!;
  const weatherBtn = root.querySelector<HTMLButtonElement>('#btn-weather')!;
  const muteBtn = root.querySelector<HTMLButtonElement>('#btn-mute')!;
  const orbitBtn = root.querySelector<HTMLButtonElement>('#btn-orbit')!;
  const orbitPresets = root.querySelector<HTMLElement>('#orbit-presets')!;
  const routeBtn = root.querySelector<HTMLButtonElement>('#btn-route')!;
  const menuBtn = root.querySelector<HTMLButtonElement>('#btn-menu')!;
  const exhaleBtn = root.querySelector<HTMLButtonElement>('#btn-exhale')!;
  const clearCard = root.querySelector<HTMLElement>('#clear-card')!;
  const clearSummary = root.querySelector<HTMLElement>('#clear-summary')!;
  const modeBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('.mode-btn'));
  const presetBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('.preset-btn'));

  let levels: Record<VehicleMode, number> = { biplane: 1, carpet: 1, boat: 1 };
  let isFreeplay = false;
  let dismissedClear = false;

  const setActiveModeBtn = (mode: VehicleMode) => {
    for (const btn of modeBtns) {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    }
  };

  const setActivePreset = (id: CameraPreset) => {
    for (const btn of presetBtns) {
      btn.classList.toggle('active', btn.dataset.preset === id);
    }
    if (id === 'biplane' || id === 'carpet' || id === 'boat') {
      setActiveModeBtn(id);
    }
  };

  for (const btn of modeBtns) {
    btn.addEventListener('click', () => {
      const m = btn.dataset.mode as VehicleMode;
      setActiveModeBtn(m);
      callbacks.onSwitchVehicle(m);
    });
  }
  for (const btn of presetBtns) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.preset as CameraPreset;
      setActivePreset(id);
      callbacks.onPreset(id);
    });
  }

  exhaleBtn.addEventListener('click', callbacks.onExhale);
  weatherBtn.addEventListener('click', callbacks.onCycleWeather);
  orbitBtn.addEventListener('click', callbacks.onToggleOrbit);
  muteBtn.addEventListener('click', callbacks.onToggleMute);
  routeBtn.addEventListener('click', () => {
    dismissedClear = false;
    callbacks.onNewRoute();
  });
  menuBtn.addEventListener('click', () => {
    dismissedClear = false;
    callbacks.onBackToTitle();
  });

  root.querySelector<HTMLButtonElement>('#btn-clear-next')!.addEventListener('click', () => {
    dismissedClear = false;
    callbacks.onNewRoute();
  });
  root.querySelector<HTMLButtonElement>('#btn-clear-free')!.addEventListener('click', () => {
    dismissedClear = true;
    clearCard.classList.add('is-hidden');
  });
  root.querySelector<HTMLButtonElement>('#btn-clear-menu')!.addEventListener('click', () => {
    dismissedClear = false;
    callbacks.onBackToTitle();
  });

  const bindTouch = (id: string, turnVal: number, fwdVal: number, climbVal: number) => {
    const el = root.querySelector<HTMLButtonElement>(id)!;
    const start = () => callbacks.onTouchSteer?.(turnVal, fwdVal, climbVal);
    const end = () => callbacks.onTouchSteer?.(0, 0, 0);
    el.addEventListener('pointerdown', start);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointerleave', end);
    el.addEventListener('pointercancel', end);
  };
  bindTouch('#touch-left', -1, 0, 0);
  bindTouch('#touch-right', 1, 0, 0);
  bindTouch('#touch-go', 0, 1, 0);
  bindTouch('#touch-up', 0, 0, 1);

  return {
    setVisible(visible: boolean) {
      root.classList.toggle('is-hidden', !visible);
      if (!visible) {
        clearCard.classList.add('is-hidden');
        dismissedClear = false;
      }
    },
    setActivePreset,
    setLevels(next: Record<VehicleMode, number>) {
      levels = { ...next };
    },
    setFreeplay(freeplay: boolean) {
      isFreeplay = freeplay;
      timerEl.classList.toggle('is-hidden', freeplay);
    },
    setMuted(muted: boolean) {
      muteBtn.textContent = muted ? 'Muted' : 'Sound';
      muteBtn.classList.toggle('active', muted);
    },
    updateStats(_s: WorldStats) {},
    updateLive(g: LiveGameSnapshot) {
      setActiveModeBtn(g.activeMode);
      modeTitleEl.textContent = `LVL ${levels[g.activeMode]} · ${MODE_LABELS[g.activeMode]}`;
      altEl.textContent = g.activeMode === 'boat' ? `${g.speedPct}% speed` : `${g.altitudeMeters}m · ${g.clearedTotal}/${g.totalCheckpoints}`;
      timerEl.textContent = isFreeplay ? '' : fmtTime(g.elapsed);
      const pct = g.totalCheckpoints > 0 ? Math.min(100, Math.round((g.clearedTotal / g.totalCheckpoints) * 100)) : 0;
      barFillEl.style.width = `${pct}%`;
      const counters: Record<VehicleMode, { icon: string; action: string; target: string; done: number; total: number; key: string }> = {
        biplane: { icon: '◎', action: 'Race', target: 'spirals', done: g.ringsDone, total: g.ringsTotal, key: '1' },
        carpet: { icon: '✦', action: 'Glide to', target: 'wisps', done: g.wispsDone, total: g.wispsTotal, key: '2' },
        boat: { icon: '◇', action: 'Sail to', target: 'lanterns', done: g.lanternsDone, total: g.lanternsTotal, key: '3' },
      };
      const active = counters[g.activeMode];
      const nextMode = (['biplane', 'carpet', 'boat'] as VehicleMode[])
        .find((mode) => mode !== g.activeMode && (mode === 'biplane' ? g.raceStage < 7 : counters[mode].done < counters[mode].total));
      const nextHint = nextMode ? ` · press ${counters[nextMode].key} for ${counters[nextMode].target}` : '';

      if (g.activeMode === 'biplane') {
        const holdPct = Math.max(0, Math.min(100, Math.round(g.raceHold * 100)));
        if (g.raceStage < 0) {
          countersEl.textContent = holdPct > 0
            ? `◎ Stay at START · ${holdPct}%`
            : `◎ START · ${g.raceHint} · Stay 1.3s`;
        } else if (g.raceStage <= 5) {
          countersEl.textContent = `◎ Spiral ${g.raceStage + 1}/6 · ${g.raceHint}`;
        } else if (g.raceStage === 6) {
          countersEl.textContent = `◎ FINISH · ${g.raceHint}`;
        } else {
          const time = isFreeplay ? '' : ` · ${fmtTime(g.raceTime)}`;
          countersEl.textContent = `◎ Race complete${time}${nextHint}`;
        }
      } else if (active.done >= active.total) {
        countersEl.textContent = `${active.icon} ${active.target} complete${nextHint}`;
      } else {
        countersEl.textContent = `${active.icon} ${active.action} ${active.target} ${active.done}/${active.total}`;
      }
      weatherBtn.textContent = WEATHER_LABELS[g.weather];

      orbitBtn.classList.toggle('active', g.orbitCamera);
      orbitPresets.classList.toggle('is-hidden', !g.orbitCamera);

      const ready = g.pulseCooldown <= 0.02;
      exhaleBtn.disabled = !ready;
      exhaleBtn.textContent = ready ? 'Exhale' : `${g.pulseCooldown.toFixed(1)}s`;

      if (g.toastVisible && g.toastText) {
        toastEl.textContent = g.toastText;
        toastEl.classList.remove('is-hidden');
      } else {
        toastEl.classList.add('is-hidden');
      }

      const showClear = g.routeCleared && !dismissedClear;
      clearCard.classList.toggle('is-hidden', !showClear);
      if (showClear) {
        clearSummary.textContent = isFreeplay
          ? `All ${g.totalCheckpoints} markers gathered in Freeplay mode.`
          : `All ${g.totalCheckpoints} markers cleared in ${fmtTime(g.elapsed)}. Progress saved locally!`;
      }
    },
  };
}
