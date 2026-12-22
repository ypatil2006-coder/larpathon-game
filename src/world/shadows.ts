import * as THREE from 'three';
import { GLOBE_RADIUS } from './ratios.ts';

export interface RealtimeShadowRig {
  update(params: {
    sun: THREE.DirectionalLight;
    screen: 'title' | 'explore';
    orbitCamera: boolean;
    focusWorldPos: THREE.Vector3;
    dayFactor: number;
    sunsetAmt: number;
    nightAmt: number;
    weather: 'clear' | 'breezy' | 'rain' | 'mist';
  }): void;
  applyMeshFlags(root: THREE.Object3D): void;
  dispose(): void;
}

const SHADOW_MAP_SIZE = 2048;

// Frustum half-extents (orthographic width = 2 * halfExtent)
const OVERVIEW_HALF_EXTENT = GLOBE_RADIUS + 18; // ~±78 around globe origin
const EXPLORE_HALF_EXTENT = 28; // ~±28 around active craft (~0.027u/texel @ 2048)

// Light anchor distance & depth bounds derived from globe scale
const SUN_DISTANCE = GLOBE_RADIUS + 115; // 175u behind snapped shadow center
const OVERVIEW_DEPTH_HALF = GLOBE_RADIUS + 26; // covers peaks, balloons, clouds
const EXPLORE_DEPTH_HALF_MIN = 56; // keeps tall hills/clouds sun-side inside frustum

// Bias tuning (interpolated between crisp explore close-up and wide overview)
const BIAS_EXPLORE = -0.00035;
const BIAS_OVERVIEW = -0.00055;
const NORMAL_BIAS_EXPLORE = 0.045;
const NORMAL_BIAS_OVERVIEW = 0.11;

// Softness & smoothing
const FOCUS_SMOOTH = 0.18;
const EXTENT_SMOOTH = 0.14;
const SHADOW_SETTLE_EPS = 0.02;

const ORIGIN = new THREE.Vector3(0, 0, 0);
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const FALLBACK_UP = new THREE.Vector3(0, 0, 1);

const WEATHER_INTENSITY_MULT: Record<'clear' | 'breezy' | 'rain' | 'mist', number> = {
  clear: 1.0,
  breezy: 0.94,
  rain: 0.7,
  mist: 0.58,
};

const WEATHER_RADIUS: Record<'clear' | 'breezy' | 'rain' | 'mist', number> = {
  clear: 2.0,
  breezy: 2.2,
  rain: 2.8,
  mist: 3.3,
};

type ShadowWithIntensity = THREE.DirectionalLightShadow & { intensity: number };

function isMaterialShadowEligible(mat: THREE.Material | null | undefined): boolean {
  if (!mat) return false;
  if (mat instanceof THREE.ShaderMaterial) return false;
  if (mat.blending === THREE.AdditiveBlending) return false;
  if (mat.transparent && mat.depthWrite === false) return false;
  if (mat instanceof THREE.MeshBasicMaterial && mat.transparent) return false;
  return true;
}

function isMeshMaterialAllowedForCloud(mat: THREE.Material | null | undefined): boolean {
  if (!mat) return false;
  if (mat instanceof THREE.ShaderMaterial) return false;
  if (mat.blending === THREE.AdditiveBlending) return false;
  return true;
}

/**
 * Configures crisp, texel-snapped real-time directional shadows for the spherical globe.
 * Tightly frames the active craft during close-up exploration and smoothly expands to cover
 * the entire planet and clouds during title / overview views.
 */
