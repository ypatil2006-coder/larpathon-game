import type { CameraPreset, WorldStats } from '../world/scene.ts';

export interface InspectorCallbacks {
  onPreset(preset: CameraPreset): void;
  onNewSeed(): void;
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
        <div class="hud-title">World &amp; Size Ratio Inspector</div>
        <div class="hud-sub" id="hud-stats">Loading world…</div>
      </div>
      <div class="hud-actions">
        <button class="hud-btn accent" id="btn-seed" type="button">New Seed (R)</button>
      </div>
    </div>
    <div class="hud-bottom">
      <div class="hud-pill hud-presets">${buttons}</div>
      <div class="hud-pill hud-sub">Drag to orbit • Scroll to zoom • No custom shaders yet</div>
    </div>
  `;

  const statsEl = root.querySelector<HTMLElement>('#hud-stats')!;
  const seedBtn = root.querySelector<HTMLButtonElement>('#btn-seed')!;
  const presetBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('.preset-btn'));

  const setActive = (id: CameraPreset) => {
    for (const btn of presetBtns) {
      btn.classList.toggle('active', btn.dataset.preset === id);
    }
  };
  setActive('overview');

  for (const btn of presetBtns) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.preset as CameraPreset;
      setActive(id);
      callbacks.onPreset(id);
    });
  }
  seedBtn.addEventListener('click', callbacks.onNewSeed);

  return {
    setActivePreset: setActive,
    updateStats(s: WorldStats) {
      statsEl.textContent =
        `Seed ${s.seed} · R=${s.radius} · Land ${s.landPct}% / Ocean ${s.oceanPct}% · ` +
        `${s.pines} pines · ${s.palms} palms · ${s.houses} houses · ${s.planetoids} islets · ` +
        `${s.drawCalls} calls · ${s.triangles.toLocaleString()} tris`;
    },
  };
}
