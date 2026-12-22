import './style.css';
import { CalmAudioManager } from './audio/manager.ts';
import { loadProfile, saveProfile } from './core/profile.ts';
import type { VehicleMode } from './core/storage.ts';
import { createHud } from './ui/hud.ts';
import { createRainDropletOverlay } from './ui/rainDroplets.ts';
import { createTitleOverlay, populateStarfield } from './ui/titleOverlay.ts';
import { createWorldScene, type CameraPreset, type ScreenMode } from './world/scene.ts';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const titleRoot = document.getElementById('title-root') as HTMLElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;

populateStarfield(document.getElementById('star-layer'), 260);

// Populate intense randomized wind-driven falling rain streaks (varied widths, lengths & violent speeds!)
const rainLayer = document.getElementById('rain-layer');
if (rainLayer) {
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 150; i++) {
    const drop = document.createElement('span');
    drop.className = 'rain-streak';
    const heavy = Math.random() < 0.28;
    drop.style.left = `${(Math.random() * 132 - 12).toFixed(1)}%`;
    drop.style.top = `${(-20 + Math.random() * 105).toFixed(1)}%`;
    drop.style.width = `${(heavy ? 2.0 + Math.random() * 1.4 : 0.9 + Math.random() * 1.0).toFixed(1)}px`;
    drop.style.height = `${(heavy ? 115 + Math.random() * 95 : 54 + Math.random() * 72).toFixed(0)}px`;
    drop.style.opacity = `${(heavy ? 0.65 + Math.random() * 0.30 : 0.35 + Math.random() * 0.38).toFixed(2)}`;
    drop.style.animationDuration = `${(heavy ? 0.26 + Math.random() * 0.20 : 0.38 + Math.random() * 0.34).toFixed(2)}s`;
    drop.style.animationDelay = `-${(Math.random() * 0.9).toFixed(2)}s`;
    frag.appendChild(drop);
  }
  rainLayer.appendChild(frag);
}
const mistEl = document.createElement('div');
mistEl.className = 'mist-haze';
document.body.appendChild(mistEl);
const rainDroplets = createRainDropletOverlay(document.body, canvas);

const profile = loadProfile();
const audio = new CalmAudioManager();
let routeSeed = 1;
let touchTurn = 0;
let touchForward = 0;
let touchClimb = 0;

const pushLogEntry = (entry: string) => {
  profile.recentEntries = [entry, ...profile.recentEntries.filter((x) => x !== entry)].slice(0, 5);
  saveProfile(profile);
};

const world = createWorldScene(canvas, routeSeed, {
  onCollect: (kind, _note, clearedTotal, chainDone) => {
    audio.playChime(clearedTotal);
    if (chainDone) {
      const mode: VehicleMode = kind === 'ring' ? 'biplane' : kind === 'lantern' ? 'boat' : 'carpet';
      profile.levels[mode] = (profile.levels[mode] || 1) + 1;
      saveProfile(profile);
      hud.setLevels(profile.levels);
      pushLogEntry(
        `${profile.name} reached Level ${profile.levels[mode]} on ${mode === 'biplane' ? 'Biplane' : mode === 'boat' ? 'Boat' : 'Carpet'}.`,
      );
    }
  },
  onExhale: () => {
    audio.playExhale();
  },
  onModeSwitch: (mode) => {
    audio.playModeSwitch();
    profile.selectedMode = mode;
    saveProfile(profile);
  },
  onRouteCleared: (elapsed) => {
    audio.playRouteCleared();
    const s = Math.max(1, Math.round(elapsed));
    pushLogEntry(
      profile.freeplay
        ? `${profile.name} cleared the sky in Freeplay.`
        : `${profile.name} cleared the sky in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.`,
    );
  },
});

const hud = createHud(hudRoot, {
  onPreset: (preset: CameraPreset) => {
    world.applyCameraPreset(preset);
  },
  onSwitchVehicle: (mode: VehicleMode) => {
    audio.unlock();
    world.switchVehicle(mode);
  },
  onExhale: () => {
    audio.unlock();
    world.triggerExhale();
  },
  onCycleWeather: () => {
    audio.unlock();
    world.cycleWeather();
  },
  onToggleOrbit: () => {
    world.toggleOrbitCamera();
  },
  onToggleMute: () => {
    audio.unlock();
    const next = !audio.isMuted();
    audio.setMuted(next);
    hud.setMuted(next);
  },
  onNewRoute: () => {
    audio.unlock();
    routeSeed += 1;
    world.setRouteSeed(routeSeed);
  },
  onBackToTitle: () => {
    hud.setVisible(false);
    titleOverlay.syncProfile(profile);
    titleOverlay.setVisible(true);
    world.setScreen('title');
  },
  onTouchSteer: (turn, forward, climb) => {
    audio.unlock();
    touchTurn = turn;
    touchForward = forward;
    touchClimb = climb;
  },
});
hud.setLevels(profile.levels);
hud.setFreeplay(profile.freeplay);

