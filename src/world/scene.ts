import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { type Vec3 } from '../core/sphere.ts';
import { buildWorldMeshes, type BuiltWorld } from './buildWorld.ts';
import { GLOBE_RADIUS, SIZES } from './ratios.ts';
import { generateWorldData, sampleSurfaceRadius } from './terrain.ts';

export type CameraPreset = 'overview' | 'biplane' | 'boat' | 'carpet' | 'village' | 'volcano' | 'lighthouse';

export interface WorldStats {
  seed: number;
  radius: number;
  landPct: number;
  oceanPct: number;
  pines: number;
  palms: number;
  rocks: number;
  houses: number;
  balloons: number;
  planetoids: number;
  drawCalls: number;
  triangles: number;
}

function toV3(v: Vec3): THREE.Vector3 {
  return new THREE.Vector3(v.x, v.y, v.z);
}

export function createWorldScene(canvas: HTMLCanvasElement, initialSeed = 7) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  // Plain solid sky background — NO custom sky shader yet.
  scene.background = new THREE.Color('#2794b8');
  scene.fog = new THREE.Fog('#4fb5cc', 90, 290);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.2, 600);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 4;
  controls.maxDistance = 260;

  // Clean sunlit 3-point lighting (standard Three.js lights only)
  const hemi = new THREE.HemisphereLight('#d9f5ff', '#3a664c', 1.1);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight('#fff5db', 2.0);
  sun.position.set(110, 130, 85);
  scene.add(sun);

  const fill = new THREE.DirectionalLight('#8dd9f2', 0.55);
  fill.position.set(-90, -30, -100);
  scene.add(fill);

  const worldPivot = new THREE.Group();
  scene.add(worldPivot);
  let built: BuiltWorld | null = null;
  let activePreset: CameraPreset = 'overview';

  const applyCameraPreset = (preset: CameraPreset) => {
    if (!built) return;
    activePreset = preset;
    const d = built.data;
    sun.position.set(85, 135, 95);
    camera.up.set(0, 1, 0);

    if (preset === 'overview') {
      const vDir = toV3(d.volcanoDir).normalize();
      worldPivot.quaternion.setFromUnitVectors(vDir, new THREE.Vector3(0.32, 0.52, 0.79).normalize());
      camera.position.set(0, 42, 138);
      controls.target.set(0, 0, 0);
      controls.update();
      return;
    }

    const focusPoint = (dir: Vec3, alt: number, distBack: number, distUp: number) => {
      const up = toV3(dir).normalize();
      // Rotate the entire globe so the focused point stands straight up at the north pole (0, 1, 0).
      // OrbitControls then drags & zooms smoothly around a perfectly level horizon!
      worldPivot.quaternion.setFromUnitVectors(up, new THREE.Vector3(0, 1, 0));
      const target = new THREE.Vector3(0, GLOBE_RADIUS + alt, 0);
      camera.position.set(0, GLOBE_RADIUS + alt + distUp, distBack);
      controls.target.copy(target);
      controls.update();
    };

    if (preset === 'biplane') {
      focusPoint(d.biplaneDir, SIZES.biplaneAltitude, 11.5, 5.2);
    } else if (preset === 'boat') {
      focusPoint(d.boatDir, SIZES.boatAltitude + 0.4, 9.5, 4.6);
    } else if (preset === 'carpet') {
      focusPoint(d.carpetDir, SIZES.carpetAltitude, 11.0, 5.2);
    } else if (preset === 'village') {
      const v = d.villages[0];
      const r = sampleSurfaceRadius(v.center, d.noiseOffsets, d.seaLevelThreshold, d.volcanoDir);
      focusPoint(v.center, r - GLOBE_RADIUS + 0.8, 16, 7.5);
    } else if (preset === 'volcano') {
      focusPoint(d.volcanoDir, SIZES.volcanoHeight * 0.78, 28, 11);
    } else if (preset === 'lighthouse') {
      const r = sampleSurfaceRadius(d.lighthouseDir, d.noiseOffsets, d.seaLevelThreshold, d.volcanoDir);
      focusPoint(d.lighthouseDir, r - GLOBE_RADIUS + 2.0, 15, 5.5);
    }
  };

  const loadSeed = (seed: number) => {
    if (built) {
      worldPivot.remove(built.root);
      built.dispose();
    }
    const data = generateWorldData(seed);
    built = buildWorldMeshes(data);
    worldPivot.add(built.root);
    applyCameraPreset(activePreset);
  };

  loadSeed(initialSeed);

  const resize = () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / Math.max(height, 1);
    camera.updateProjectionMatrix();
  };
  resize();

  const getStats = (): WorldStats => {
    const d = built!.data;
    const houses = d.villages.reduce((acc, v) => acc + v.houses.length, 0);
    return {
      seed: d.seed,
      radius: GLOBE_RADIUS,
      landPct: Math.round(d.landRatio * 100),
      oceanPct: Math.round((1 - d.landRatio) * 100),
      pines: d.pines.length,
      palms: d.palms.length,
      rocks: d.rocks.length,
      houses,
      balloons: d.balloons.length,
      planetoids: d.planetoids.length,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
    };
  };

  return {
    resize,
    loadSeed,
    applyCameraPreset,
    getStats,
    isModelsLoaded: () => built?.isModelsLoaded() ?? false,
    update(dt: number, elapsed: number) {
      if (built) {
        if (built.propeller) {
          built.propeller.rotation.z += dt * 18;
        }
        for (const blades of built.windmillBlades) {
          blades.rotation.z += dt * 0.9;
        }
        built.lighthouseBeam.rotation.y += dt * 0.55;
        for (const b of built.balloons) {
          const bob = Math.sin(elapsed * 0.8 + b.phase) * 0.7;
          b.group.position.copy(b.baseDir).multiplyScalar(b.baseRadius + bob);
        }
        for (const p of built.planetoids) {
          p.mesh.rotation.y += dt * p.spinSpeed;
        }
      }
      controls.update();
      renderer.render(scene, camera);
    },
    dispose() {
      controls.dispose();
      if (built) built.dispose();
      renderer.dispose();
    },
  };
}
