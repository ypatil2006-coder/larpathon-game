import './style.css';
import { createHud } from './ui/hud.ts';
import { createWorldScene, type CameraPreset } from './world/scene.ts';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;

let seed = 7;
const world = createWorldScene(canvas, seed);

const hud = createHud(hudRoot, {
  onPreset: (preset: CameraPreset) => {
    world.applyCameraPreset(preset);
  },
  onNewSeed: () => {
    seed += 1;
    world.loadSeed(seed);
  },
});

// Expose read-only QA handle for automated inspection.
(window as unknown as { __WORLD_INSPECTOR__: unknown }).__WORLD_INSPECTOR__ = {
  setPreset: (p: CameraPreset) => {
    hud.setActivePreset(p);
    world.applyCameraPreset(p);
  },
  setSeed: (s: number) => {
    seed = s;
    world.loadSeed(s);
  },
  getStats: () => world.getStats(),
  isModelsLoaded: () => world.isModelsLoaded(),
};

window.addEventListener('resize', world.resize);
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyR') {
    seed += 1;
    world.loadSeed(seed);
  }
});
canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());

let lastTime = performance.now();
let elapsed = 0;
let lastHudTick = 0;

function frame(now: number): void {
  const dt = Math.min(Math.max((now - lastTime) / 1000, 0), 0.05);
  lastTime = now;
  elapsed += dt;

  world.update(dt, elapsed);
  if (now - lastHudTick > 250) {
    hud.updateStats(world.getStats());
    lastHudTick = now;
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
