import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  angularDistance,
  stepOnSphere,
  tangentFrame,
  type Vec3,
} from '../core/sphere.ts';
import { PULSE_COOLDOWN, REMINDER_NOTES } from '../core/state.ts';
import type { VehicleMode } from '../core/storage.ts';
import { buildWorldMeshes, type BuiltWorld } from './buildWorld.ts';
import { GLOBE_RADIUS, SIZES } from './ratios.ts';
import { generateCheckpointRoute, maxChainGap, type CheckpointKind, type CheckpointRoute } from './routes.ts';
import { setupRealtimeShadows } from './shadows.ts';
import { createSkyDome } from './skyDome.ts';
import { generateWorldData, sampleRawElevation, sampleSurfaceRadius, STATIC_WORLD_SEED } from './terrain.ts';

export type ScreenMode = 'title' | 'explore';
export type WeatherMode = 'clear' | 'breezy' | 'rain' | 'mist';
export type CameraPreset = 'overview' | 'biplane' | 'boat' | 'carpet' | 'village' | 'volcano' | 'lighthouse';

export interface PlayInput {
  forward: number; // -1..1 (W = +1 throttle, S = -1 brake/stop)
  turn: number; // -1 (left) .. 1 (right)
  climb: number; // -1 (ArrowDown) .. +1 (ArrowUp elevate)
  exhalePressed: boolean;
}

export interface LiveGameSnapshot {
  activeMode: VehicleMode;
  weather: WeatherMode;
  orbitCamera: boolean;
  elapsed: number;
  altitudeMeters: number;
  speedPct: number;
  clearedTotal: number;
  totalCheckpoints: number;
  ringsDone: number;
  ringsTotal: number;
  lanternsDone: number;
  lanternsTotal: number;
  wispsDone: number;
  wispsTotal: number;
  pulseCooldown: number;
  pulseMaxCooldown: number;
  routeCleared: boolean;
  raceStage: number;
  raceTime: number;
  raceHold: number;
  raceHint: string;
  toastText: string;
  toastVisible: boolean;
  dayFactor: number;
}

export interface ScenePlayCallbacks {
  onCollect?(kind: CheckpointKind, note: string, clearedTotal: number, chainDone: boolean): void;
  onExhale?(clearedCount: number): void;
  onModeSwitch?(mode: VehicleMode): void;
  onRouteCleared?(elapsed: number): void;
}

export interface WorldStats {
  worldSeed: number;
  routeSeed: number;
  radius: number;
  landPct: number;
  oceanPct: number;
  pines: number;
  palms: number;
  bushes: number;
  houses: number;
  planetoids: number;
  rings: number;
  lanterns: number;
  wisps: number;
  maxGapDeg: number;
  drawCalls: number;
  triangles: number;
}

function toV3(v: Vec3): THREE.Vector3 {
  return new THREE.Vector3(v.x, v.y, v.z);
}

const HEMI_SKY_NIGHT = new THREE.Color('#6d7dd4');
const HEMI_SKY_SUNSET = new THREE.Color('#ffad7a');
const HEMI_SKY_DAY = new THREE.Color('#dbf6ff');

const HEMI_GND_NIGHT = new THREE.Color('#221c3e');
const HEMI_GND_SUNSET = new THREE.Color('#2d1b42');
const HEMI_GND_DAY = new THREE.Color('#3a664c');

const SUN_NIGHT = new THREE.Color('#c4d4ff');
const SUN_SUNSET = new THREE.Color('#ff8257');
const SUN_DAY = new THREE.Color('#fff5db');

const RIM_NIGHT = new THREE.Color('#5de8d6');
const RIM_SUNSET = new THREE.Color('#ff5768');
const RIM_DAY = new THREE.Color('#8dd9f2');

const FOG_NIGHT = new THREE.Color('#14183d');
const FOG_SUNSET = new THREE.Color('#9c3c52');
const FOG_DAY = new THREE.Color('#4eb6cc');

const MENU_CYCLE_SEC = 30;
const GAME_CYCLE_SEC = 90;

const MODE_PHYSICS: Record<VehicleMode, { alt: number; minAlt: number; maxAlt: number; baseSpeed: number; minSpeed: number; maxSpeed: number; sinkRate: number; climbRate: number; turnRate: number; hitAngle: number; pulseRange: number; color: string; camBack: number; camUp: number }> = {
  // Biplane: gentle calm cruise; W throttles faster (gentle gravity sink so player uses ArrowUp to climb!)
  biplane: { alt: SIZES.biplaneAltitude, minAlt: 2.2, maxAlt: 15.5, baseSpeed: 0.055, minSpeed: 0.015, maxSpeed: 0.145, sinkRate: 0.72, climbRate: 4.8, turnRate: 1.65, hitAngle: 0.07, pulseRange: 0.18, color: '#7ef0fa', camBack: 9, camUp: 4.1 },
  // Boat: stays stationary until W accelerator is held! Closer chase camera stays clear of coastal pines!
  // Slowed 40% (0.145 -> 0.087) for a calmer, more controllable coastal cruise.
  boat: { alt: SIZES.boatAltitude, minAlt: SIZES.boatAltitude, maxAlt: SIZES.boatAltitude, baseSpeed: 0.0, minSpeed: 0.0, maxSpeed: 0.087, sinkRate: 0.0, climbRate: 0.0, turnRate: 1.9, hitAngle: 0.07, pulseRange: 0.17, color: '#ffd166', camBack: 5.2, camUp: 2.5 },
  // Carpet: stays stationary hovering until W accelerator is held; gently sinks while moving unless ArrowUp climbs!
  carpet: { alt: SIZES.carpetAltitude, minAlt: 2.4, maxAlt: 17.5, baseSpeed: 0.0, minSpeed: 0.0, maxSpeed: 0.165, sinkRate: 0.58, climbRate: 5.0, turnRate: 2.0, hitAngle: 0.075, pulseRange: 0.2, color: '#d4a6ff', camBack: 8.5, camUp: 4 },
};

const WEATHER_ORDER: WeatherMode[] = ['clear', 'breezy', 'rain', 'mist'];
const WEATHER_PERIOD_SEC = 38;
const WIND_STRENGTH: Record<WeatherMode, number> = { clear: 0.35, breezy: 1.0, rain: 2.2, mist: 0.5 };
const BALLOON_UP = new THREE.Vector3(0, 1, 0);
const BALLOON_TILT_X = new THREE.Vector3(1, 0, 0);
const BALLOON_TILT_Z = new THREE.Vector3(0, 0, 1);

