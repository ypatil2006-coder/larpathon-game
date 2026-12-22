import './style.css';
import { AudioManager } from './audio/manager.ts';
import { createInputController } from './core/input.ts';
import { createInitialState, startGame, stepGameState, toggleMute } from './core/state.ts';
import { createHud } from './ui/hud.ts';
import { createWorldScene } from './world/scene.ts';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;

const world = createWorldScene(canvas);
const input = createInputController(window);
const audio = new AudioManager();

let state = createInitialState();

const hud = createHud(hudRoot, {
  onStart: () => {
    audio.unlock();
    state = startGame(state);
    hud.update(state);
  },
  onToggleMute: () => {
    audio.unlock();
    state = toggleMute(state);
    audio.setMuted(state.muted);
    hud.update(state);
  },
});
hud.update(state);

window.addEventListener('resize', world.resize);
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
});

let lastTime = performance.now();
let ambientTime = 0;

function frame(now: number): void {
  const rawDt = (now - lastTime) / 1000;
  lastTime = now;
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  ambientTime += dt;

  state = stepGameState(state, dt);
  world.update(dt, input.read(), ambientTime);
  hud.update(state);

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
