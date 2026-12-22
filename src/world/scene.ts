import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Vec3 } from '../core/sphere.ts';
import { buildWorldMeshes, type BuiltWorld } from './buildWorld.ts';
import { GLOBE_RADIUS, SIZES } from './ratios.ts';
import { generateCheckpointRoute, maxChainGap, type CheckpointRoute } from './routes.ts';
import { generateWorldData, sampleSurfaceRadius, STATIC_WORLD_SEED } from './terrain.ts';

export type CameraPreset = 'overview' | 'biplane' | 'boat' | 'carpet' | 'village' | 'volcano' | 'lighthouse';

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

export function createWorldScene(canvas: HTMLCanvasElement, initialRouteSeed = 1) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#2794b8');
  scene.fog = new THREE.Fog('#4eb6cc', 95, 290);

  const camera = new THREE.PerspectiveCamera(52, 1, 0.2, 600);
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
  const fill = new THREE.DirectionalLight('#8dd9f2', 0.55);
  fill.position.set(-90, -30, -100);
  scene.add(fill);

  const worldPivot = new THREE.Group();
  scene.add(worldPivot);

  const worldData = generateWorldData(STATIC_WORLD_SEED);
  let route: CheckpointRoute = generateCheckpointRoute(worldData, initialRouteSeed);
  const built: BuiltWorld = buildWorldMeshes(worldData, route);
  worldPivot.add(built.root);

  /** Rotates globe so `dir` is upright (+Y) and `forward` points directly away from camera (-Z). */
  const focusAlong = (dir: Vec3, forward: Vec3, alt: number, distBack: number, distUp: number) => {
    const up = toV3(dir).normalize();
    const fwd = toV3(forward).clone().addScaledVector(up, -toV3(forward).dot(up)).normalize();
    const negFwd = fwd.clone().negate();
    // Right-handed basis (X, Y, Z) with X = Y × Z = up × (-fwd) so det === +1 (no reflection!).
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
      const vDir = toV3(worldData.volcanoDir).normalize();
      worldPivot.quaternion.setFromUnitVectors(vDir, new THREE.Vector3(0.32, 0.52, 0.79).normalize());
      camera.position.set(0, 42, 138);
      controls.target.set(0, 0, 0);
      controls.update();
      return;
    }
    if (preset === 'biplane') {
      focusAlong(worldData.biplaneDir, worldData.biplaneForward, SIZES.biplaneAltitude, 11.5, 4.6);
    } else if (preset === 'boat') {
      focusAlong(worldData.boatDir, worldData.boatForward, SIZES.boatAltitude + 0.5, 10.5, 4.2);
    } else if (preset === 'carpet') {
      focusAlong(worldData.carpetDir, worldData.carpetForward, SIZES.carpetAltitude, 11.5, 4.8);
    } else if (preset === 'village') {
      const v = worldData.villages[0];
      const r = sampleSurfaceRadius(v.center, worldData.noiseOffsets, worldData.seaLevelThreshold, worldData.volcanoDir);
      focusAlong(v.center, v.dockForward, r - GLOBE_RADIUS + 0.8, 16, 7.5);
    } else if (preset === 'volcano') {
      focusAlong(worldData.volcanoDir, worldData.biplaneForward, SIZES.volcanoHeight * 0.75, 28, 11);
    } else if (preset === 'lighthouse') {
      const r = sampleSurfaceRadius(
        worldData.lighthouseDir,
        worldData.noiseOffsets,
        worldData.seaLevelThreshold,
        worldData.volcanoDir,
      );
      focusAlong(worldData.lighthouseDir, worldData.boatForward, r - GLOBE_RADIUS + 2.0, 16, 5.5);
    }
  };
  applyCameraPreset('biplane');

  const setRouteSeed = (nextRouteSeed: number) => {
    route = generateCheckpointRoute(worldData, nextRouteSeed);
    built.setRoute(route);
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
      planetoids: worldData.planetoids.length,
      rings: route.rings.length,
      lanterns: route.lanterns.length,
      wisps: route.wisps.length,
      maxGapDeg: Math.round((maxGap * 180) / Math.PI),
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
    };
  };

  return {
    resize,
    setRouteSeed,
    applyCameraPreset,
    getStats,
    isModelsLoaded: () => built.isModelsLoaded(),
    update(dt: number, elapsed: number) {
      if (built.propeller) built.propeller.rotation.z += dt * 18;
      for (const blades of built.windmillBlades) {
        blades.rotation.y += dt * 0.9;
      }
      built.lighthouseBeam.rotation.y += dt * 0.55;
      for (const b of built.balloons) {
        const bob = Math.sin(elapsed * 0.8 + b.phase) * 0.7;
        b.group.position.copy(b.baseDir).multiplyScalar(b.baseRadius + bob);
      }
      for (const p of built.planetoids) {
        p.mesh.rotation.y += dt * p.spinSpeed;
      }
      controls.update();
      renderer.render(scene, camera);
    },
    dispose() {
      controls.dispose();
      built.dispose();
      renderer.dispose();
    },
  };
}