function lerp3(a: THREE.Color, b: THREE.Color, c: THREE.Color, t: number, out: THREE.Color): THREE.Color {
  if (t < 0.5) return out.copy(a).lerp(b, t * 2);
  return out.copy(b).lerp(c, (t - 0.5) * 2);
}

export function createWorldScene(canvas: HTMLCanvasElement, initialRouteSeed = 1, playCallbacks: ScenePlayCallbacks = {}) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x050919, 1);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#4eb6cc', 95, 290);

  const camera = new THREE.PerspectiveCamera(46, 1, 0.2, 1000);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 4;
  controls.maxDistance = 260;

  const hemi = new THREE.HemisphereLight('#dbf6ff', '#3a664c', 1.15);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff5db', 2.05);
  sun.position.set(85, 135, 95);
  scene.add(sun);
  const rim = new THREE.DirectionalLight('#62c7ff', 0.9);
  rim.position.set(-110, 40, -100);
  scene.add(rim);

  // Subtle translucent atmospheric rim halo shell around the planet on title view
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(GLOBE_RADIUS * 1.028, 48, 32),
    new THREE.MeshBasicMaterial({
      color: '#5c9eff',
      transparent: true,
      opacity: 0.14,
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  scene.add(halo);

  const worldPivot = new THREE.Group();
  scene.add(worldPivot);

  const worldData = generateWorldData(STATIC_WORLD_SEED);
  let route: CheckpointRoute = generateCheckpointRoute(worldData, initialRouteSeed);
  const skyDome = createSkyDome(STATIC_WORLD_SEED);
  worldPivot.add(skyDome.group);
  const built: BuiltWorld = buildWorldMeshes(worldData, route);
  worldPivot.add(built.root);
  const shadowRig = setupRealtimeShadows(renderer, sun, scene);
  shadowRig.applyMeshFlags(built.root);
  built.modelsReady.then(() => {
    shadowRig.applyMeshFlags(built.root);
  });
  const shadowFocusPos = new THREE.Vector3(0, GLOBE_RADIUS, 0);
  const worldSunDir = new THREE.Vector3(0.45, 0.72, 0.52).normalize();
  const localSunDir = new THREE.Vector3();
  const invPivotQuat = new THREE.Quaternion();
  const sunNightDir = new THREE.Vector3(0.44, 0.62, -0.65).normalize();
  const sunEveningDir = new THREE.Vector3(-0.62, 0.30, -0.72).normalize();
  const sunDayDir = new THREE.Vector3(0.32, 0.86, 0.39).normalize();

  let screen: ScreenMode = 'title';
  let cyclePhase = 0; // 0..1 continuous cycle
  let frozenDayFactor: number | null = null;
  let currentDayFactor = 0;
  const tmpColor = new THREE.Color();

  // Active 3-vehicle live state (lives right on the exact same static globe!)
  interface CraftState {
    up: Vec3;
    forward: Vec3;
    speed: number;
    bank: number;
    pitch: number;
    alt: number;
    heave: number;
    heaveVel: number;
    pitchVel: number;
    rollVel: number;
  }
  const makeCraft = (up: Vec3, forward: Vec3, mode: VehicleMode): CraftState => {
    const f = tangentFrame(up, forward);
    return {
      up: f.up,
      forward: f.forward,
      speed: MODE_PHYSICS[mode].baseSpeed,
      bank: 0,
      pitch: 0,
      alt: MODE_PHYSICS[mode].alt,
      heave: 0,
      heaveVel: 0,
      pitchVel: 0,
      rollVel: 0,
    };
  };
  let crafts: Record<VehicleMode, CraftState> = {
    biplane: makeCraft(worldData.biplaneDir, worldData.biplaneForward, 'biplane'),
    boat: makeCraft(worldData.boatDir, worldData.boatForward, 'boat'),
    carpet: makeCraft(worldData.carpetDir, worldData.carpetForward, 'carpet'),
  };
  let activeMode: VehicleMode = 'biplane';
  let weather: WeatherMode = 'breezy';
  let weatherTimer = 0;
  let manualWeather = false;
  let orbitCamera = false;
  let playElapsed = 0;
  let boostTimer = 0;
  let pulseCooldown = 0;
  let clearedIds = new Set<number>();
  let announcedChains = new Set<CheckpointKind>();
  let routeCleared = false;
  let toastText = '';
  let toastTimer = 0;
  let noteIndex = 0;
  const input: PlayInput = { forward: 0, turn: 0, climb: 0, exhalePressed: false };
  const targetQuat = new THREE.Quaternion();
  const chasePivotQuat = new THREE.Quaternion();
  let windCurrent = WIND_STRENGTH.breezy;
  let windGust = 0;
  const balloonTilt = new THREE.Quaternion();

  const applyWeather = (w: WeatherMode) => {
    weather = w;
    built.setWeatherVisuals(w);
    const rainOp = w === 'rain' ? '0.72' : '0';
    const mistOp = w === 'mist' ? '0.78' : w === 'rain' ? '0.14' : '0';
    document.documentElement.style.setProperty('--rain-opacity', rainOp);
    document.documentElement.style.setProperty('--mist-opacity', mistOp);
    if (scene.fog instanceof THREE.Fog) {
      if (screen === 'explore') {
        scene.fog.near = w === 'mist' ? 36 : w === 'rain' ? 62 : w === 'clear' ? 105 : 95;
        scene.fog.far = w === 'mist' ? 145 : w === 'rain' ? 210 : w === 'clear' ? 310 : 290;
      } else {
        scene.fog.near = w === 'mist' ? 145 : 185;
        scene.fog.far = w === 'mist' ? 320 : 420;
      }
    }
  };
  applyWeather('breezy');

  const resetCrafts = () => {
    crafts = {
      biplane: makeCraft(worldData.biplaneDir, worldData.biplaneForward, 'biplane'),
      boat: makeCraft(worldData.boatDir, worldData.boatForward, 'boat'),
      carpet: makeCraft(worldData.carpetDir, worldData.carpetForward, 'carpet'),
    };
    for (const m of ['biplane', 'boat', 'carpet'] as VehicleMode[]) {
      built.placeVehicle(m, crafts[m].up, crafts[m].forward, crafts[m].alt, 0);
    }
  };

  let raceStage = -1;
  let raceHold = 0;
  let raceTime = 0;
  let raceHint = '';

  const resetRunProgress = () => {
    clearedIds = new Set<number>();
    announcedChains = new Set<CheckpointKind>();
    routeCleared = false;
    playElapsed = 0;
    boostTimer = 0;
    pulseCooldown = 0;
    toastText = '';
    toastTimer = 0;
    raceStage = -1;
    raceHold = 0;
    raceTime = 0;
    raceHint = '';
  };

  const allCheckpoints = () => [...route.rings, ...route.lanterns, ...route.wisps];
  const activeCheckpoints = () =>
    activeMode === 'biplane' ? [] : activeMode === 'boat' ? route.lanterns : route.wisps;

  const showToast = (msg: string, duration = 4.0) => {
    toastText = msg;
    toastTimer = duration;
  };

  const checkChainComplete = (kind: CheckpointKind): boolean => {
    const list = kind === 'ring' ? route.rings : kind === 'lantern' ? route.lanterns : route.wisps;
    return list.length > 0 && list.every((c) => clearedIds.has(c.id));
  };

  const collectCheckpoint = (id: number) => {
    const cp = allCheckpoints().find((c) => c.id === id);
    if (!cp || clearedIds.has(id)) return false;
    if (activeMode === 'biplane' && cp.kind === 'ring' && (raceStage < 0 || raceStage > 5 || route.rings[raceStage]?.id !== id)) return false;
    clearedIds.add(id);
    built.setCheckpointCleared(id, true);
    const col = cp.kind === 'ring' ? '#7ef0fa' : cp.kind === 'lantern' ? '#ffd166' : '#d4a6ff';
    built.spawnBurst(cp.dir, cp.altitude, col);
    boostTimer = Math.max(boostTimer, 0.9);
    const deferFinish = activeMode === 'biplane' && cp.kind === 'ring';
    const chainDone = !deferFinish && !announcedChains.has(cp.kind) && checkChainComplete(cp.kind);
    if (chainDone) announcedChains.add(cp.kind);
    const note = chainDone
      ? `${cp.kind === 'ring' ? 'Ring race' : cp.kind === 'lantern' ? 'Cove Lanterns' : 'Starlight Wisps'} complete — vehicle leveled up!`
      : REMINDER_NOTES[noteIndex++ % REMINDER_NOTES.length];
    showToast(note, chainDone ? 4.8 : 3.8);
    playCallbacks.onCollect?.(cp.kind, note, clearedIds.size, chainDone);

    if (clearedIds.size >= allCheckpoints().length && !routeCleared && !deferFinish && raceStage === 7) {
      routeCleared = true;
      showToast('The sky is clear. Take one slow breath.', 6.0);
      playCallbacks.onRouteCleared?.(playElapsed);
    }
    return true;
  };

  const triggerExhale = () => {
    if (screen !== 'explore' || pulseCooldown > 0) return false;
    pulseCooldown = PULSE_COOLDOWN;
    boostTimer = Math.max(boostTimer, 1.0);
    const c = crafts[activeMode];
    const cfg = MODE_PHYSICS[activeMode];
    built.triggerPulse(c.up, c.alt, cfg.color);
    let hits = 0;
    for (const cp of activeCheckpoints()) {
      if (clearedIds.has(cp.id)) continue;
      if (angularDistance(c.up, cp.dir) <= cfg.pulseRange) {
        if (collectCheckpoint(cp.id)) hits++;
      }
    }
    if (hits === 0) {
      showToast('Exhale gently… drift toward the glowing markers.', 2.8);
    }
    playCallbacks.onExhale?.(hits);
    return true;
  };

  const computeBasisQuat = (upVec: Vec3, fwdVec: Vec3, out: THREE.Quaternion) => {
    const up = toV3(upVec).normalize();
    const fwd = toV3(fwdVec).clone().addScaledVector(up, -toV3(fwdVec).dot(up)).normalize();
    const negFwd = fwd.clone().negate();
    const right = new THREE.Vector3().crossVectors(up, negFwd).normalize();
    const m = new THREE.Matrix4().makeBasis(right, up, negFwd).invert();
    out.setFromRotationMatrix(m);
  };

  const applyAtmosphere = (dayFactor: number) => {
    // dayFactor: 0 = deep aurora night, 0.25 = teal dawn bridge, 0.5 = coral-violet sunset, 1 = sunlit morning
    const d = Math.max(0, Math.min(1, dayFactor));
    currentDayFactor = d;
    const nightOp = Math.max(0, 1 - d * 1.65);
    const dawnOp = Math.max(0, 1 - Math.abs(d - 0.22) * 4.5);
    const sunsetOp = Math.max(0, 1 - Math.abs(d - 0.5) * 2.5);
    const dayOp = Math.max(0, (d - 0.52) / 0.48);

    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--night-opacity', nightOp.toFixed(3));
    rootStyle.setProperty('--dawn-opacity', dawnOp.toFixed(3));
    rootStyle.setProperty('--sunset-opacity', sunsetOp.toFixed(3));
    rootStyle.setProperty('--day-opacity', dayOp.toFixed(3));

    // Adaptive frosted glass selector pill:
    // Bright airy sky-glass in daylight -> dusky plum glass at sunset -> deep midnight glass at night
    const rDock = Math.round(20 + sunsetOp * 44 + dayOp * 16);
    const gDock = Math.round(28 + sunsetOp * 10 + dayOp * 84);
    const bDock = Math.round(58 + sunsetOp * 22 + dayOp * 124);
    const aDock = (0.48 - dayOp * 0.22 - sunsetOp * 0.08).toFixed(3);
    rootStyle.setProperty('--dock-bg', `rgba(${rDock}, ${gDock}, ${bDock}, ${aDock})`);
    rootStyle.setProperty('--dock-border', `rgba(255, 255, 255, ${(0.22 + dayOp * 0.22).toFixed(3)})`);
    const fr = Math.round(220 - dayOp * 168);
    const fg = Math.round(212 - dayOp * 148);
    const fb = Math.round(240 - dayOp * 162);
    rootStyle.setProperty('--footer-color', `rgba(${fr}, ${fg}, ${fb}, ${(0.52 + dayOp * 0.14).toFixed(3)})`);

    hemi.color.copy(lerp3(HEMI_SKY_NIGHT, HEMI_SKY_SUNSET, HEMI_SKY_DAY, d, tmpColor));
    hemi.groundColor.copy(lerp3(HEMI_GND_NIGHT, HEMI_GND_SUNSET, HEMI_GND_DAY, d, tmpColor));
    hemi.intensity = 1.0 + d * 0.2;

    sun.color.copy(lerp3(SUN_NIGHT, SUN_SUNSET, SUN_DAY, d, tmpColor));
    const weatherDim = weather === 'rain' ? 0.72 : weather === 'mist' ? 0.84 : 1.0;
    sun.intensity = (1.18 + sunsetOp * 0.72 + d * 0.95) * weatherDim;
    // Coherent physical sun/moon arc: low warm evening horizon (-X, +Y, -Z) casts dramatic long sunset shadows
    // aligned directly with the 3D glowing sun disk, midday high overhead, night crisp moonlight arc!
    if (d < 0.5) {
      const k = d * 2;
      const s = k * k * (3 - 2 * k);
      worldSunDir.copy(sunNightDir).lerp(sunEveningDir, s).normalize();
    } else {
      const k = (d - 0.5) * 2;
      const s = k * k * (3 - 2 * k);
      worldSunDir.copy(sunEveningDir).lerp(sunDayDir, s).normalize();
    }
    sun.position.copy(worldSunDir).multiplyScalar(175);

    rim.color.copy(lerp3(RIM_NIGHT, RIM_SUNSET, RIM_DAY, d, tmpColor));
    rim.intensity = 1.15 - d * 0.55;

    built.ocean.uniforms.uDayFactor.value = d;
    built.ocean.uniforms.uSunDir.value.copy(worldSunDir);
    built.setDayLighting(d, sunsetOp, nightOp, worldSunDir);

    if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.copy(lerp3(FOG_NIGHT, FOG_SUNSET, FOG_DAY, d, tmpColor));
    }
    const haloMat = halo.material as THREE.MeshBasicMaterial;
    haloMat.color.copy(lerp3(RIM_NIGHT, RIM_SUNSET, RIM_DAY, d, tmpColor));
    haloMat.opacity = 0.14 + sunsetOp * 0.10 - d * 0.06;
  };

  /** Rotates globe so `dir` is upright (+Y) and `forward` points directly away from camera (-Z). */
  const focusAlong = (dir: Vec3, forward: Vec3, alt: number, distBack: number, distUp: number) => {
    const up = toV3(dir).normalize();
    const fwd = toV3(forward).clone().addScaledVector(up, -toV3(forward).dot(up)).normalize();
    const negFwd = fwd.clone().negate();
    // Right-handed basis (X, Y, Z) with X = Y × Z = up × (-fwd) so det === +1.
    const right = new THREE.Vector3().crossVectors(up, negFwd).normalize();
    const worldBasis = new THREE.Matrix4().makeBasis(right, up, negFwd).invert();
    worldPivot.quaternion.setFromRotationMatrix(worldBasis);
    const target = new THREE.Vector3(0, GLOBE_RADIUS + alt, -2.5);
    camera.position.set(0, GLOBE_RADIUS + alt + distUp, distBack);
    controls.target.copy(target);
    controls.update();
  };

  const applyCameraPreset = (preset: CameraPreset) => {
    camera.up.set(0, 1, 0);
    if (preset === 'overview') {
      orbitCamera = true;
      controls.enabled = true;
      const vDir = toV3(worldData.volcanoDir).normalize();
      worldPivot.quaternion.setFromUnitVectors(vDir, new THREE.Vector3(0.32, 0.52, 0.79).normalize());
      camera.position.set(0, 32, 148);
      controls.target.set(0, 0, 0);
      controls.update();
      return;
    }
    if (preset === 'biplane' || preset === 'boat' || preset === 'carpet') {
      activeMode = preset;
      orbitCamera = false;
      controls.enabled = false;
      const c = crafts[activeMode];
      const cfg = MODE_PHYSICS[activeMode];
      focusAlong(c.up, c.forward, c.alt, cfg.camBack, cfg.camUp);
      chasePivotQuat.copy(worldPivot.quaternion);
    } else if (preset === 'village') {
      orbitCamera = true;
      controls.enabled = true;
      const v = worldData.villages[0];
      const r = sampleSurfaceRadius(v.center, worldData.noiseOffsets, worldData.seaLevelThreshold, worldData.volcanoDir);
      focusAlong(v.center, v.dockForward, r - GLOBE_RADIUS + 0.8, 16, 7.5);
    } else if (preset === 'volcano') {
      orbitCamera = true;
      controls.enabled = true;
      focusAlong(worldData.volcanoDir, worldData.biplaneForward, SIZES.volcanoHeight * 0.75, 28, 11);
    } else if (preset === 'lighthouse') {
      orbitCamera = true;
      controls.enabled = true;
      const r = sampleSurfaceRadius(
        worldData.lighthouseDir,
        worldData.noiseOffsets,
        worldData.seaLevelThreshold,
        worldData.volcanoDir,
      );
      focusAlong(worldData.lighthouseDir, worldData.boatForward, r - GLOBE_RADIUS + 2.0, 16, 5.5);
    }
  };

  const applyLightingForScreen = (next: ScreenMode) => {
    if (next === 'title') {
      document.body.classList.remove('mode-explore');
      scene.fog = new THREE.Fog('#1f1d4d', 180, 420);
      built.setRoutesVisible(false);
      halo.visible = true;
      orbitCamera = false;
      camera.fov = 44;
      camera.updateProjectionMatrix();
      camera.position.set(0, 4, 212);
      controls.target.set(0, 0, 0);
      controls.enabled = false;
      controls.update();
      // Frame the hand-sculpted hero face directly facing the title camera (+Z ocean bay,
      // Northern Crown ridge + volcano/observatory on top, crescent continents wrapping left & right!)
      worldPivot.quaternion.identity();
      cyclePhase = 0; // start landing screen in gorgeous aurora night!
      frozenDayFactor = null;
      applyAtmosphere(0);
    } else {
      document.body.classList.add('mode-explore');
      scene.fog = new THREE.Fog('#4eb6cc', 95, 290);
      built.setRoutesVisible(true);
      halo.visible = false;
      orbitCamera = false;
      controls.enabled = false;
      // keep cyclePhase continuous from title into launch
      frozenDayFactor = null;
      applyAtmosphere(1);
    }
  };

  let goFlight: {
    t0: number;
    titlePos: THREE.Vector3;
    titleQuat: THREE.Quaternion;
    titlePivot: THREE.Quaternion;
    livePos: THREE.Vector3;
    liveQuat: THREE.Quaternion;
    livePivot: THREE.Quaternion;
    liveTarget: THREE.Vector3;
    liveFov: number;
  } | null = null;
  const liveChaseTarget = new THREE.Vector3(0, 0, 0);

  const setScreen = (next: ScreenMode, preset?: CameraPreset) => {
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (screen === 'title' && next === 'explore' && !reducedMotion) {
      goFlight = {
        t0: performance.now(),
        titlePos: camera.position.clone(),
        titleQuat: camera.quaternion.clone(),
        titlePivot: worldPivot.quaternion.clone(),
        livePos: camera.position.clone(),
        liveQuat: camera.quaternion.clone(),
        livePivot: worldPivot.quaternion.clone(),
        liveTarget: new THREE.Vector3(0, 0, 0),
        liveFov: camera.fov,
      };
    } else if (next === 'title') {
      goFlight = null;
    }
    screen = next;
    applyLightingForScreen(next);
    if (next === 'explore' && preset) {
      if (preset === 'biplane' || preset === 'boat' || preset === 'carpet') {
        activeMode = preset;
      }
      applyCameraPreset(preset);
      showToast(
        activeMode === 'biplane'
          ? 'Steer with A/D · Slow with S'
          : activeMode === 'boat'
            ? 'W to sail · A/D steer · Space exhales for cove lanterns'
            : 'W to glide · ↑/↓ climb · Space exhales for starlight wisps',
        5.0,
      );
    }
  };

  setScreen('title');

  const setRouteSeed = (nextRouteSeed: number) => {
    route = generateCheckpointRoute(worldData, nextRouteSeed);
    built.setRoute(route);
    shadowRig.applyMeshFlags(built.root);
    resetCrafts();
    resetRunProgress();
    if (screen === 'explore') {
      applyCameraPreset(activeMode);
      showToast(`New route #${nextRouteSeed} ready!`, 2.5);
    }
  };

  const resize = () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / Math.max(height, 1);
    camera.updateProjectionMatrix();
  };
  resize();

  const getStats = (): WorldStats => {
    const houses = worldData.villages.reduce((acc, v) => acc + v.houses.length, 0);
    const maxGap = Math.max(
      maxChainGap(route.rings),
      maxChainGap(route.lanterns),
      maxChainGap(route.wisps),
    );
    return {
      worldSeed: STATIC_WORLD_SEED,
      routeSeed: route.routeSeed,
      radius: GLOBE_RADIUS,
      landPct: Math.round(worldData.landRatio * 100),
      oceanPct: Math.round((1 - worldData.landRatio) * 100),
      pines: worldData.pines.length,
      palms: worldData.palms.length,
      bushes: worldData.bushes.length,
      houses,
      planetoids: 0,
      rings: route.rings.length,
      lanterns: route.lanterns.length,
      wisps: route.wisps.length,
      maxGapDeg: Math.round((maxGap * 180) / Math.PI),
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
    };
  };

  // Gentle diagonal tumble axis matching serene reference menu motion (~2.4 deg/sec!)
  const menuSpinAxis = new THREE.Vector3(0.24, 0.92, 0.30).normalize();

  return {
    resize,
    setScreen,
    setRouteSeed,
    applyCameraPreset,
    getStats,
    isModelsLoaded: () => built.isModelsLoaded(),
    setInput: (partial: Partial<PlayInput>) => {
      if (partial.forward !== undefined) input.forward = partial.forward;
      if (partial.turn !== undefined) input.turn = partial.turn;
      if (partial.climb !== undefined) input.climb = partial.climb;
      if (partial.exhalePressed) triggerExhale();
    },
    cycleWeather: () => {
      manualWeather = true;
      const idx = WEATHER_ORDER.indexOf(weather);
      const next = WEATHER_ORDER[(idx + 1) % WEATHER_ORDER.length];
      applyWeather(next);
      showToast(`Weather: ${next === 'clear' ? 'Clear Sky' : next === 'breezy' ? 'Gentle Breeze' : next === 'rain' ? 'Soft Rain' : 'Morning Mist'}`, 2.4);
      return next;
    },
    setWeather: (w: WeatherMode) => {
      manualWeather = true;
      applyWeather(w);
    },
    switchVehicle: (mode: VehicleMode) => {
      if (activeMode === mode && !orbitCamera) return;
      activeMode = mode;
      orbitCamera = false;
      controls.enabled = false;
      const c = crafts[activeMode];
      const cfg = MODE_PHYSICS[activeMode];
      computeBasisQuat(c.up, c.forward, chasePivotQuat);
      worldPivot.quaternion.copy(chasePivotQuat);
      camera.position.set(0, GLOBE_RADIUS + c.alt + cfg.camUp, cfg.camBack);
      controls.target.set(0, GLOBE_RADIUS + c.alt, -2.5);
      showToast(`Switched to ${mode === 'biplane' ? 'Biplane' : mode === 'boat' ? 'Fishing Boat' : 'Cloud Carpet'}`, 2.0);
      playCallbacks.onModeSwitch?.(mode);
    },
    toggleOrbitCamera: () => {
      orbitCamera = !orbitCamera;
      controls.enabled = orbitCamera;
      if (!orbitCamera) {
        const c = crafts[activeMode];
        const cfg = MODE_PHYSICS[activeMode];
        focusAlong(c.up, c.forward, c.alt, cfg.camBack, cfg.camUp);
      }
      return orbitCamera;
    },
    triggerExhale,
    collectNearest: () => {
      const c = crafts[activeMode];
      let bestId = -1;
      let bestD = Infinity;
      for (const cp of activeCheckpoints()) {
        if (clearedIds.has(cp.id)) continue;
        const d = angularDistance(c.up, cp.dir);
        if (d < bestD) {
          bestD = d;
          bestId = cp.id;
        }
      }
      return bestId >= 0 ? collectCheckpoint(bestId) : false;
    },
    getGameState: (): LiveGameSnapshot => {
      const c = crafts[activeMode];
      const cfg = MODE_PHYSICS[activeMode];
      const speedPct = cfg.maxSpeed > 0 ? Math.round((c.speed / cfg.maxSpeed) * 100) : 0;
      return {
        activeMode,
        weather,
        orbitCamera,
        elapsed: playElapsed,
        altitudeMeters: Math.round(c.alt * 10),
        speedPct,
        clearedTotal: clearedIds.size,
        totalCheckpoints: allCheckpoints().length,
        ringsDone: route.rings.filter((r) => clearedIds.has(r.id)).length,
        ringsTotal: route.rings.length,
        lanternsDone: route.lanterns.filter((l) => clearedIds.has(l.id)).length,
        lanternsTotal: route.lanterns.length,
        wispsDone: route.wisps.filter((w) => clearedIds.has(w.id)).length,
        wispsTotal: route.wisps.length,
        pulseCooldown,
        pulseMaxCooldown: PULSE_COOLDOWN,
        routeCleared,
        raceStage,
        raceHold: Math.min(1, raceHold / 1.3),
        raceTime,
        raceHint,
        toastText,
        toastVisible: toastTimer > 0 && toastText.length > 0,
        dayFactor: currentDayFactor,
      };
    },
    setDayFactor: (t: number | null) => {
      frozenDayFactor = t;
      if (t !== null) applyAtmosphere(t);
    },
    update(dt: number, elapsed: number) {
      if (screen === 'title') goFlight = null;
      if (goFlight) {
        camera.position.copy(goFlight.livePos);
        camera.quaternion.copy(goFlight.liveQuat);
        camera.fov = goFlight.liveFov;
        camera.updateProjectionMatrix();
        worldPivot.quaternion.copy(goFlight.livePivot);
      }
      if (built.propeller) built.propeller.rotation.z += dt * (activeMode === 'biplane' && screen === 'explore' ? 28 : 18);
      // Wind eases toward the current weather's strength with smooth rolling gusts
      windCurrent += (WIND_STRENGTH[weather] - windCurrent) * Math.min(1, dt * 1.4);
      const gustWave = Math.max(0, Math.sin(elapsed * 0.85 + Math.sin(elapsed * 0.31) * 1.6));
      windGust += (gustWave * gustWave - windGust) * Math.min(1, dt * 2.4);
      const wind = windCurrent * (0.7 + 0.65 * windGust);
      for (let i = 0; i < built.windmillBlades.length; i++) {
        const blades = built.windmillBlades[i];
        const gustKick = 1 + windGust * (0.45 + 0.25 * Math.sin(elapsed * 6.5 + i * 1.9));
        blades.rotation.z += dt * (0.35 + wind * 1.85) * gustKick;
      }
      for (let i = 0; i < built.lighthouseBeams.length; i++) {
        built.lighthouseBeams[i].rotation.y += dt * (0.52 + i * 0.09);
      }
      for (const sp of built.volcanoSparks) {
        const life = (elapsed * sp.speed + sp.phase) % 1;
        sp.mesh.position.set(
          Math.cos(sp.angle + life * 1.2) * (sp.radial + life * 0.9),
          0.35 + life * 4.4,
          Math.sin(sp.angle + life * 1.2) * (sp.radial + life * 0.9),
        );
        const sc = Math.max(0.15, (1 - life) * 1.25);
        sp.mesh.scale.setScalar(sc);
      }
      for (const b of built.balloons) {
        const bob = Math.sin(elapsed * 0.8 + b.phase) * 0.85;
        const lateral = Math.sin(elapsed * 0.12 + b.phase * 0.7) * (1.1 * windCurrent + 1.5 * windGust) + windGust * 0.5 * Math.sin(elapsed * 0.37 + b.phase);
        b.group.position.copy(b.baseDir).multiplyScalar(b.baseRadius + bob).addScaledVector(b.driftDir, lateral);
        const swayRoll = Math.sin(elapsed * 0.55 + b.phase * 1.3) * (0.06 + 0.07 * windCurrent) + windGust * 0.055 * Math.sin(elapsed * 1.8 + b.phase);
        const swayPitch = Math.cos(elapsed * 0.43 + b.phase * 0.9) * (0.05 + 0.06 * windCurrent) + windGust * 0.04 * Math.sin(elapsed * 1.35 + b.phase * 1.7);
        b.group.quaternion.setFromUnitVectors(BALLOON_UP, b.baseDir);
        balloonTilt.setFromAxisAngle(BALLOON_TILT_X, swayPitch);
        b.group.quaternion.multiply(balloonTilt);
        balloonTilt.setFromAxisAngle(BALLOON_TILT_Z, swayRoll);
        b.group.quaternion.multiply(balloonTilt);
      }
      built.updateEffects(dt, elapsed, screen === 'explore' ? activeMode : undefined, crafts[activeMode].speed, wind);

      if (!manualWeather) {
        weatherTimer += dt;
        if (weatherTimer >= WEATHER_PERIOD_SEC) {
          weatherTimer = 0;
          const idx = WEATHER_ORDER.indexOf(weather);
          applyWeather(WEATHER_ORDER[(idx + 1) % WEATHER_ORDER.length]);
        }
      }

      if (screen === 'title') {
        worldPivot.rotateOnWorldAxis(menuSpinAxis, dt * 0.042);
        // Subtle serene camera breathing / weightless orbital float
        camera.position.set(
          Math.sin(elapsed * 0.19) * 3.6,
          4 + Math.cos(elapsed * 0.14) * 2.4,
          212 + Math.sin(elapsed * 0.12) * 3.2,
        );
        camera.lookAt(0, 0, 0);
      } else {
        // Active spherical steering & checkpoint collection!
        pulseCooldown = Math.max(0, pulseCooldown - dt);
        boostTimer = Math.max(0, boostTimer - dt);
        if (toastTimer > 0) toastTimer = Math.max(0, toastTimer - dt);
        if (!routeCleared) playElapsed += dt;

        if (!orbitCamera) {
          const c = crafts[activeMode];
          const cfg = MODE_PHYSICS[activeMode];

          // Boat & Carpet stay still (0) unless W accelerator is held!
          // Biplane glides softly on baseSpeed and accelerates with W / slows with S.
          let speedGoal = cfg.baseSpeed;
          if (input.forward > 0) speedGoal = cfg.maxSpeed;
          else if (input.forward < 0) speedGoal = cfg.minSpeed;
          if (boostTimer > 0 && (activeMode === 'biplane' || input.forward > 0)) {
            speedGoal += 0.055;
          }
          c.speed += (speedGoal - c.speed) * Math.min(1, dt * (input.forward === 0 && cfg.baseSpeed === 0 ? 3.2 : 4.2));

          // Speed- and wind-responsive bank for plane/carpet (boat roll uses its own spring below)
          const speedRatio = Math.min(1, c.speed / Math.max(cfg.maxSpeed, 0.001));
          const windAmp = weather === 'rain' ? 1.5 : weather === 'breezy' ? 1 : weather === 'mist' ? 0.55 : 0.35;
          const gust = Math.sin(elapsed * 0.9 + c.up.x * 3.1) * Math.cos(elapsed * 0.37 + c.up.z * 2.3) * windAmp;
          if (activeMode !== 'boat') {
            const bankGoal = -input.turn * (0.26 + 0.2 * speedRatio) + gust * 0.05;
            c.bank += (bankGoal - c.bank) * Math.min(1, dt * 6.5);
          }

          // Turn even while hovering slowly so boat/carpet feel responsive!
          const effectiveTurn = input.turn * cfg.turnRate * dt;
          const nextMove = stepOnSphere(c.up, c.forward, c.speed, effectiveTurn, dt);

          let pitchGoal = 0;
          if (activeMode === 'boat') {
            if (c.speed > 0.002) {
              const elev = sampleRawElevation(nextMove.up, worldData.noiseOffsets) - worldData.seaLevelThreshold;
              if (elev < 0.015) {
                c.up = nextMove.up;
                c.forward = nextMove.forward;
              } else {
                const slide = stepOnSphere(c.up, c.forward, 0, (input.turn === 0 ? 1 : input.turn) * 1.45 * dt, dt);
                c.forward = slide.forward;
              }
            } else {
              c.forward = nextMove.forward;
            }
            // Wave-matched heave, pitch and roll with inertial spring damping
            const n = toV3(c.up).normalize();
            const fwd = toV3(c.forward).normalize();
            const right = new THREE.Vector3().crossVectors(n, fwd).normalize();
            const waveAt = (p: THREE.Vector3) =>
              0.055 * Math.sin(89 * p.x + 64 * p.z + 1.7 * elapsed) +
              0.032 * Math.sin(113 * p.y - 56 * p.z + 2.1 * elapsed);
            const w0 = waveAt(n);
            const eps = 0.06;
            const slopeF = (waveAt(n.clone().addScaledVector(fwd, eps)) - w0) / eps;
            const slopeR = (waveAt(n.clone().addScaledVector(right, eps)) - w0) / eps;

            c.heaveVel += (w0 - c.heave) * 26 * dt;
            c.heaveVel *= Math.exp(-dt * 4.2);
            c.heave += c.heaveVel * dt;

            const pitchTarget = THREE.MathUtils.clamp(Math.atan(slopeF) * 0.18, -0.16, 0.16) + c.speed * 0.7 + input.turn * speedRatio * 0.04;
            c.pitchVel += (pitchTarget - c.pitch) * 18 * dt;
            c.pitchVel *= Math.exp(-dt * 3.6);
            c.pitch += c.pitchVel * dt;

            const rollTarget = THREE.MathUtils.clamp(-Math.atan(slopeR) * 0.2, -0.2, 0.2) - input.turn * (0.05 + speedRatio * 0.18);
            c.rollVel += (rollTarget - c.bank) * 20 * dt;
            c.rollVel *= Math.exp(-dt * 3.2);
            c.bank += c.rollVel * dt;

            c.alt = SIZES.boatAltitude + c.heave;
          } else {
            c.up = nextMove.up;
            c.forward = nextMove.forward;
            // Gentle gravity sink whenever plane/carpet throttles/moves — ArrowUp climbs!
            const movingSink = c.speed > 0.012 ? cfg.sinkRate * (0.45 + (c.speed / Math.max(cfg.maxSpeed, 0.01)) * 0.75) : 0;
            // Check swirling ocean wind vortex updrafts for free joyful lift!
            let updraftLift = 0;
            for (const vd of built.getVortexDirs()) {
              if (angularDistance(c.up, vd) < 0.11) {
                updraftLift = 7.5;
                break;
              }
            }
            // Subtle glide lift + wind gust lift; carpet also undulates softly in flight
            const glideLift = c.speed > 0.012 && input.climb <= 0 ? 0.22 * speedRatio : 0;
            const gustLift = gust * (activeMode === 'carpet' ? 1.15 : 0.8);
            const climbVel = input.climb * cfg.climbRate + updraftLift + gustLift + glideLift - movingSink;
            c.alt += climbVel * dt;

            // Clamp softly between ground safety floor and comfortable sky ceiling
            const groundH =
              sampleSurfaceRadius(c.up, worldData.noiseOffsets, worldData.seaLevelThreshold, worldData.volcanoDir) -
              GLOBE_RADIUS;
            const floor = Math.max(cfg.minAlt, groundH + 1.45);
            if (c.alt < floor) c.alt = floor;
            if (c.alt > cfg.maxAlt) c.alt = cfg.maxAlt;
            if (activeMode === 'carpet') {
              c.alt += Math.sin(elapsed * 2.35 + speedRatio * 1.4) * 0.055 * (0.35 + speedRatio);
            }

            pitchGoal = Math.max(
              -0.26,
              Math.min(
                0.32,
                input.climb * 0.25 -
                  (movingSink > 0 && input.climb <= 0 ? 0.08 : 0) +
                  speedRatio * 0.04 +
                  gust * 0.012,
              ),
            );
            c.pitch += (pitchGoal - c.pitch) * Math.min(1, dt * 5.0);
          }

          built.placeVehicle(activeMode, c.up, c.forward, c.alt, c.bank, c.pitch);

          if (activeMode === 'biplane') {
            if (raceStage === -1) {
              if (angularDistance(c.up, route.start.dir) <= 0.075) raceHold += dt;
              else raceHold = 0;
              if (raceHold >= 1.3) {
                raceStage = 0;
                raceHold = 0;
                raceTime = 0;
              }
            } else if (raceStage >= 0 && raceStage <= 5) {
              raceTime += dt;
              const target = route.rings[raceStage];
              if (target && angularDistance(c.up, target.dir) <= cfg.hitAngle && collectCheckpoint(target.id)) {
                raceStage = Math.min(6, raceStage + 1);
              }
            } else if (raceStage === 6) {
              raceTime += dt;
              if (angularDistance(c.up, route.finish.dir) <= cfg.hitAngle) {
                raceStage = 7;
                if (!announcedChains.has('ring')) {
                  announcedChains.add('ring');
                  const note = 'Wind race complete · Biplane leveled up!';
                  showToast(note, 4.8);
                  playCallbacks.onCollect?.('ring', note, clearedIds.size, true);
                }
                if (!routeCleared && clearedIds.size >= allCheckpoints().length) {
                  routeCleared = true;
                  showToast('The sky is clear. Take one slow breath.', 6.0);
                  playCallbacks.onRouteCleared?.(playElapsed);
                }
              }
            }
            const raceFrame = tangentFrame(c.up, c.forward);
            const targetDir =
              raceStage === -1
                ? route.start.dir
                : raceStage >= 0 && raceStage <= 5
                  ? route.rings[raceStage]?.dir
                  : raceStage === 6
                    ? route.finish.dir
                    : null;
            const bearing = targetDir
              ? Math.atan2(
                  toV3(targetDir).dot(toV3(raceFrame.right)),
                  toV3(targetDir).dot(toV3(raceFrame.forward)),
                )
              : 0;
            if (!targetDir) raceHint = '';
            else if (Math.abs(bearing) < 0.12) raceHint = 'Ahead';
            else if (Math.abs(bearing) > 2.6) raceHint = 'Turn back';
            else raceHint = bearing > 0 ? 'Right' : 'Left';
          } else {
            raceHold = 0;
            raceHint = '';
          }
          built.setRaceStage(raceStage);

          // Collect nearby checkpoints smoothly!
          for (const cp of activeCheckpoints()) {
            if (clearedIds.has(cp.id)) continue;
            if (activeMode === 'biplane') continue;
            if (angularDistance(c.up, cp.dir) <= cfg.hitAngle) {
              collectCheckpoint(cp.id);
            }
          }

          // Smooth gimbal-free chase camera rotating worldPivot
          computeBasisQuat(c.up, c.forward, targetQuat);
          worldPivot.quaternion.slerp(targetQuat, Math.min(1, dt * 7.5));
          const camTarget = new THREE.Vector3(0, GLOBE_RADIUS + c.alt, -3.5);
          const desiredPos = new THREE.Vector3(0, GLOBE_RADIUS + c.alt + cfg.camUp, cfg.camBack);
          camera.position.lerp(desiredPos, Math.min(1, dt * 6.0));
          camera.lookAt(camTarget);
          liveChaseTarget.copy(camTarget);
        }
        // Ease FOV smoothly in chase and orbit views (wider on exhale, gentle return)
        const targetFov = boostTimer > 0 ? 60 : 54;
        if (Math.abs(camera.fov - targetFov) > 0.01) {
          const fovRate = targetFov > camera.fov ? 3.4 : 2.2;
          camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-dt * fovRate));
          camera.updateProjectionMatrix();
        }
      }

      built.ocean.uniforms.uTime.value = elapsed;
      if (frozenDayFactor === null) {
        const period = screen === 'title' ? MENU_CYCLE_SEC : GAME_CYCLE_SEC;
        // Stretch night time by 2.5x while keeping daytime and sunset pacing unchanged
        const tNight = Math.min(1, Math.max(0, (0.45 - currentDayFactor) / 0.25));
        const nightBlend = tNight * tNight * (3 - 2 * tNight);
        const rate = 1 - nightBlend * (1 - 1 / 2.5);
        cyclePhase = (cyclePhase + (dt * rate) / period) % 1;
        const dayFactor = (Math.sin(cyclePhase * Math.PI * 2 - Math.PI / 2) + 1) * 0.5;
        applyAtmosphere(dayFactor);
      }
      if (screen === 'explore' && !orbitCamera) {
        const ac = crafts[activeMode];
        shadowFocusPos.set(ac.up.x, ac.up.y, ac.up.z).multiplyScalar(GLOBE_RADIUS + ac.alt).applyQuaternion(worldPivot.quaternion);
      } else {
        shadowFocusPos.set(0, 0, 0);
      }
      const nightAmt = Math.max(0, 1 - currentDayFactor * 1.65);
      const sunsetAmt = Math.max(0, 1 - Math.abs(currentDayFactor - 0.5) * 2.5);
      // Keep directional sun/moon vector synced cleanly into shadow rig every frame
      sun.position.copy(worldSunDir).multiplyScalar(175);
      shadowRig.update({
        sun,
        screen,
        orbitCamera,
        focusWorldPos: shadowFocusPos,
        dayFactor: currentDayFactor,
        sunsetAmt,
        nightAmt,
        weather,
      });
      // Transform world sun direction into worldPivot local space so visible 3D sun disk & shadows align 100%!
      invPivotQuat.copy(worldPivot.quaternion).invert();
      localSunDir.copy(worldSunDir).applyQuaternion(invPivotQuat).normalize();
      skyDome.update({
        elapsed,
        dayFactor: currentDayFactor,
        sunsetAmt,
        nightAmt,
        localSunDir,
        weather,
      });
      if (orbitCamera) controls.update();
      if (goFlight) {
        const reducedMotion =
          typeof window !== 'undefined' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const progress = reducedMotion
          ? 1
          : Math.min(1, (performance.now() - goFlight.t0) / 3000);
        if (progress >= 1) {
          goFlight = null;
        } else {
          goFlight.livePos.copy(camera.position);
          goFlight.liveQuat.copy(camera.quaternion);
          goFlight.livePivot.copy(worldPivot.quaternion);
          goFlight.liveTarget.copy(liveChaseTarget);
          goFlight.liveFov = camera.fov;

          const k = progress * progress * (3 - 2 * progress);
          worldPivot.quaternion
            .copy(goFlight.titlePivot)
            .slerp(goFlight.livePivot, k);

          const fromDir = goFlight.titlePos.clone().normalize();
          const toDir = goFlight.livePos.clone().normalize();
          const radius = THREE.MathUtils.lerp(
            goFlight.titlePos.length(),
            goFlight.livePos.length(),
            k,
          );
          const turn = new THREE.Quaternion().setFromUnitVectors(fromDir, toDir);
          const dir = fromDir.applyQuaternion(
            new THREE.Quaternion().slerpQuaternions(
              new THREE.Quaternion(),
              turn,
              k,
            ),
          );
          camera.position.copy(dir.multiplyScalar(radius));
          camera.lookAt(goFlight.liveTarget.clone().multiplyScalar(k));
          camera.fov = THREE.MathUtils.lerp(44, 54, k);
          camera.updateProjectionMatrix();
        }
      }
      renderer.render(scene, camera);
    },
    dispose() {
      skyDome.dispose();
      shadowRig.dispose();
      controls.dispose();
      built.dispose();
      renderer.dispose();
    },
  };
}