const enterExplore = (mode: VehicleMode) => {
  audio.unlock();
  titleOverlay.setVisible(false);
  hud.setVisible(true);
  hud.setLevels(profile.levels);
  hud.setFreeplay(profile.freeplay);
  hud.setActivePreset(mode);
  world.setScreen('explore', mode);
};

const titleOverlay = createTitleOverlay(titleRoot, profile, {
  onSelectMode: (mode) => {
    profile.selectedMode = mode;
    saveProfile(profile);
  },
  onChangeName: (name) => {
    profile.name = name;
    saveProfile(profile);
  },
  onToggleFreeplay: (freeplay) => {
    profile.freeplay = freeplay;
    saveProfile(profile);
    hud.setFreeplay(freeplay);
  },
  onStart: (mode) => {
    profile.selectedMode = mode;
    saveProfile(profile);
    enterExplore(mode);
  },
});

// Keyboard steering:
// - W / S: Throttle forward / Slow or Stop (Boat & Carpet sit idle at 0 until W is held!)
// - A / D (or Left / Right): Turn
// - ArrowUp / ArrowDown: Climb / Descend (Biplane & Carpet gently sink while moving!)
const keys = new Set<string>();
const syncInput = () => {
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  const right = keys.has('KeyD') || keys.has('ArrowRight');
  const upThrottle = keys.has('KeyW');
  const downBrake = keys.has('KeyS');
  const climbUp = keys.has('ArrowUp');
  const climbDown = keys.has('ArrowDown');
  const turn = touchTurn !== 0 ? touchTurn : (right ? 1 : 0) - (left ? 1 : 0);
  const forward = touchForward !== 0 ? touchForward : (upThrottle ? 1 : 0) - (downBrake ? 1 : 0);
  const climb = touchClimb !== 0 ? touchClimb : (climbUp ? 1 : 0) - (climbDown ? 1 : 0);
  world.setInput({ forward, turn, climb });
};

window.addEventListener('keydown', (e) => {
  if (titleOverlay.isVisible()) return;
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  audio.unlock();
  keys.add(e.code);
  syncInput();

  if (e.code === 'Space' && !e.repeat) {
    world.triggerExhale();
  } else if (e.code === 'Digit1') {
    world.switchVehicle('biplane');
  } else if (e.code === 'Digit2') {
    world.switchVehicle('carpet');
  } else if (e.code === 'Digit3') {
    world.switchVehicle('boat');
  } else if (e.code === 'KeyC') {
    world.toggleOrbitCamera();
  } else if (e.code === 'KeyM') {
    const next = !audio.isMuted();
    audio.setMuted(next);
    hud.setMuted(next);
  } else if (e.code === 'KeyR') {
    routeSeed += 1;
    world.setRouteSeed(routeSeed);
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  syncInput();
});

window.addEventListener('blur', () => {
  keys.clear();
  touchTurn = 0;
  touchForward = 0;
  touchClimb = 0;
  syncInput();
});

(window as unknown as { __WORLD_INSPECTOR__: unknown }).__WORLD_INSPECTOR__ = {
  setScreen: (s: ScreenMode, preset?: CameraPreset) => {
    if (s === 'title') {
      hud.setVisible(false);
      titleOverlay.syncProfile(profile);
      titleOverlay.setVisible(true);
      world.setScreen('title');
    } else {
      const target = preset ?? profile.selectedMode;
      hud.setVisible(true);
      hud.setActivePreset(target);
      titleOverlay.setVisible(false);
      world.setScreen('explore', target);
    }
  },
  setPreset: (p: CameraPreset) => {
    titleOverlay.setVisible(false);
    hud.setVisible(true);
    hud.setActivePreset(p);
    world.setScreen('explore', p);
  },
  setRouteSeed: (s: number) => {
    routeSeed = s;
    world.setRouteSeed(s);
  },
  switchVehicle: (m: VehicleMode) => world.switchVehicle(m),
  setWeather: (w: 'clear' | 'breezy' | 'rain' | 'mist') => world.setWeather(w),
  triggerExhale: () => world.triggerExhale(),
  collectNearest: () => world.collectNearest(),
  getGameState: () => world.getGameState(),
  getStats: () => world.getStats(),
  isModelsLoaded: () => world.isModelsLoaded(),
  setDayFactor: (t: number | null) => world.setDayFactor(t),
};

window.addEventListener('resize', () => {
  world.resize();
  rainDroplets.resize();
});
canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());

let lastTime = performance.now();
let elapsed = 0;
let lastHudTick = 0;

function frame(now: number): void {
  const dt = Math.min(Math.max((now - lastTime) / 1000, 0), 0.05);
  lastTime = now;
  elapsed += dt;

  syncInput();
  world.update(dt, elapsed);
  const snap = world.getGameState();
  rainDroplets.update(dt, elapsed, snap.weather === 'rain', snap.dayFactor);
  if (now - lastHudTick > 90) {
    hud.updateLive(snap);
    audio.updateAmbience(snap.dayFactor, !titleOverlay.isVisible(), snap.activeMode, snap.speedPct);
    lastHudTick = now;
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
