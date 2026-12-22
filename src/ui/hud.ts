import type { CameraPreset, WorldStats } from '../world/scene.ts';

export interface InspectorCallbacks {
  onPreset(preset: CameraPreset): void;
  onNewRoute(): void;
}

const PRESETS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'biplane', label: 'Biplane' },
  { id: 'boat', label: 'Boat' },
  { id: 'carpet', label: 'Carpet' },
  { id: 'village', label: 'Village' },
  { id: 'volcano', label: 'Volcano' },
  { id: 'lighthouse', label: 'Lighthouse' },
];

export function createHud(root: HTMLElement, callbacks: InspectorCallbacks) {
  const buttons = PRESETS.map(
    (p) => `<button class="hud-btn preset-btn" data-preset="${p.id}" type="button">${p.label}</button>`,
  ).join('');

  root.innerHTML = `
    <div class="hud-top">
      <div class="hud-pill">
        <div class="hud-title">Static World • Guided Checkpoint Routes</div>
        <div class="hud-sub" id="hud-stats">Loading Blender assets…</div>
      </div>
      <div class="hud-actions">
        <button class="hud-btn accent" id="btn-route" type="button">New Route (R)</button>
      </div>
    </div>
    <div class="hud-bottom">
      <div class="hud-pill hud-presets">${buttons}</div>
      <div class="hud-pill hud-sub">Drag to orbit • Scroll to zoom • 10 Blender GLBs • No shaders</div>
    </div>
  `;

  const statsEl = root.querySelector<HTMLElement>('#hud-stats')!;
  const routeBtn = root.querySelector<HTMLButtonElement>('#btn-route')!;
  const presetBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('.preset-btn'));

  const setActive = (id: CameraPreset) => {
    for (const btn of presetBtns) {
      btn.classList.toggle('active', btn.dataset.preset === id);
    }
  };
  setActive('biplane');

  for (const btn of presetBtns) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.preset as CameraPreset;
      setActive(id);
      callbacks.onPreset(id);
    });
  }
  routeBtn.addEventListener('click', callbacks.onNewRoute);

  return {
    setActivePreset: setActive,
    updateStats(s: WorldStats) {
      statsEl.textContent =
        `Static World · Route #${s.routeSeed} (max gap ${s.maxGapDeg}°) · ` +
        `Land ${s.landPct}% / Ocean ${s.oceanPct}% · ` +
        `${s.rings} rings · ${s.lanterns} lanterns · ${s.wisps} wisps · ` +
        `${s.pines} pines · ${s.palms} palms · ${s.bushes} bushes · ${s.houses} houses · ` +
        `${s.drawCalls} calls`;
    },
  };
}