export function setupRealtimeShadows(
  renderer: THREE.WebGLRenderer,
  sun: THREE.DirectionalLight,
  scene: THREE.Scene,
): RealtimeShadowRig {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = true;

  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  if (sun.shadow.map) {
    sun.shadow.map.dispose();
    sun.shadow.map = null;
  }

  const addedTargetToScene = sun.target.parent === null;
  if (addedTargetToScene) {
    scene.add(sun.target);
  }

  const shadowCam = sun.shadow.camera;
  shadowCam.left = -OVERVIEW_HALF_EXTENT;
  shadowCam.right = OVERVIEW_HALF_EXTENT;
  shadowCam.top = OVERVIEW_HALF_EXTENT;
  shadowCam.bottom = -OVERVIEW_HALF_EXTENT;
  shadowCam.near = Math.max(10, SUN_DISTANCE - OVERVIEW_DEPTH_HALF);
  shadowCam.far = SUN_DISTANCE + OVERVIEW_DEPTH_HALF;
  shadowCam.updateProjectionMatrix();

  sun.shadow.bias = BIAS_OVERVIEW;
  sun.shadow.normalBias = NORMAL_BIAS_OVERVIEW;
  sun.shadow.radius = WEATHER_RADIUS.breezy;

  // Scratch vectors to keep update() allocation-free
  const sunDir = sun.position.clone().normalize();
  if (sunDir.lengthSq() < 1e-6) sunDir.set(0.45, 0.72, 0.52).normalize();
  const lastWrittenSunPos = new THREE.Vector3(Infinity, Infinity, Infinity);
  const smoothedCenter = new THREE.Vector3(0, 0, 0);
  const targetCenter = new THREE.Vector3(0, 0, 0);
  const lightRight = new THREE.Vector3();
  const lightUp = new THREE.Vector3();
  const snappedTarget = new THREE.Vector3();

  let currentExtent = OVERVIEW_HALF_EXTENT;
  let initialized = false;
  let lastNear = shadowCam.near;
  let lastFar = shadowCam.far;
  let lastExtent = currentExtent;

  return {
    update({ sun: activeSun, screen, orbitCamera, focusWorldPos, dayFactor, sunsetAmt, nightAmt, weather }) {
      const isOverview = screen === 'title' || orbitCamera;
      const desiredExtent = isOverview ? OVERVIEW_HALF_EXTENT : EXPLORE_HALF_EXTENT;
      targetCenter.copy(isOverview ? ORIGIN : focusWorldPos);

      // Capture external sun direction updates (e.g. from day/night arc) without drifting
      // when caller pauses sun movement (frozenDayFactor).
      if (activeSun.position.distanceToSquared(lastWrittenSunPos) > 1e-5) {
        if (activeSun.position.lengthSq() > 1e-6) {
          sunDir.copy(activeSun.position).normalize();
        }
      }

      if (!initialized) {
        smoothedCenter.copy(targetCenter);
        currentExtent = desiredExtent;
        initialized = true;
      } else {
        smoothedCenter.lerp(targetCenter, FOCUS_SMOOTH);
        if (smoothedCenter.distanceToSquared(targetCenter) < 1e-4) {
          smoothedCenter.copy(targetCenter);
        }
        currentExtent += (desiredExtent - currentExtent) * EXTENT_SMOOTH;
        if (Math.abs(desiredExtent - currentExtent) < SHADOW_SETTLE_EPS) {
          currentExtent = desiredExtent;
        }
      }

      // Build light-space basis matching Three.js DirectionalLight camera orientation
      const refUp = Math.abs(sunDir.y) > 0.99 ? FALLBACK_UP : WORLD_UP;
      lightRight.crossVectors(refUp, sunDir).normalize();
      lightUp.crossVectors(sunDir, lightRight).normalize();

      // Snap frustum center to texel grid in light space to eliminate shadow swimming
      const texelSize = (currentExtent * 2) / SHADOW_MAP_SIZE;
      const snappedX = Math.round(smoothedCenter.dot(lightRight) / texelSize) * texelSize;
      const snappedY = Math.round(smoothedCenter.dot(lightUp) / texelSize) * texelSize;
      const centerZ = smoothedCenter.dot(sunDir);

      snappedTarget
        .set(0, 0, 0)
        .addScaledVector(lightRight, snappedX)
        .addScaledVector(lightUp, snappedY)
        .addScaledVector(sunDir, centerZ);

      activeSun.target.position.copy(snappedTarget);
      activeSun.target.updateMatrixWorld();

      activeSun.position.copy(snappedTarget).addScaledVector(sunDir, SUN_DISTANCE);
      lastWrittenSunPos.copy(activeSun.position);

      const tOverview = THREE.MathUtils.clamp(
        (currentExtent - EXPLORE_HALF_EXTENT) / (OVERVIEW_HALF_EXTENT - EXPLORE_HALF_EXTENT),
        0,
        1,
      );

      // Tighten near/far depth span dynamically for maximal shadow precision
      const depthHalf = THREE.MathUtils.lerp(
        Math.max(EXPLORE_DEPTH_HALF_MIN, currentExtent + 24),
        OVERVIEW_DEPTH_HALF,
        tOverview,
      );
      const nextNear = Math.max(10, SUN_DISTANCE - depthHalf);
      const nextFar = SUN_DISTANCE + depthHalf;

      const cam = activeSun.shadow.camera;
      if (
        Math.abs(currentExtent - lastExtent) > 1e-4 ||
        Math.abs(nextNear - lastNear) > 1e-3 ||
        Math.abs(nextFar - lastFar) > 1e-3
      ) {
        cam.left = -currentExtent;
        cam.right = currentExtent;
        cam.top = currentExtent;
        cam.bottom = -currentExtent;
        cam.near = nextNear;
        cam.far = nextFar;
        cam.updateProjectionMatrix();
        lastExtent = currentExtent;
        lastNear = nextNear;
        lastFar = nextFar;
      }

      activeSun.shadow.bias = THREE.MathUtils.lerp(BIAS_EXPLORE, BIAS_OVERVIEW, tOverview);
      activeSun.shadow.normalBias = THREE.MathUtils.lerp(
        NORMAL_BIAS_EXPLORE,
        NORMAL_BIAS_OVERVIEW,
        tOverview,
      );
      activeSun.shadow.radius = WEATHER_RADIUS[weather] + tOverview * 0.3;

      // Soften shadow contrast gently during mist/rain/night while keeping crisp golden sunset
      // and legible moonlight shadows. Guarded for Three.js versions prior to r168.
      if ('intensity' in activeSun.shadow) {
        const d = THREE.MathUtils.clamp(dayFactor, 0, 1);
        const s = THREE.MathUtils.clamp(sunsetAmt, 0, 1);
        const n = THREE.MathUtils.clamp(nightAmt, 0, 1);
        const baseIntensity =
          0.92 * d +
          0.94 * s +
          0.62 * n;
        const normWeight = Math.max(d + s + n, 1e-4);
        const timeIntensity = baseIntensity / normWeight;
        const softened = THREE.MathUtils.clamp(
          timeIntensity * WEATHER_INTENSITY_MULT[weather],
          0.28,
          0.96,
        );
        (activeSun.shadow as ShadowWithIntensity).intensity = softened;
      }
    },

    applyMeshFlags(root: THREE.Object3D) {
      root.traverse((obj) => {
        if (
          obj instanceof THREE.Points ||
          obj instanceof THREE.Line ||
          obj instanceof THREE.Sprite ||
          !(obj instanceof THREE.Mesh)
        ) {
          return;
        }

        const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
        const isCloud = obj.userData?.isCloud === true;
        const noShadowCast = obj.userData?.noShadowCast === true;

        if (isCloud) {
          const cloudCanCast = materials.length > 0 && materials.every(isMeshMaterialAllowedForCloud);
          obj.castShadow = cloudCanCast;
          // Avoid self-shadow acne on fluffy translucent/matte cloud undersides
          obj.receiveShadow = false;
          return;
        }

        const eligible = materials.length > 0 && materials.every(isMaterialShadowEligible);
        if (!eligible) {
          obj.castShadow = false;
          obj.receiveShadow = false;
          return;
        }

        obj.castShadow = !noShadowCast;
        obj.receiveShadow = true;
      });
    },

    dispose() {
      sun.castShadow = false;
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
      if (addedTargetToScene && sun.target.parent === scene) {
        scene.remove(sun.target);
      }
    },
  };
}
