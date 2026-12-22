import { oceanGameplayUniform } from './oceanShader.ts';
import * as THREE from 'three';
import { loadGlb } from '../assets/loader.ts';
import { angularDistance, type Vec3 } from '../core/sphere.ts';
import { GLOBE_RADIUS, RATIOS, SIZES } from './ratios.ts';
import { createStylizedOcean, type OceanRig } from './oceanShader.ts';
import { createCloudSystem } from './clouds.ts';
import { buildBalloonBannerGate, type BalloonBannerRig } from './startBanner.ts';
import { createVolcanoRig } from './volcano.ts';
import type { CheckpointRoute } from './routes.ts';
import type { VehicleMode } from '../core/storage.ts';
import { sampleSlope, sampleSurfaceRadius, type PlacedProp, type WorldData } from './terrain.ts';

export interface BuiltWorld {
  root: THREE.Group;
  data: WorldData;
  ocean: OceanRig;
  setRoutesVisible(visible: boolean): void;
  setDayLighting(dayFactor: number, sunsetAmt: number, nightAmt: number, sunDir?: Vec3): void;
  setWeatherVisuals(weather: 'clear' | 'breezy' | 'rain' | 'mist'): void;
  setCheckpointCleared(id: number, cleared: boolean): void;
  setRaceStage(stage: number): void;
  placeVehicle(mode: VehicleMode, dir: Vec3, forward: Vec3, altitude: number, bankAngle: number, pitchAngle?: number): void;
  triggerPulse(dir: Vec3, altitude: number, colorHex: string): void;
  spawnBurst(dir: Vec3, altitude: number, colorHex: string): void;
  updateEffects(dt: number, elapsed: number, activeMode?: VehicleMode, activeSpeed?: number, windStrength?: number): void;
  getVortexDirs(): Vec3[];
  windmillBlades: THREE.Object3D[];
  balloons: Array<{ group: THREE.Group; baseDir: THREE.Vector3; baseRadius: number; phase: number; driftDir: THREE.Vector3 }>;
  lighthouseBeam: THREE.Object3D;
  lighthouseBeams: THREE.Object3D[];
  volcanoSparks: Array<{ mesh: THREE.Mesh; phase: number; speed: number; radial: number; angle: number }>;
  propeller: THREE.Object3D | null;
  setRoute(route: CheckpointRoute): void;
  modelsReady: Promise<boolean>;
  isModelsLoaded(): boolean;
  dispose(): void;
}

const UP_Y = new THREE.Vector3(0, 1, 0);

function toV3(v: Vec3): THREE.Vector3 {
  return new THREE.Vector3(v.x, v.y, v.z);
}

/** Orients local +Y along `dir` outward normal with optional yaw (rad). */
function orientOnSphere(obj: THREE.Object3D, dir: Vec3, radius: number, yaw = 0, sink = 0): void {
  const normal = toV3(dir).normalize();
  obj.position.copy(normal).multiplyScalar(radius - sink);
  const q = new THREE.Quaternion().setFromUnitVectors(UP_Y, normal);
  if (yaw !== 0) q.multiply(new THREE.Quaternion().setFromAxisAngle(UP_Y, yaw));
  obj.quaternion.copy(q);
}

/** Orients local +Y along `dir` and local +Z toward tangent `forward`, with optional roll banking & pitch tilt. */
function orientWithForward(obj: THREE.Object3D, dir: Vec3, forward: Vec3, radius: number, bank = 0, pitch = 0): void {
  const up = toV3(dir).normalize();
  const fwd = toV3(forward).clone().addScaledVector(up, -toV3(forward).dot(up)).normalize();
  const right = new THREE.Vector3().crossVectors(up, fwd).normalize();
  const m = new THREE.Matrix4().makeBasis(right, up, fwd);
  obj.quaternion.setFromRotationMatrix(m);
  if (pitch !== 0) {
    obj.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch));
  }
  if (bank !== 0) {
    obj.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), bank));
  }
  obj.position.copy(up).multiplyScalar(radius);
}

/**
 * Bakes soft hill-hugging contact shadows (houses, pines, palms, bushes, rocks, landmarks)
 * and meandering sandy village footpaths (plinth/doors -> plaza -> shoreline dock) into a single
 * seamless equirectangular RGBA DataTexture blended on the terrain material:
 *   R = ambient/contact shadow multiplier (255 = unshadowed, lower = soft cool contact AO)
 *   G = sandy footpath mask (0 = terrain, 255 = packed sand lane)
 *   B = footpath wear/tone variation (0 = darker worn edge, 255 = sunlit sand center)
 * Zero extra meshes, zero z-fighting, zero floating paths, ~6-15ms startup bake.
 */
function bakeTerrainGroundMap(data: WorldData): THREE.DataTexture {
  const W = 1536;
  const H = 768;
  const buf = new Uint8Array(W * H * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = 255;
    buf[i + 1] = 0;
    buf[i + 2] = 128;
    buf[i + 3] = 255;
  }

  const stampShadow = (dir: Vec3, worldR: number, strength: number, minFloor = 82) => {
    const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
    const dx = dir.x / len;
    const dy = Math.max(-1, Math.min(1, dir.y / len));
    const dz = dir.z / len;
    const theta = Math.acos(dy);
    let phi = Math.atan2(dz, -dx);
    if (phi < 0) phi += Math.PI * 2;
    const u = phi / (Math.PI * 2);
    const v = 1 - theta / Math.PI;
    const sinTheta = Math.max(0.16, Math.sqrt(Math.max(0, 1 - dy * dy)));

    const angR = worldR / GLOBE_RADIUS;
    const ry = Math.max(1, Math.ceil((angR / Math.PI) * H));
    const rx = Math.max(1, Math.ceil((angR / (Math.PI * 2 * sinTheta)) * W));
    const cy = Math.floor(v * H);
    const cx = Math.floor(u * W);

    for (let py = cy - ry; py <= cy + ry; py++) {
      if (py < 0 || py >= H) continue;
      const dLat = ((py + 0.5) / H - v) * Math.PI;
      const dLatW = dLat * GLOBE_RADIUS;
      if (Math.abs(dLatW) >= worldR) continue;
      const rowOff = py * W;
      for (let px = cx - rx; px <= cx + rx; px++) {
        const dLon = ((px + 0.5) / W - u) * Math.PI * 2 * sinTheta;
        const distW = Math.hypot(dLatW, dLon * GLOBE_RADIUS);
        if (distW >= worldR) continue;
        const t = distW / worldR;
        const q = 1 - t * t;
        const mult = 1 - strength * q * q;
        const wx = ((px % W) + W) % W;
        const idx = (rowOff + wx) * 4;
        const next = Math.max(minFloor, Math.round(buf[idx] * mult));
        if (next < buf[idx]) buf[idx] = next;
      }
    }
  };

  const stampPathDisc = (dir: Vec3, worldR: number, intensity: number, edgeShade = 0.08) => {
    const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
    const dx = dir.x / len;
    const dy = Math.max(-1, Math.min(1, dir.y / len));
    const dz = dir.z / len;
    const theta = Math.acos(dy);
    let phi = Math.atan2(dz, -dx);
    if (phi < 0) phi += Math.PI * 2;
    const u = phi / (Math.PI * 2);
    const v = 1 - theta / Math.PI;
    const sinTheta = Math.max(0.16, Math.sqrt(Math.max(0, 1 - dy * dy)));

    const angR = worldR / GLOBE_RADIUS;
    const ry = Math.max(1, Math.ceil((angR / Math.PI) * H));
    const rx = Math.max(1, Math.ceil((angR / (Math.PI * 2 * sinTheta)) * W));
    const cy = Math.floor(v * H);
    const cx = Math.floor(u * W);

    for (let py = cy - ry; py <= cy + ry; py++) {
      if (py < 0 || py >= H) continue;
      const dLat = ((py + 0.5) / H - v) * Math.PI;
      const dLatW = dLat * GLOBE_RADIUS;
      if (Math.abs(dLatW) >= worldR) continue;
      const rowOff = py * W;
      for (let px = cx - rx; px <= cx + rx; px++) {
        const dLon = ((px + 0.5) / W - u) * Math.PI * 2 * sinTheta;
        const distW = Math.hypot(dLatW, dLon * GLOBE_RADIUS);
        if (distW >= worldR) continue;
        const t = distW / worldR;
        const core = 1 - t * t;
        // Soft sandy coverage with gentle grass feathering on outer rim
        const sand = Math.min(1, intensity * (core * core + 0.25 * core));
        const sandByte = Math.round(sand * 255);
        const wx = ((px % W) + W) % W;
        const idx = (rowOff + wx) * 4;
        if (sandByte > buf[idx + 1]) {
          buf[idx + 1] = sandByte;
          // Brighter sunlit sand near path center, warmer packed-earth tone at outer edges
          const tone = 0.28 + 0.68 * (1 - t);
          buf[idx + 2] = Math.round(Math.max(0, Math.min(1, tone)) * 255);
        }
        // Subtle trodden rim AO hugging the path shoulder
        if (edgeShade > 0 && t > 0.55) {
          const rim = (1 - (t - 0.55) / 0.45) * edgeShade;
          const nextAo = Math.max(150, Math.round(buf[idx] * (1 - rim)));
          if (nextAo < buf[idx]) buf[idx] = nextAo;
        }
      }
    }
  };

  const stampMeanderPath = (
    from: Vec3,
    to: Vec3,
    halfWidth: number,
    meanderAmp: number,
    seed: number,
    pullBackTo = 0,
    pullBackFrom = 0,
  ) => {
    const a = toV3(from).normalize();
    const b = toV3(to).normalize();
    const chord = a.distanceTo(b);
    if (chord < 0.004) return;
    const totalW = chord * GLOBE_RADIUS;
    const tangent = b.clone().sub(a).addScaledVector(a, -a.dot(b.clone().sub(a))).normalize();
    const side = new THREE.Vector3().crossVectors(a, tangent).normalize();
    const steps = Math.max(10, Math.ceil(totalW / 0.16));
    const pt = new THREE.Vector3();
    const freq1 = 1.6 + (seed % 3) * 0.45;
    const freq2 = 3.1 + ((seed * 7) % 5) * 0.25;

    for (let s = 0; s <= steps; s++) {
      const f = s / steps;
      const distFromStart = f * totalW;
      const distFromEnd = (1 - f) * totalW;
      if (distFromStart < pullBackFrom || distFromEnd < pullBackTo) continue;

      pt.copy(a).lerp(b, f).normalize();
      // Taper meander smoothly to zero at both endpoints so connections stay exact
      const env = Math.sin(f * Math.PI);
      const sway = (Math.sin(f * Math.PI * freq1 + seed * 1.9) * 0.72 + Math.sin(f * Math.PI * freq2 - seed * 2.7) * 0.28)
        * (meanderAmp / GLOBE_RADIUS) * env;
      pt.addScaledVector(side, sway).normalize();

      const h = sampleSurfaceRadius({ x: pt.x, y: pt.y, z: pt.z }, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir) - GLOBE_RADIUS;
      if (h <= 0.03) continue;
      // Blend smoothly out into natural beach sand right as the lane meets water
      const landFade = Math.min(1, (h - 0.03) / 0.24);
      const widthWobble = 0.9 + 0.18 * Math.sin(f * 13.0 + seed * 4.1);
      stampPathDisc({ x: pt.x, y: pt.y, z: pt.z }, halfWidth * widthWobble, 0.92 * landFade, 0.06);
    }
  };

  // 1. Village sandy plazas, meandering footpaths (house -> center -> dock), and soft plinth shadows
  data.villages.forEach((v, vi) => {
    const center = toV3(v.center).normalize();
    // Soft sandy village clearing at plaza center
    stampPathDisc(v.center, 1.85, 0.76, 0.05);
    stampPathDisc(v.center, 2.55, 0.34, 0);

    // Main meandering village lane leading down toward the dock's shore end
    const dockShore = toV3(v.dockDir).normalize().addScaledVector(toV3(v.dockForward).normalize(), -1.15 / GLOBE_RADIUS).normalize();
    stampMeanderPath(v.center, { x: dockShore.x, y: dockShore.y, z: dockShore.z }, 0.62, 1.15, vi * 11 + 3, 0.0, 0.55);

    v.houses.forEach((h, hi) => {
      const s = h.scale;
      // Narrow sandy footpath from plinth/door rim curving into the village center
      stampMeanderPath(h.dir, v.center, 0.42 + (hi % 2) * 0.05, 0.52 + (hi % 3) * 0.18, vi * 23 + hi * 5 + 1, 0.4, 0.72 * s);
      // Soft sandy dirt apron hugging the stone house plinth (grounds hard stone rims into grass!)
      stampPathDisc(h.dir, 1.28 * s, 0.52, 0);
      // Soft contact AO shadow directly underneath & ringing each house plinth
      stampShadow(h.dir, 1.65 * s, 0.58, 80);
      stampShadow(h.dir, 1.12 * s, 0.36, 72);
    });
    // Slight shadow grounding the shore end of the dock
    void center;
    stampShadow({ x: dockShore.x, y: dockShore.y, z: dockShore.z }, 1.1, 0.30, 120);
  });

  // 2. Soft hill-hugging contact shadows for pines, palms, bushes, rocks & major landmarks
  for (let i = 0; i < data.pines.length; i++) {
    const p = data.pines[i];
    stampShadow(p.dir, 0.88 * p.scale, 0.46, 98);
  }
  for (let i = 0; i < data.palms.length; i++) {
    const p = data.palms[i];
    stampShadow(p.dir, 1.08 * p.scale, 0.42, 110);
  }
  for (let i = 0; i < data.bushes.length; i++) {
    const b = data.bushes[i];
    stampShadow(b.dir, 0.44 * b.scale, 0.32, 130);
  }
  for (let i = 0; i < data.rocks.length; i++) {
    const r = data.rocks[i];
    stampShadow(r.dir, 0.74 * r.scale, 0.44, 102);
  }
  for (const wm of data.windmills) {
    stampShadow(wm.dir, 2.25 * wm.scale, 0.52, 86);
    stampPathDisc(wm.dir, 1.75 * wm.scale, 0.38, 0);
  }
  stampShadow(data.lighthouseDir, 2.15, 0.52, 88);
  for (const extraLh of data.extraLighthouses) {
    stampShadow(extraLh, 2.0, 0.48, 92);
  }
  stampShadow(data.observatoryDir, 2.1, 0.50, 88);
  stampShadow(data.pyramidDir, 4.1, 0.50, 90);
  stampShadow(data.courtyardDir, 3.6, 0.44, 96);

  const tex = new THREE.DataTexture(buf, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false; // Zero mip-seam line across the -X atan2 wrap boundary
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildTerrainMesh(data: WorldData): THREE.Mesh {
  // High-res SphereGeometry with micro-faceted shading + crisp rocky strata -> sculpted stylized look!
  const geo = new THREE.SphereGeometry(GLOBE_RADIUS, 224, 160);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const cSeaFloor = new THREE.Color('#0f6068');
  const cShelf = new THREE.Color('#8fd3c9');
  const cWetSand = new THREE.Color('#c9a76b');
  const cSand = new THREE.Color('#f2e0b0');
  const cCliff = new THREE.Color('#b09a7c');
  const cCliffDark = new THREE.Color('#8a7761');
  const cMoss = new THREE.Color('#2f7d45');
  const cGrassLow = new THREE.Color('#4da346');
  const cGrassHigh = new THREE.Color('#77bd47');
  const cOlive = new THREE.Color('#9cc04a');
  const cMeadowGold = new THREE.Color('#b4c95a');
  const cMeadowDeep = new THREE.Color('#2f8f5a');
  const cRock = new THREE.Color('#857867');
  const cVolcano = new THREE.Color('#6e5547');
  const cCrater = new THREE.Color('#3c2f29');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const dir = { x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) };
    const r = sampleSurfaceRadius(dir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
    const slope = sampleSlope(dir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
    const n = toV3(dir).normalize();
    pos.setXYZ(i, n.x * r, n.y * r, n.z * r);

    const h = r - GLOBE_RADIUS;
    const vAng = angularDistance(dir, data.volcanoDir);
    const grain = (Math.sin(n.x * 41.0 + n.y * 37.0) * Math.cos(n.z * 43.0 - n.x * 29.0)) * 0.04;

    if (h < 0) {
      // Pale aqua sandy shelf near shore deepening into teal seafloor
      const depthT = Math.max(0, Math.min(1, (-h - 0.25) / 1.6));
      tmp.copy(cShelf).lerp(cSeaFloor, depthT * depthT * (3 - 2 * depthT));
    } else if (vAng < RATIOS.volcanoCraterAngle * 1.15) {
      tmp.copy(cCrater);
    } else if (vAng < RATIOS.volcanoRadiusAngle * 0.72 && h > SIZES.hillMaxHeight * 0.6) {
      tmp.copy(cVolcano).lerp(cRock, Math.min(1, (vAng - RATIOS.volcanoCraterAngle) / 0.14));
    } else if (h < 0.48) {
      // Wet darker golden-tan sand lip rising crisply out of the surf
      tmp.copy(cWetSand).lerp(cSand, Math.max(0, h / 0.48));
    } else if (h < SIZES.beachBandHeight * 1.85) {
      const t = (h - 0.48) / Math.max(0.05, SIZES.beachBandHeight * 1.85 - 0.48);
      tmp.copy(cSand).lerp(cGrassLow, Math.max(0, Math.min(1, t)));
    } else if (h < SIZES.hillMaxHeight * 0.48) {
      tmp.copy(cGrassLow).lerp(cGrassHigh, (h - SIZES.beachBandHeight * 1.85) / (SIZES.hillMaxHeight * 0.48));
    } else if (h < SIZES.hillMaxHeight * 0.92) {
      tmp.copy(cGrassHigh).lerp(cOlive, (h - SIZES.hillMaxHeight * 0.48) / (SIZES.hillMaxHeight * 0.44));
    } else {
      tmp.copy(cOlive).lerp(cRock, Math.min(1, (h - SIZES.hillMaxHeight * 0.92) / 2.2));
    }

    // Crisp warm rocky cliffs & strata ledges on steeper coastal slopes (even right down to the beach!)
    if (h > SIZES.beachBandHeight * 1.15 && vAng > RATIOS.volcanoRadiusAngle * 0.65) {
      const inlandFade = Math.min(1, (h - SIZES.beachBandHeight * 1.15) / 0.7);
      const cliffBlend = Math.max(0, Math.min(0.55, (slope - 0.34) * 2.0)) * inlandFade;
      if (cliffBlend > 0) {
        const rockMix = Math.min(1, (slope - 0.52) * 1.8);
        tmp.lerp(cCliff, cliffBlend);
        if (rockMix > 0) tmp.lerp(cCliffDark, rockMix * 0.4);
      }
      // Layered meadow variation: moss pockets, sunlit gold sweeps and deep clover hollows
      const patch = Math.sin(n.x * 15.0 + n.z * 11.0) * Math.cos(n.y * 13.0 - n.x * 9.0);
      if (patch > 0.12) {
        tmp.lerp(cMoss, Math.min(0.42, (patch - 0.12) * 0.5));
      }
      if (h < SIZES.hillMaxHeight * 0.92) {
        const meadow = Math.sin(n.x * 7.3 + n.z * 5.1 + 1.4) * Math.cos(n.y * 6.7 - n.z * 4.3);
        if (meadow > 0.05) {
          tmp.lerp(cMeadowGold, Math.min(0.42, (meadow - 0.05) * 0.5));
        } else {
          tmp.lerp(cMeadowDeep, Math.min(0.36, (-meadow - 0.05) * 0.45));
        }
      }
    }

    // Subtle organic surface tonal grain (kills plastic clay flatness!)
    tmp.offsetHSL(0, 0, grain);

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const groundMap = bakeTerrainGroundMap(data);
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0,
    flatShading: true,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGroundMap = { value: groundMap };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundDir;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGroundDir = normalize(position);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uGroundMap;\nvarying vec3 vGroundDir;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 gDir = normalize(vGroundDir);
        float gTheta = acos(clamp(gDir.y, -1.0, 1.0));
        float gPhi = atan(gDir.z, -gDir.x);
        if (gPhi < 0.0) gPhi += 6.28318530718;
        vec4 gSample = texture2D(uGroundMap, vec2(gPhi * 0.15915494309, 1.0 - gTheta * 0.31830988618));
        // Blend meandering warm sandy footpaths smoothly (linear RGB matching cWetSand/cSand)
        float pathMask = smoothstep(0.06, 0.86, gSample.g);
        float pathGrain = fract(sin(dot(gDir * 310.0, vec3(12.9898, 78.233, 37.719))) * 43758.5453) * 0.08 - 0.04;
        vec3 pathSand = mix(vec3(0.55, 0.39, 0.17), vec3(0.81, 0.66, 0.37), clamp(gSample.b + pathGrain, 0.0, 1.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, pathSand, pathMask * 0.90);
        // Multiply cool-tinted soft hill-hugging contact AO (grounds buildings, trees & palms with zero z-fighting)
        float ao = mix(0.42, 1.0, gSample.r);
        diffuseColor.rgb *= mix(vec3(ao * 0.90, ao * 0.95, ao * 1.03), vec3(1.0), gSample.r);`,
      );
  };
  mat.customProgramCacheKey = () => 'terrain-ground-map-v1';

  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.groundMap = groundMap;
  return mesh;
}

/** Shared elapsed clock driving instanced foliage wind (updated from updateEffects). */
const foliageClock = { value: 0 };

/** Vertex-animated standard material: gusts drift across the island and bend foliage anchored at local y = 0. */
function createGustMaterial(sway: number, roughness: number, trunk = false, flatShading = true): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness, flatShading, vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGustTime = foliageClock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uGustTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 gustAnchor = instanceMatrix[3].xyz;
          float gustPhase = dot(gustAnchor, vec3(0.37, 0.23, 0.41)) + gustAnchor.y * 0.11;
          float gustH = clamp(position.y, 0.0, 2.4);
          float gustFlex = pow(gustH, ${trunk ? '2.0' : '1.55'});
          float gustWave = 0.62 * sin(uGustTime * 1.05 + gustPhase)
            + 0.24 * sin(uGustTime * 2.15 + gustPhase * 1.63 + position.y * 2.4)
            + 0.34 * sin(uGustTime * 0.41 + gustPhase * 0.57);
          float gustFlutter = 0.5 + 0.5 * sin(uGustTime * 3.4 + gustPhase * 2.7 + position.y * 5.2 + position.x * 3.1);
          transformed.x += (gustWave * ${sway.toFixed(3)} + gustFlutter * ${(sway * 0.18).toFixed(3)} * gustH) * gustFlex;
          transformed.z += (0.55 * cos(uGustTime * 0.9 + gustPhase * 1.21) + 0.2 * sin(uGustTime * 1.9 + gustPhase)) * ${(sway * 0.72).toFixed(3)} * gustFlex;
          transformed.y += gustFlutter * ${(sway * 0.07).toFixed(3)} * gustFlex;
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => `gust-${sway}-${trunk ? 1 : 0}-${flatShading ? 1 : 0}`;
  return mat;
}

/** Merges simple BufferGeometries into one lean vertex-colored geometry for instancing. */
function mergeSimpleGeos(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  for (const raw of parts) {
    const g = raw.index ? raw.toNonIndexed() : raw;
    g.computeVertexNormals();
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const c = g.getAttribute('color');
    for (let i = 0; i < p.count; i++) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
      normals.push(n.getX(i), n.getY(i), n.getZ(i));
      if (c) colors.push(c.getX(i), c.getY(i), c.getZ(i));
      else colors.push(1, 1, 1);
    }
    if (g !== raw) g.dispose();
    raw.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return merged;
}

/** Bakes a base foliage/bark tone with subtle per-vertex tonal jitter into vertex colors. */
function paintGeo(geo: THREE.BufferGeometry, hex: string, jitter = 0.08): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const count = geo.getAttribute('position').count;
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const k = 1 + Math.sin(i * 12.9898 + count * 0.731) * jitter;
    arr[i * 3] = Math.min(1, c.r * k);
    arr[i * 3 + 1] = Math.min(1, c.g * k);
    arr[i * 3 + 2] = Math.min(1, c.b * k);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** Low-poly foliage clump: lumpy, squashed icosahedron with an angular sunlit shoulder. */
function clumpGeo(radius: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, rot: number, hex: string, seed: number, detail = 0): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
    const wob = 0.84 + 0.28 * Math.abs(Math.sin(vx * 9.1 + seed * 3.7 + vy * 6.3) * Math.cos(vz * 8.7 - seed * 1.9));
    const crown = 0.9 + 0.22 * Math.cos(seed * 1.3 + vy * 3.1);
    p.setXYZ(i, vx * sx * wob, vy * sy * crown, vz * sz * wob);
  }
  g.rotateZ(0.1 * Math.sin(seed * 2.1));
  g.rotateY(rot);
  g.translate(x, y, z);
  return paintGeo(g, hex, 0.1);
}

/** Skirted, lopsided conifer bough tier with scalloped rim and slight droop. */
function tierGeo(radius: number, height: number, x: number, y: number, z: number, rot: number, hex: string, seed: number, segments = 7): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(radius, height, segments, 1);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
    const ang = Math.atan2(vz, vx);
    const lip = vy < 0 ? (0.6 + 0.4 * Math.sin(ang * 2 + seed * 1.7)) * 0.16 * radius : 0;
    const spread = 1 + 0.2 * Math.sin(ang * 3 + seed * 2.3) + 0.12 * Math.cos(ang * 2 - seed);
    const skew = 1 + 0.15 * Math.cos(ang * 2 + seed * 1.7);
    p.setXYZ(i, vx * spread, vy - lip, vz * skew);
  }
  g.rotateZ(0.08 * Math.sin(seed * 4.1));
  g.rotateX(0.07 * Math.cos(seed * 3.3));
  g.rotateY(rot);
  g.translate(x, y, z);
  return paintGeo(g, hex, 0.1);
}

/** Tapered twig/root/stem segment between two local points. */
function twigGeo(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number, hex: string, seed: number): THREE.BufferGeometry {
  const d = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0);
  const len = d.length();
  const g = new THREE.ConeGeometry(r, len, 5, 1);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate(x0, y0, z0);
  return paintGeo(g, hex, 0.06 + seed * 0.008);
}

/** Plush rounded foliage puff (subdivided smooth icosphere) with gentle organic undulation. */
function puffGeo(radius: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, hex: string, seed: number, detail = 1): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(radius, detail === 1 ? 10 : 8, detail === 1 ? 8 : 6);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
    const wob = 0.94 + 0.09 * Math.sin(vx * 7.2 + seed * 2.7) * Math.cos(vz * 6.5 - seed * 1.9);
    // Softly flatten underside slightly so canopies feel grounded and pillowy
    const bot = vy < 0 ? 0.84 : 1.0;
    p.setXYZ(i, vx * sx * wob, vy * sy * bot * wob, vz * sz * wob);
  }
  g.translate(x, y, z);
  return paintGeo(g, hex, 0.06);
}

/** 1. Layered alpine spruce — deeply overlapping scalloped skirts tapering to one solid spire tip (zero detached bobbles!). */
function createSpruceCrownGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tierGeo(0.46, 0.50, 0.0, 0.42, 0.0, 0.2, '#1f5a38', 1, 8),
    tierGeo(0.38, 0.46, 0.02, 0.68, -0.015, 1.05, '#2b6f3e', 2, 8),
    tierGeo(0.29, 0.44, -0.015, 0.94, 0.015, 2.0, '#3d8643', 3, 7),
    tierGeo(0.20, 0.42, 0.01, 1.18, -0.01, 2.85, '#559c48', 4, 7),
    tierGeo(0.125, 0.40, 0.0, 1.38, 0.0, 0.6, '#71b04e', 5, 7),
  ];
  return mergeSimpleGeos(parts);
}

/** 2. Slender Mediterranean cypress — single continuous sculpted spindle with organic ribs (100% solid, zero floating beads!). */
function createCypressCrownGeo(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.16),
    new THREE.Vector2(0.13, 0.20),
    new THREE.Vector2(0.24, 0.34),
    new THREE.Vector2(0.255, 0.54),
    new THREE.Vector2(0.23, 0.78),
    new THREE.Vector2(0.19, 1.04),
    new THREE.Vector2(0.14, 1.28),
    new THREE.Vector2(0.085, 1.48),
    new THREE.Vector2(0.032, 1.64),
    new THREE.Vector2(0.0, 1.72),
  ];
  const g = new THREE.LatheGeometry(pts, 10);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const cols = new Float32Array(p.count * 3);
  const cBot = new THREE.Color('#1d5235');
  const cMid = new THREE.Color('#357f41');
  const cTop = new THREE.Color('#6fb04f');
  const tmp = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
    const ang = Math.atan2(vz, vx);
    const hT = Math.min(1, Math.max(0, (vy - 0.16) / 1.56));
    const rib = 1 + 0.11 * Math.sin(ang * 4 + vy * 5.2) + 0.06 * Math.cos(ang * 3 - vy * 3.1);
    const swayX = Math.sin(hT * 2.8) * 0.035;
    p.setXYZ(i, vx * rib + swayX, vy, vz * rib);
    if (hT < 0.5) tmp.copy(cBot).lerp(cMid, hT * 2);
    else tmp.copy(cMid).lerp(cTop, (hT - 0.5) * 2);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.computeVertexNormals();
  return g;
}

/** 3. Lush rounded broadleaf oak/maple crown — deeply overlapping pillowy puffs cradling the trunk top. */
function createBroadleafCrownGeo(paletteHex: [string, string, string, string], seed = 10): THREE.BufferGeometry {
  return mergeSimpleGeos([
    puffGeo(0.36, 1.15, 0.88, 1.08, 0.0, 0.66, 0.0, paletteHex[1], seed + 1, 1),
    puffGeo(0.28, 1.1, 0.86, 1.05, -0.25, 0.56, 0.11, paletteHex[0], seed + 2, 1),
    puffGeo(0.27, 1.08, 0.84, 1.04, 0.24, 0.58, -0.09, paletteHex[2], seed + 3, 1),
    puffGeo(0.24, 1.06, 0.88, 1.06, 0.08, 0.55, 0.22, paletteHex[1], seed + 4, 0),
    puffGeo(0.23, 1.06, 0.85, 1.04, -0.09, 0.60, -0.22, paletteHex[0], seed + 5, 0),
    puffGeo(0.27, 1.14, 0.84, 1.08, 0.03, 0.86, 0.02, paletteHex[3], seed + 6, 1),
  ]);
}

/** 4. Mediterranean umbrella stone pine — broad flat-bottomed pillow canopy atop a tall slender trunk. */
function createUmbrellaPineCrownGeo(): THREE.BufferGeometry {
  return mergeSimpleGeos([
    puffGeo(0.42, 1.32, 0.48, 1.24, 0.0, 1.02, 0.0, '#2a6b3b', 41, 1),
    puffGeo(0.30, 1.22, 0.48, 1.16, -0.34, 0.96, 0.12, '#225934', 42, 0),
    puffGeo(0.29, 1.20, 0.46, 1.12, 0.33, 0.97, -0.10, '#3a8040', 43, 0),
    puffGeo(0.26, 1.18, 0.48, 1.10, 0.04, 0.98, 0.30, '#33763d', 44, 0),
    puffGeo(0.25, 1.18, 0.46, 1.10, -0.08, 0.99, -0.28, '#4f9446', 45, 0),
    puffGeo(0.28, 1.28, 0.42, 1.18, 0.0, 1.14, 0.0, '#69a84a', 46, 1),
  ]);
}

function createTwigTrunkGeo(): THREE.BufferGeometry {
  // Sturdy gently curved trunk with flared roots rising cleanly INSIDE every crown (y = 0 -> 0.62).
  const stem = new THREE.CylinderGeometry(0.055, 0.115, 0.64, 7, 3);
  stem.translate(0, 0.32, 0);
  const sp = stem.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) {
    const y = sp.getY(i);
    const flare = 1 + Math.max(0, 0.12 - y) * 2.1;
    sp.setX(i, sp.getX(i) * flare + Math.sin(y * 5.0) * 0.02 + y * 0.06);
    sp.setZ(i, sp.getZ(i) * flare + Math.cos(y * 4.0) * 0.014);
  }
  return mergeSimpleGeos([
    paintGeo(stem, '#63442e', 0.08),
    twigGeo(0.03, 0.38, 0.0, 0.16, 0.62, 0.07, 0.032, '#5a3d29', 1),
    twigGeo(0.02, 0.40, 0.0, -0.14, 0.60, -0.08, 0.030, '#553825', 2),
  ]);
}

function createTallTrunkGeo(): THREE.BufferGeometry {
  // Slender sweeping trunk for Mediterranean umbrella pines rising firmly into the high canopy (y = 0 -> 1.02).
  const stem = new THREE.CylinderGeometry(0.048, 0.105, 1.02, 7, 4);
  stem.translate(0, 0.51, 0);
  const sp = stem.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) {
    const y = sp.getY(i);
    const flare = 1 + Math.max(0, 0.14 - y) * 1.9;
    sp.setX(i, sp.getX(i) * flare + Math.sin(y * 2.8) * 0.045);
    sp.setZ(i, sp.getZ(i) * flare + Math.cos(y * 2.2) * 0.025);
  }
  return mergeSimpleGeos([
    paintGeo(stem, '#6f4c33', 0.08),
    twigGeo(0.03, 0.72, 0.0, 0.24, 1.0, 0.09, 0.034, '#62422b', 1),
    twigGeo(0.02, 0.74, 0.0, -0.22, 0.99, -0.09, 0.032, '#5c3d28', 2),
    twigGeo(0.01, 0.76, 0.02, 0.04, 1.01, 0.20, 0.028, '#66462e', 3),
  ]);
}

function buildPines(data: WorldData): THREE.Group {
  const group = new THREE.Group();
  const count = data.pines.length;
  if (count === 0) return group;

  type Species = 'spruce' | 'cypress' | 'oak' | 'umbrella' | 'autumn' | 'blossom';
  const buckets: Record<Species, PlacedProp[]> = {
    spruce: [],
    cypress: [],
    oak: [],
    umbrella: [],
    autumn: [],
    blossom: [],
  };

  for (let i = 0; i < count; i++) {
    const p = data.pines[i];
    // Cohesive organic mix based on spatial hash so groves feel natural, never striped
    const h = Math.abs(Math.sin(p.dir.x * 19.7 + p.dir.y * 31.3 + p.dir.z * 11.9 + i * 0.13) * 43758.5453) % 1;
    if (h < 0.26) buckets.spruce.push(p);
    else if (h < 0.43) buckets.cypress.push(p);
    else if (h < 0.67) buckets.oak.push(p);
    else if (h < 0.80) buckets.umbrella.push(p);
    else if (h < 0.91) buckets.autumn.push(p);
    else buckets.blossom.push(p);
  }

  const dummy = new THREE.Object3D();
  const tiltQ = new THREE.Quaternion();
  const tiltAxis = new THREE.Vector3();

  const placeSpecies = (
    list: PlacedProp[],
    crownGeo: THREE.BufferGeometry,
    trunkGeo: THREE.BufferGeometry,
    tintPalette: string[],
    widthMult: number,
    heightMult: number,
    sway: number,
    flatCrown: boolean,
  ): void => {
    if (list.length === 0) return;
    const crownMesh = new THREE.InstancedMesh(crownGeo, createGustMaterial(sway, 0.86, false, flatCrown), list.length);
    const trunkMesh = new THREE.InstancedMesh(trunkGeo, createGustMaterial(0.018, 0.94, true, false), list.length);
    const tints = tintPalette.map((hex) => new THREE.Color(hex));

    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      orientOnSphere(dummy, p.dir, p.radius, p.yaw, 0.22);
      const lean = (((p.yaw * 7.3) % 1) - 0.5) * 0.09;
      tiltAxis.set(Math.cos(p.yaw), 0, Math.sin(p.yaw));
      tiltQ.setFromAxisAngle(tiltAxis, lean);
      dummy.quaternion.multiply(tiltQ);

      const s = p.scale;
      const wv = widthMult * (0.86 + ((i * 37) % 10) * 0.032);
      const hv = heightMult * (0.88 + ((i * 53) % 10) * 0.036);

      dummy.scale.set(s * wv, s * hv, s * wv);
      dummy.updateMatrix();
      trunkMesh.setMatrixAt(i, dummy.matrix);
      crownMesh.setMatrixAt(i, dummy.matrix);
      crownMesh.setColorAt(i, tints[(p.variant + i) % tints.length]);
    }
    trunkMesh.instanceMatrix.needsUpdate = true;
    crownMesh.instanceMatrix.needsUpdate = true;
    if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true;
    group.add(trunkMesh, crownMesh);
  };

  const stdTrunk = createTwigTrunkGeo();
  const tallTrunk = createTallTrunkGeo();

  placeSpecies(buckets.spruce, createSpruceCrownGeo(), stdTrunk, ['#d2e8c9', '#eaf4cf', '#ffffff', '#cbe5dc'], 0.95, 1.0, 0.065, true);
  placeSpecies(buckets.cypress, createCypressCrownGeo(), stdTrunk, ['#cee4c4', '#e3f0cb', '#ffffff', '#c5e2d2'], 0.88, 1.08, 0.060, false);
  placeSpecies(
    buckets.oak,
    createBroadleafCrownGeo(['#286c36', '#3d873e', '#589e44', '#79b84e'], 20),
    stdTrunk,
    ['#d7ecc8', '#eef6d0', '#ffffff', '#cee8d4'],
    1.04,
    0.96,
    0.055,
    false,
  );
  placeSpecies(buckets.umbrella, createUmbrellaPineCrownGeo(), tallTrunk, ['#d6ecc7', '#ebf3ce', '#ffffff', '#d0e6d5'], 1.06, 0.98, 0.050, false);
  placeSpecies(
    buckets.autumn,
    createBroadleafCrownGeo(['#a85c24', '#cc7a2b', '#e3a23a', '#f2c456'], 60),
    stdTrunk,
    ['#fff3d8', '#ffe4c4', '#ffffff', '#f7dfb2'],
    1.0,
    0.95,
    0.055,
    false,
  );
  placeSpecies(
    buckets.blossom,
    createBroadleafCrownGeo(['#d69ba6', '#ebb8c1', '#f7d5dc', '#fff1f0'], 90),
    stdTrunk,
    ['#ffffff', '#ffefe8', '#f8ecec'],
    0.96,
    0.92,
    0.055,
    false,
  );

  return group;
}

function createBushGeo(): THREE.BufferGeometry {
  // Asymmetric mound of lumpy leaf clumps with sunlit crests and woody stems at the base.
  return mergeSimpleGeos([
    clumpGeo(0.26, 1.3, 0.8, 1.05, -0.15, 0.2, 0.02, 0.4, '#286a36', 41, 1),
    clumpGeo(0.23, 1.2, 0.92, 1.0, 0.18, 0.24, -0.07, 1.6, '#38803b', 42, 1),
    clumpGeo(0.2, 1.15, 0.86, 1.0, 0.03, 0.36, 0.13, 2.4, '#4e943d', 43, 1),
    clumpGeo(0.16, 1.1, 0.82, 1.0, -0.11, 0.4, -0.14, 0.9, '#69a743', 44, 1),
    clumpGeo(0.13, 1.15, 0.78, 1.0, -0.32, 0.1, 0.1, 3.0, '#337a3a', 45, 0),
    clumpGeo(0.12, 1.15, 0.8, 1.0, 0.29, 0.11, 0.14, 0.7, '#5b9f40', 46, 0),
    clumpGeo(0.085, 1.1, 0.85, 1.0, 0.16, 0.5, -0.03, 1.9, '#84b94c', 47, 0),
    clumpGeo(0.07, 1.1, 0.8, 1.0, -0.2, 0.46, 0.12, 2.8, '#78b248', 48, 0),
    clumpGeo(0.06, 1.1, 0.85, 1.0, 0.36, 0.24, -0.16, 0.2, '#468a3d', 49, 0),
    twigGeo(0.02, 0.0, 0.0, -0.08, 0.24, 0.03, 0.03, '#5a3d29', 9),
    twigGeo(-0.02, 0.0, 0.01, 0.1, 0.26, -0.04, 0.028, '#4f3524', 10),
    twigGeo(0.0, 0.0, -0.02, 0.02, 0.3, 0.09, 0.024, '#63442e', 11),
  ]);
}

function buildBushes(data: WorldData): THREE.InstancedMesh {
  const inst = new THREE.InstancedMesh(
    createBushGeo(),
    createGustMaterial(0.05, 0.93),
    data.bushes.length,
  );
  const palette = [new THREE.Color('#cfe6c3'), new THREE.Color('#e6f1c5'), new THREE.Color('#ffffff')];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < data.bushes.length; i++) {
    const b = data.bushes[i];
    orientOnSphere(dummy, b.dir, b.radius, b.yaw, b.scale * 0.25);
    dummy.scale.set(b.scale * 1.35, b.scale * 0.72, b.scale * 1.15);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
    inst.setColorAt(i, palette[b.variant % palette.length]);
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  return inst;
}

type PaintedParts = THREE.BufferGeometry[];
type Triplet = [number, number, number];

/** Bakes a flat vertex color onto a geometry copy so many props share one vertex-colored draw call. */
function paintHarborGeo(raw: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw;
  if (g !== raw) raw.dispose();
  const c = new THREE.Color(color);
  const count = g.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Adds a colored, transformed primitive to a merge list. */
function paintPart(
  list: PaintedParts,
  raw: THREE.BufferGeometry,
  color: THREE.ColorRepresentation,
  pos: Triplet = [0, 0, 0],
  rot: Triplet = [0, 0, 0],
  scale: Triplet = [1, 1, 1],
): void {
  const g = paintHarborGeo(raw, color);
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(pos[0], pos[1], pos[2]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
    new THREE.Vector3(scale[0], scale[1], scale[2]),
  );
  g.applyMatrix4(m);
  list.push(g);
}

/** Merges painted non-indexed parts into one geometry (position + normal + color), disposing the inputs. */
function mergePaintedGeos(parts: PaintedParts): THREE.BufferGeometry {
  let total = 0;
  for (const p of parts) total += p.getAttribute('position').count;
  const positions = new Float32Array(total * 3);
  const normals = new Float32Array(total * 3);
  const colors = new Float32Array(total * 3);
  let o = 0;
  for (const g of parts) {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const c = g.getAttribute('color');
    for (let i = 0; i < p.count; i++) {
      positions[o] = p.getX(i);
      positions[o + 1] = p.getY(i);
      positions[o + 2] = p.getZ(i);
      normals[o] = n.getX(i);
      normals[o + 1] = n.getY(i);
      normals[o + 2] = n.getZ(i);
      colors[o] = c.getX(i);
      colors[o + 1] = c.getY(i);
      colors[o + 2] = c.getZ(i);
      o += 3;
    }
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeBoundingSphere();
  return merged;
}

function buildRocks(data: WorldData): THREE.InstancedMesh {
  // Sculpted craggy boulder: deterministic per-vertex displacement keeps shared corners welded.
  const geo = new THREE.DodecahedronGeometry(1, 1);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
    const k = h - Math.floor(h);
    const s = (0.82 + k * 0.34) * (1 + Math.sin(x * 3.1 + z * 2.3) * 0.1);
    pos.setXYZ(i, x * s, (y * 0.78 - Math.abs(y) * 0.08) * s, z * s);
  }
  geo.computeVertexNormals();
  const inst = new THREE.InstancedMesh(
    geo,
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, flatShading: true }),
    data.rocks.length,
  );
  const palette = ['#9a9086', '#b29c80', '#75828a', '#8c8176', '#a88d6b', '#67736c', '#c0ab8c'].map((c) => new THREE.Color(c));
  const dummy = new THREE.Object3D();
  const tiltQ = new THREE.Quaternion();
  const tiltAxis = new THREE.Vector3();
  for (let i = 0; i < data.rocks.length; i++) {
    const r = data.rocks[i];
    orientOnSphere(dummy, r.dir, r.radius, r.yaw, r.scale * 0.5);
    tiltAxis.set(Math.cos(r.yaw * 1.7 + i * 0.9), 0, Math.sin(r.yaw * 1.7 + i * 0.9));
    tiltQ.setFromAxisAngle(tiltAxis, (((i * 17) % 9) - 4) * 0.055);
    dummy.quaternion.multiply(tiltQ);
    dummy.scale.set(
      r.scale * (0.92 + ((i * 7) % 5) * 0.09),
      r.scale * (0.5 + ((i * 11) % 5) * 0.075),
      r.scale * (0.78 + ((i * 13) % 5) * 0.085),
    );
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
    const col = palette[(i * 5 + Math.abs(Math.floor(r.yaw * 9.7 + i))) % palette.length].clone();
    col.offsetHSL(0, (((i * 3) % 5) - 2) * 0.015, (((i * 7) % 5) - 2) * 0.022);
    inst.setColorAt(i, col);
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  return inst;
}

function buildCourtyard(data: WorldData): THREE.Group {
  const g = new THREE.Group();
  const s = SIZES.courtyardSize;
  const padD = s * 0.8;
  const solid: PaintedParts = [];
  const stoneMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
  const poolMat = new THREE.MeshStandardMaterial({ color: '#45b7d1', roughness: 0.25 });

  // Foundation slab + recessed mortar bed between the flagstones.
  paintPart(solid, new THREE.BoxGeometry(s, 0.9, padD), '#8f8574', [0, 0.05, 0]);
  paintPart(solid, new THREE.BoxGeometry(s * 0.992, 0.05, padD * 0.99), '#6f6557', [0, 0.5, 0]);

  // Individually colored and subtly jittered paving stones surrounding the pool.
  const nx = 9;
  const nz = 7;
  const tw = s / nx;
  const td = padD / nz;
  const gap = tw * 0.055;
  const px = s * 0.36;
  const pz = s * 0.27;
  const rim = tw * 0.36;
  const tilePalette = ['#dccbb0', '#c9a98b', '#bb8f78', '#d2c0a4', '#a3aaa3', '#e0d2ba', '#c29c80', '#b7a58c'].map(
    (c) => new THREE.Color(c),
  );
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const cx = -s / 2 + (ix + 0.5) * tw;
      const cz = -padD / 2 + (iz + 0.5) * td;
      if (Math.abs(cx) < px + rim * 0.55 && Math.abs(cz) < pz + rim * 0.55) continue;
      const col = tilePalette[(ix * 3 + iz * 5 + ((ix + iz) & 1) * 2) % tilePalette.length].clone();
      const border = ix === 0 || iz === 0 || ix === nx - 1 || iz === nz - 1;
      col.offsetHSL(
        0,
        (((ix * 7 + iz * 3) % 5) - 2) * 0.012,
        (((ix * 5 + iz * 11) % 5) - 2) * 0.02 - (border ? 0.035 : 0),
      );
      const lift = (((ix * 13 + iz * 7) % 3) - 1) * 0.008;
      paintPart(
        solid,
        new THREE.BoxGeometry(tw - gap, 0.06, td - gap),
        col,
        [cx, 0.53 + lift, cz],
        [0, (((ix * 5 + iz * 3) % 5) - 2) * 0.006, 0],
      );
    }
  }

  // Travertine coping frame around the pool.
  const frameY = 0.535;
  for (const sz of [-1, 1]) {
    paintPart(solid, new THREE.BoxGeometry(px * 2 + rim * 2, 0.11, rim), sz < 0 ? '#e6d8bf' : '#d9c8ab', [0, frameY, sz * (pz + rim / 2)]);
  }
  for (const sx of [-1, 1]) {
    paintPart(solid, new THREE.BoxGeometry(rim, 0.11, pz * 2), '#d2bfa0', [sx * (px + rim / 2), frameY, 0]);
  }

  // Four corner flower planters: slatted painted boxes, timber corner posts, soil, foliage and blossoms.
  const planterColors = ['#b8704f', '#8fb0c2', '#dcc9a8', '#97ad88'];
  const leafColors = ['#4f8a3c', '#3e7434', '#6aa046', '#568f42'];
  const bloomColors = ['#e8556d', '#f2b84b', '#f28fb0', '#f6f1e2', '#c86bd6', '#ef6a3a', '#f7d35c'];
  const pw = s * 0.16;
  const pd = s * 0.07;
  const ph = s * 0.055;
  const wall = pd * 0.17;
  const base = 0.53;
  const corners: Array<[number, number, number]> = [[-1, -1, 0], [1, -1, 1], [1, 1, 2], [-1, 1, 3]];
  for (const [sx, sz, ci] of corners) {
    const cx = sx * (s * 0.5 - pw * 0.5 - s * 0.018);
    const cz = sz * (padD * 0.5 - pd * 0.5 - s * 0.014);
    const bodyCol = planterColors[ci % planterColors.length];
    paintPart(solid, new THREE.BoxGeometry(pw, ph, wall), bodyCol, [cx, base + ph / 2, cz + pd / 2 - wall / 2]);
    paintPart(solid, new THREE.BoxGeometry(pw, ph, wall), bodyCol, [cx, base + ph / 2, cz - pd / 2 + wall / 2]);
    paintPart(solid, new THREE.BoxGeometry(wall, ph, pd - wall * 2 + 0.004), bodyCol, [cx + pw / 2 - wall / 2, base + ph / 2, cz]);
    paintPart(solid, new THREE.BoxGeometry(wall, ph, pd - wall * 2 + 0.004), bodyCol, [cx - pw / 2 + wall / 2, base + ph / 2, cz]);
    for (const ex of [-1, 1]) {
      for (const ez of [-1, 1]) {
        paintPart(
          solid,
          new THREE.BoxGeometry(wall * 1.35, ph + s * 0.012, wall * 1.5),
          '#6d4b32',
          [cx + ex * (pw / 2 - wall * 0.6), base + ph / 2 + s * 0.003, cz + ez * (pd / 2 - wall * 0.55)],
        );
      }
    }
    paintPart(solid, new THREE.BoxGeometry(pw - wall * 2, s * 0.012, pd - wall * 2), '#4a3426', [cx, base + ph - s * 0.018, cz]);
    const leafR = pd * 0.5;
    for (let k = 0; k < 5; k++) {
      const fx = cx + ((k - 2) / 2) * (pw - wall * 3) * 0.82;
      const fz = cz + (((k * 7 + ci) % 3) - 1) * pd * 0.16;
      const r = leafR * (0.72 + ((k * 5 + ci) % 4) * 0.1);
      paintPart(
        solid,
        new THREE.IcosahedronGeometry(1, 0),
        leafColors[(k + ci) % leafColors.length],
        [fx, base + ph + r * 0.22, fz],
        [k * 0.7, ci + k, 0],
        [r * 1.18, r * 0.7, r],
      );
    }
    for (let b = 0; b < 9; b++) {
      const bx = cx + (((b * 37 + ci * 11) % 17) / 16 - 0.5) * (pw - wall * 3) * 0.9;
      const bz = cz + (((b * 23 + ci * 7) % 13) / 12 - 0.5) * pd * 0.62;
      const br = pd * (0.13 + ((b + ci) % 3) * 0.025);
      const topY = base + ph + leafR * 0.62 + ((b * 5) % 3) * br * 0.25;
      paintPart(
        solid,
        new THREE.IcosahedronGeometry(1, 0),
        bloomColors[(b * 3 + ci * 2) % bloomColors.length],
        [bx, topY, bz],
        [b * 0.6, ci + b * 0.4, 0],
        [br, br * 0.85, br],
      );
    }
  }

  const pool = new THREE.Mesh(new THREE.BoxGeometry(s * 0.72, 0.16, s * 0.54), poolMat);
  pool.position.y = 0.45;
  g.add(new THREE.Mesh(mergePaintedGeos(solid), stoneMat), pool);
  const rad = sampleSurfaceRadius(data.courtyardDir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
  orientOnSphere(g, data.courtyardDir, rad, 0.7, 0.2);
  return g;
}

function buildDocks(data: WorldData): THREE.Group {
  const group = new THREE.Group();
  // All village docks merge into three draw calls total: painted timber/rope/floats, brass fittings, lamp globes.
  const timber: PaintedParts = [];
  const brass: PaintedParts = [];
  const glass: PaintedParts = [];
  const plankPalette = ['#a67c55', '#b99168', '#8d6846', '#c2a37d', '#9c7a5c', '#b2895f', '#7f6045'];
  const postPalette = ['#5c4030', '#6d4c36', '#52392b'];
  const ropePalette = ['#c8a76a', '#b8935a', '#d6bb86'];
  const floatPalette: Array<[string, string]> = [
    ['#e9e2d2', '#d34a3c'],
    ['#eef0e6', '#2c98a0'],
    ['#f4e8cf', '#e08a2e'],
  ];
  const dummy = new THREE.Object3D();
  const dockMatrix = new THREE.Matrix4();
  const unitScale = new THREE.Vector3(1, 1, 1);

  data.villages.forEach((v, vi) => {
    const wood: PaintedParts = [];
    const metal: PaintedParts = [];
    const glow: PaintedParts = [];

    // Weathered deck: individual crossplanks with sun-bleached tone shifts and tiny gaps.
    const plankCount = 13;
    const deckLen = 2.84;
    const plankD = deckLen / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const pz = -deckLen / 2 + (i + 0.5) * plankD;
      const col = new THREE.Color(plankPalette[(i * 3 + vi * 2) % plankPalette.length]);
      col.offsetHSL(0, (((i * 5 + vi) % 3) - 1) * 0.02, (((i * 7 + vi * 3) % 5) - 2) * 0.018);
      const pw = 0.95 - ((i * 3 + vi) % 3) * 0.018;
      const top = 0.3 - ((i * 5 + vi) % 3) * 0.008;
      paintPart(
        wood,
        new THREE.BoxGeometry(pw, 0.07, plankD - 0.022),
        col,
        [(((i * 11 + vi) % 3) - 1) * 0.008, top - 0.035, pz],
        [0, (((i * 7 + vi) % 5) - 2) * 0.012, 0],
      );
    }
    for (const sx of [-0.32, 0.32]) {
      paintPart(wood, new THREE.BoxGeometry(0.1, 0.12, 2.76), '#5a3f2d', [sx, 0.19, 0]);
    }

    // Mooring posts at the original stations, extended past the deck with caps and rope wraps.
    const postPositions: Array<[number, number]> = [[-0.4, -1], [-0.4, 0], [-0.4, 1], [0.4, -1], [0.4, 0], [0.4, 1]];
    postPositions.forEach(([px, pz], pi) => {
      const h = 1.44 + ((pi + vi) % 3) * 0.04;
      const topY = 0.64 + ((pi + vi) % 3) * 0.02;
      paintPart(wood, new THREE.CylinderGeometry(0.062, 0.078, h, 8), postPalette[(pi + vi) % postPalette.length], [px, topY - h / 2, pz]);
      paintPart(wood, new THREE.CylinderGeometry(0.078, 0.07, 0.05, 8), '#4b3325', [px, topY + 0.025, pz]);
      if ((pi + vi) % 2 === 0) {
        for (let k = 0; k < 3; k++) {
          paintPart(
            wood,
            new THREE.TorusGeometry(0.081 - k * 0.004, 0.018, 5, 10),
            ropePalette[(k + pi) % ropePalette.length],
            [px, 0.44 - k * 0.03, pz],
            [Math.PI / 2, 0, 0],
          );
        }
      }
      // Diagonal timber knee braces tucked under the deck ends.
      if (pz !== 0) {
        paintPart(
          wood,
          new THREE.BoxGeometry(0.055, 0.055, 0.32),
          '#664832',
          [px * 0.8, 0.15, pz * 0.9],
          [pz > 0 ? 0.55 : -0.55, 0, pz > 0 ? -0.32 : 0.32],
        );
      }
    });

    // Coils of hemp rope resting on the planks.
    const coilSpots: Array<[number, number, number]> = [[-0.24, 0.34, -0.58], [0.21, 0.34, 0.14]];
    coilSpots.forEach(([cx, cy, cz], ci) => {
      const baseCol = ropePalette[(ci + vi) % ropePalette.length];
      for (let k = 0; k < 3; k++) {
        const r = 0.125 - k * 0.012;
        const col = new THREE.Color(baseCol).offsetHSL(0, 0, k * 0.035);
        paintPart(
          wood,
          new THREE.TorusGeometry(r, 0.03, 6, 14),
          col,
          [cx + (k % 2) * 0.012, cy + k * 0.038, cz - (k % 2) * 0.01],
          [Math.PI / 2 + (k - 1) * 0.04, 0, (k - 0.5) * 0.06],
        );
      }
      paintPart(
        wood,
        new THREE.TorusGeometry(0.14, 0.026, 6, 12, Math.PI * 1.15),
        ropePalette[(ci + vi + 1) % ropePalette.length],
        [cx + 0.06, cy + 0.075, cz + 0.05],
        [Math.PI / 2 + 0.16, 0.5, 0.1],
      );
    });

    // Striped mooring floats tethered to the outer dock edge.
    const [floatBase, floatStripe] = floatPalette[vi % floatPalette.length];
    const floatSpots: Array<[number, number]> = [[0.54, -0.46], [-0.54, 0.62]];
    floatSpots.forEach(([fx, fz], fi) => {
      const fy = 0.27 + (fi % 2) * 0.012;
      paintPart(wood, new THREE.SphereGeometry(0.15, 12, 8), floatBase, [fx, fy, fz], [0, 0, 0], [1, 1.15, 1]);
      for (const dy of [-0.058, 0.058]) {
        paintPart(wood, new THREE.TorusGeometry(0.148, 0.032, 6, 14), floatStripe, [fx, fy + dy, fz], [Math.PI / 2, 0, 0]);
      }
      paintPart(wood, new THREE.CylinderGeometry(0.02, 0.026, 0.07, 6), '#e8dfcb', [fx, fy + 0.19, fz]);
      paintPart(wood, new THREE.TorusGeometry(0.045, 0.014, 5, 10), ropePalette[(fi + vi) % ropePalette.length], [fx, fy + 0.215, fz], [Math.PI / 2, 0, 0]);
    });

    // Brass deck lamp mounted on the corner post (original lantern position: 0.4, ~0.55, 1.0).
    const lx = 0.4;
    const lz = 1.0;
    paintPart(metal, new THREE.CylinderGeometry(0.034, 0.05, 0.13, 8), '#c9993f', [lx, 0.725, lz]);
    paintPart(metal, new THREE.TorusGeometry(0.05, 0.02, 6, 12), '#b8862f', [lx, 0.672, lz], [Math.PI / 2, 0, 0]);
    paintPart(metal, new THREE.CylinderGeometry(0.078, 0.052, 0.028, 8), '#d9a84a', [lx, 0.798, lz]);
    paintPart(metal, new THREE.SphereGeometry(0.092, 10, 8), '#ffe394', [lx, 0.88, lz]);
    paintPart(metal, new THREE.TorusGeometry(0.094, 0.011, 5, 12), '#c9993f', [lx, 0.88, lz]);
    paintPart(metal, new THREE.TorusGeometry(0.094, 0.011, 5, 12), '#c9993f', [lx, 0.88, lz], [0, Math.PI / 2, 0]);
    paintPart(metal, new THREE.ConeGeometry(0.112, 0.062, 8), '#c9993f', [lx, 0.99, lz]);
    paintPart(metal, new THREE.SphereGeometry(0.024, 6, 5), '#e6b85a', [lx, 1.033, lz]);
    paintPart(glow, new THREE.SphereGeometry(0.082, 10, 8), '#ffe394', [lx, 0.88, lz]);

    orientWithForward(dummy, v.dockDir, v.dockForward, GLOBE_RADIUS + 0.05);
    dockMatrix.compose(dummy.position, dummy.quaternion, unitScale);
    const woodGeo = mergePaintedGeos(wood);
    woodGeo.applyMatrix4(dockMatrix);
    timber.push(woodGeo);
    if (metal.length) {
      const metalGeo = mergePaintedGeos(metal);
      metalGeo.applyMatrix4(dockMatrix);
      brass.push(metalGeo);
    }
    if (glow.length) {
      const glowGeo = mergePaintedGeos(glow);
      glowGeo.applyMatrix4(dockMatrix);
      glass.push(glowGeo);
    }
  });

  const timberMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, flatShading: true });
  const brassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.45, flatShading: true });
  const lampMat = new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true });
  group.add(
    new THREE.Mesh(mergePaintedGeos(timber), timberMat),
    new THREE.Mesh(mergePaintedGeos(brass), brassMat),
    new THREE.Mesh(mergePaintedGeos(glass), lampMat),
  );
  return group;
}

/** Procedural ripstop canvas texture with vertical gores, load-tape seams, waist chevron & crown medallion. */
function createBalloonGoreTexture(primary: string, accent: string, cream = '#fff7e6'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const gores = 16;
  const gw = c.width / gores;

  // Alternating vertical gore panels
  for (let i = 0; i < gores; i++) {
    ctx.fillStyle = i % 2 === 0 ? primary : i % 4 === 1 ? cream : accent;
    ctx.fillRect(i * gw, 0, gw + 1, c.height);
  }
  // Horizontal equatorial belt & upper crown medallion bands
  ctx.fillStyle = cream;
  ctx.fillRect(0, 108, c.width, 32);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 113, c.width, 8);
  ctx.fillRect(0, 127, c.width, 8);

  // Scalloped pennant diamonds along the equator
  for (let i = 0; i < gores; i++) {
    const cx = i * gw + gw * 0.5;
    ctx.fillStyle = i % 2 === 0 ? primary : accent;
    ctx.beginPath();
    ctx.moveTo(cx, 108);
    ctx.lineTo(cx + gw * 0.35, 124);
    ctx.lineTo(cx, 140);
    ctx.lineTo(cx - gw * 0.35, 124);
    ctx.closePath();
    ctx.fill();
  }

  // Lower Nomex heat-resistant skirt band & upper parachute vent medallion
  ctx.fillStyle = '#2d2420';
  ctx.fillRect(0, 232, c.width, 24);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, c.width, 24);
  ctx.fillStyle = cream;
  ctx.fillRect(0, 24, c.width, 8);

  // Subtle vertical load-tape stitching seams along every gore boundary
  ctx.strokeStyle = 'rgba(30,22,18,0.34)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= gores; i++) {
    ctx.beginPath();
    ctx.moveTo(i * gw, 0);
    ctx.lineTo(i * gw, c.height);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/** Authentic natural-shape teardrop/inverted-pear balloon envelope with subtly puffed gores & scalloped mouth. */
function createTeardropEnvelopeGeo(r: number, gores = 16): THREE.BufferGeometry {
  const profile: Array<[number, number]> = [
    [r * 0.30, 0.0],
    [r * 0.33, r * 0.14],
    [r * 0.43, r * 0.32],
    [r * 0.60, r * 0.56],
    [r * 0.80, r * 0.84],
    [r * 0.96, r * 1.14],
    [r * 1.02, r * 1.42],
    [r * 0.99, r * 1.66],
    [r * 0.89, r * 1.90],
    [r * 0.72, r * 2.10],
    [r * 0.49, r * 2.24],
    [r * 0.25, r * 2.33],
    [0.002, r * 2.35],
  ];
  const pts = profile.map(([px, py]) => new THREE.Vector2(px, py));
  const geo = new THREE.LatheGeometry(pts, gores * 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (Math.hypot(x, z) < 0.02) continue;
    const ang = Math.atan2(z, x);
    const hf = Math.min(1, Math.max(0, y / (r * 2.35)));
    // Soft puffed gore lobes + subtle scalloped lower skirt
    const puff = 1 + 0.032 * Math.sin(hf * Math.PI) * Math.abs(Math.sin(ang * (gores * 0.5)));
    const skirt = Math.max(0, 1 - hf / 0.14);
    const scallop = -Math.abs(Math.sin(ang * (gores * 0.5))) * r * 0.04 * skirt;
    pos.setXYZ(i, x * puff, y + scallop, z * puff);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildBalloons(data: WorldData): BuiltWorld['balloons'] {
  const palettes: Array<[string, string, string]> = [
    ['#e85a3c', '#f5b942', '#fff7e6'], // Sunrise Coral & Amber
    ['#2b64c7', '#f0b83a', '#fdf8ee'], // Royal Blue & Gold
    ['#2d8a68', '#eb6e44', '#fff5de'], // Sage Emerald & Terracotta
    ['#6f4ca6', '#f2a65a', '#fbf4ff'], // Twilight Violet & Peach
  ];
  const envGeo = createTeardropEnvelopeGeo(SIZES.balloonRadius, 16);
  const envMats = palettes.map(([c1, c2, cream]) => {
    const map = createBalloonGoreTexture(c1, c2, cream);
    return new THREE.MeshStandardMaterial({
      map,
      emissive: c1,
      emissiveMap: map,
      emissiveIntensity: 0.24,
      roughness: 0.68,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
  });

  const wickerMat = new THREE.MeshStandardMaterial({ color: '#9c6f44', roughness: 0.92, flatShading: true });
  const rimLeatherMat = new THREE.MeshStandardMaterial({ color: '#4d3221', roughness: 0.78 });
  const bagMat = new THREE.MeshStandardMaterial({ color: '#c4ab82', roughness: 0.94 });
  const brassMat = new THREE.MeshStandardMaterial({ color: '#b8944a', roughness: 0.35, metalness: 1.0 });
  const cableMat = new THREE.MeshStandardMaterial({ color: '#3b3733', roughness: 0.55, metalness: 0.85 });
  const flameOuterMat = new THREE.MeshBasicMaterial({
    color: '#ff922e',
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flameInnerMat = new THREE.MeshBasicMaterial({ color: '#fff3ad' });

  const r = SIZES.balloonRadius;
  const basketW = r * 0.44;
  const basketH = r * 0.34;
  const mouthY = r * 0.74;
  const burnerY = r * 0.38;

  const basketGeo = new THREE.BoxGeometry(basketW, basketH, basketW);
  const rimGeo = new THREE.BoxGeometry(basketW * 1.12, basketH * 0.16, basketW * 1.12);
  const skidGeo = new THREE.BoxGeometry(basketW * 1.04, basketH * 0.12, basketW * 1.04);
  const bagGeo = new THREE.SphereGeometry(r * 0.058, 7, 5);
  const burnerRingGeo = new THREE.TorusGeometry(r * 0.115, r * 0.016, 6, 12);
  const nozzleGeo = new THREE.CylinderGeometry(r * 0.028, r * 0.04, r * 0.09, 7);
  const flameOutGeo = new THREE.ConeGeometry(r * 0.11, r * 0.34, 8);
  const flameInGeo = new THREE.ConeGeometry(r * 0.06, r * 0.22, 8);
  const capRingGeo = new THREE.CylinderGeometry(r * 0.18, r * 0.20, r * 0.04, 12);
  const cableGeo = new THREE.CylinderGeometry(0.018, 0.018, 1.0, 4);

  const tmpStart = new THREE.Vector3();
  const tmpEnd = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const results: BuiltWorld['balloons'] = [];

  for (const b of data.balloons) {
    const g = new THREE.Group();
    const env = new THREE.Mesh(envGeo, envMats[b.variant % envMats.length]);
    env.position.y = mouthY;
    env.castShadow = true;
    g.add(env);

    // Top parachute crown vent ring cap
    const cap = new THREE.Mesh(capRingGeo, rimLeatherMat);
    cap.position.y = mouthY + r * 2.34;
    g.add(cap);

    // Woven wicker gondola basket with rolled leather rim, bottom skid & 2 hanging sandbags
    const basket = new THREE.Mesh(basketGeo, wickerMat);
    basket.position.y = 0;
    basket.castShadow = true;
    g.add(basket);

    const rim = new THREE.Mesh(rimGeo, rimLeatherMat);
    rim.position.y = basketH * 0.46;
    g.add(rim);

    const skid = new THREE.Mesh(skidGeo, rimLeatherMat);
    skid.position.y = -basketH * 0.46;
    g.add(skid);

    for (const s of [-1, 1]) {
      const bag = new THREE.Mesh(bagGeo, bagMat);
      bag.scale.set(0.85, 1.25, 0.85);
      bag.position.set(s * (basketW * 0.56), basketH * 0.12, 0);
      g.add(bag);
    }

    // Stainless/brass double burner frame + flickering teardrop flame aimed up into the open throat
    const bRing = new THREE.Mesh(burnerRingGeo, brassMat);
    bRing.rotation.x = Math.PI * 0.5;
    bRing.position.y = burnerY;
    g.add(bRing);

    for (const sx of [-1, 1]) {
      const nz = new THREE.Mesh(nozzleGeo, brassMat);
      nz.position.set(sx * r * 0.045, burnerY + r * 0.05, 0);
      g.add(nz);
    }

    const flameOut = new THREE.Mesh(flameOutGeo, flameOuterMat);
    flameOut.position.y = burnerY + r * 0.24;
    const flameIn = new THREE.Mesh(flameInGeo, flameInnerMat);
    flameIn.position.y = burnerY + r * 0.18;
    g.add(flameOut, flameIn);

    // 4 taut diagonal steel suspension cables from basket rim corners cleanly up to the throat ring!
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        tmpStart.set(sx * basketW * 0.46, basketH * 0.44, sz * basketW * 0.46);
        tmpEnd.set(sx * r * 0.21, mouthY + r * 0.02, sz * r * 0.21);
        tmpDir.subVectors(tmpEnd, tmpStart);
        const len = tmpDir.length();
        const cable = new THREE.Mesh(cableGeo, cableMat);
        cable.position.addVectors(tmpStart, tmpEnd).multiplyScalar(0.5);
        cable.scale.set(1, len, 1);
        cable.quaternion.setFromUnitVectors(UP_Y, tmpDir.normalize());
        g.add(cable);
      }
    }

    const baseRadius = GLOBE_RADIUS + b.altitude;
    orientOnSphere(g, b.dir, baseRadius);
    const baseDir = toV3(b.dir).normalize();
    const driftDir = new THREE.Vector3().crossVectors(UP_Y, baseDir);
    if (driftDir.lengthSq() < 1e-6) driftDir.set(1, 0, 0);
    driftDir.normalize();
    results.push({ group: g, baseDir, baseRadius, phase: b.phase, driftDir });
  }
  return results;
}

function createWindSpiralGeo(radius: number): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  const turns = 2.15;
  const segs = 72;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const ang = t * Math.PI * 2 * turns;
    const taper = 0.58 + 0.42 * Math.sin(Math.PI * t);
    const r = radius * taper;
    const z = (t - 0.5) * radius * 0.5 + Math.sin(ang) * radius * 0.06;
    pts.push(new THREE.Vector3(Math.cos(ang) * r, Math.sin(ang) * r, z));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 140, Math.max(0.035, radius * 0.055), 6, false);
}

function buildRouteGroup(route: CheckpointRoute): {
  group: THREE.Group;
  groups: { rings: THREE.Group; lanterns: THREE.Group; wisps: THREE.Group };
  checkpointMap: Map<number, THREE.Object3D>;
  dots: Array<{ mesh: THREE.Mesh; idA: number; idB: number }>;
  spiralTime: { value: number };
  bannerRigs: BalloonBannerRig[];
  applyRaceStage(stage: number): void;
} {
  const g = new THREE.Group();
  const ringsGroup = new THREE.Group();
  const lanternsGroup = new THREE.Group();
  const wispsGroup = new THREE.Group();
  g.add(ringsGroup, lanternsGroup, wispsGroup);
  const checkpointMap = new Map<number, THREE.Object3D>();
  const dots: Array<{ mesh: THREE.Mesh; idA: number; idB: number }> = [];

  // 1. Biplane race gates: START flag gate, six airy animated wind spirals, FINISH flag gate
  const spiralTime = { value: 0 };
  const spiralMats: THREE.ShaderMaterial[] = [];
  const spirals: THREE.Mesh[] = [];
  const ringR = SIZES.skyRingRadius * 0.9;
  const spiralGeo = createWindSpiralGeo(ringR);
  for (const r of route.rings) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: spiralTime,
        uOpacity: { value: 0.8 },
        uColor: { value: new THREE.Color('#8ff4ff') },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          float streak = sin(vUv.x * 52.0 - uTime * 5.5) * 0.5 + 0.5;
          float flow = sin(vUv.x * 11.0 + uTime * 1.9) * 0.5 + 0.5;
          float alpha = uOpacity * (0.3 + 0.7 * streak) * (0.55 + 0.45 * flow);
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });
    const m = new THREE.Mesh(spiralGeo, mat);
    orientWithForward(m, r.dir, r.forward, GLOBE_RADIUS + r.altitude);
    ringsGroup.add(m);
    checkpointMap.set(r.id, m);
    spiralMats.push(mat);
    spirals.push(m);
  }
  const startBannerRig = buildBalloonBannerGate('START', '#1f9d55', ringR);
  const startGate = startBannerRig.group;
  orientWithForward(startGate, route.start.dir, route.start.forward, GLOBE_RADIUS + route.start.altitude);
  ringsGroup.add(startGate);
  checkpointMap.set(route.start.id, startGate);
  const finishBannerRig = buildBalloonBannerGate('FINISH', '#c0392b', ringR);
  const finishGate = finishBannerRig.group;
  orientWithForward(finishGate, route.finish.dir, route.finish.forward, GLOBE_RADIUS + route.finish.altitude);
  ringsGroup.add(finishGate);
  checkpointMap.set(route.finish.id, finishGate);
  const bannerRigs: BalloonBannerRig[] = [startBannerRig, finishBannerRig];

  const applyRaceStage = (stage: number) => {
    startGate.visible = stage === -1;
    finishGate.visible = stage === 6;
    const cur = stage >= 0 && stage < spirals.length ? stage : -1;
    for (let i = 0; i < spirals.length; i++) {
      const isCur = i === cur;
      const isNext = cur >= 0 && i === cur + 1;
      spirals[i].visible = isCur || isNext;
      if (isCur || isNext) spiralMats[i].uniforms.uOpacity.value = isCur ? 0.8 : 0.26;
    }
  };
  applyRaceStage(-1);

  // 2. Guiding cove lanterns (warm ornate paper sea lanterns on little wooden rafts for boat)
  const lanternMat = new THREE.MeshStandardMaterial({
    color: '#ffd68a',
    emissive: '#ff9a3c',
    emissiveIntensity: 1.05,
    roughness: 0.8,
    metalness: 0.02,
  });
  const lanternWoodMat = new THREE.MeshStandardMaterial({ color: '#6b4423', roughness: 0.9 });
  const lanternGoldMat = new THREE.MeshStandardMaterial({
    color: '#f2c14e',
    emissive: '#8a5a14',
    emissiveIntensity: 0.35,
    roughness: 0.32,
    metalness: 0.72,
  });
  const lanternReflectMat = new THREE.MeshBasicMaterial({
    color: '#ffb347',
    transparent: true,
    opacity: 0.3,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const lanternGlowMat = new THREE.MeshBasicMaterial({
    color: '#ffe2a0',
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const lGeo = new THREE.CylinderGeometry(0.34, 0.3, 0.46, 10);
  const lRibGeo = new THREE.TorusGeometry(0.325, 0.016, 5, 14);
  const lCapGeo = new THREE.CylinderGeometry(0.15, 0.25, 0.1, 10);
  const lFinialGeo = new THREE.SphereGeometry(0.055, 6, 5);
  const lHandleGeo = new THREE.TorusGeometry(0.17, 0.022, 5, 10, Math.PI);
  const lPlankGeo = new THREE.BoxGeometry(0.92, 0.07, 0.17);
  const lReflectGeo = new THREE.CircleGeometry(0.62, 16);
  const lGlowGeo = new THREE.CircleGeometry(0.36, 12);
  route.lanterns.forEach((l, i) => {
    const holder = new THREE.Group();
    const paper = new THREE.Mesh(lGeo, lanternMat);
    paper.position.y = 0.295;
    holder.add(paper);
    for (const [ry, rs] of [
      [0.13, 0.93],
      [0.295, 1.0],
      [0.46, 1.03],
    ] as const) {
      const rib = new THREE.Mesh(lRibGeo, lanternWoodMat);
      rib.rotation.x = Math.PI / 2;
      rib.position.y = ry;
      rib.scale.set(rs, rs, 1);
      holder.add(rib);
    }
    const cap = new THREE.Mesh(lCapGeo, lanternGoldMat);
    cap.position.y = 0.56;
    holder.add(cap);
    const finial = new THREE.Mesh(lFinialGeo, lanternGoldMat);
    finial.position.y = 0.635;
    holder.add(finial);
    const handle = new THREE.Mesh(lHandleGeo, lanternWoodMat);
    handle.rotation.y = Math.PI / 2;
    handle.position.y = 0.6;
    holder.add(handle);
    for (const pz of [-0.21, 0, 0.21]) {
      const plank = new THREE.Mesh(lPlankGeo, lanternWoodMat);
      plank.position.z = pz;
      holder.add(plank);
    }
    const glow = new THREE.Mesh(lGlowGeo, lanternGlowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = -0.07;
    holder.add(glow);
    const reflection = new THREE.Mesh(lReflectGeo, lanternReflectMat);
    reflection.rotation.x = -Math.PI / 2;
    reflection.position.y = -0.075;
    holder.add(reflection);
    orientOnSphere(holder, l.dir, GLOBE_RADIUS + l.altitude, i * 1.3);
    holder.userData = {
      kind: 'lantern',
      n: new THREE.Vector3(l.dir.x, l.dir.y, l.dir.z).normalize(),
      basePos: holder.position.clone(),
      baseQuat: holder.quaternion.clone(),
      phase: i * 0.9,
      reflection,
      tmpE: new THREE.Euler(),
      tmpQ: new THREE.Quaternion(),
    };
    lanternsGroup.add(holder);
    checkpointMap.set(l.id, holder);
  });

  // 3. Guiding starlight wisps (ethereal luminous four-point star clusters for carpet)
  const wispMat = new THREE.MeshBasicMaterial({
    color: '#f3e4ff',
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const wispCoreMat = new THREE.MeshBasicMaterial({
    color: '#c79bff',
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const wispSparkMat = new THREE.MeshBasicMaterial({
    color: '#e6ccff',
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const wStarGeo = new THREE.OctahedronGeometry(0.5, 0);
  const wCoreGeo = new THREE.SphereGeometry(0.2, 8, 6);
  const wSparkGeo = new THREE.OctahedronGeometry(0.075, 0);
  route.wisps.forEach((w, i) => {
    const holder = new THREE.Group();
    const spin = new THREE.Group();
    holder.add(spin);
    const core = new THREE.Mesh(wCoreGeo, wispCoreMat);
    spin.add(core);
    for (const [sx, sz, size, tilt] of [
      [0, 0, 1.0, 0],
      [0.56, 0.24, 0.46, 0.5],
      [-0.42, -0.34, 0.34, -0.7],
    ] as const) {
      const star = new THREE.Group();
      const armA = new THREE.Mesh(wStarGeo, wispMat);
      armA.scale.set(2.3, 0.24, 0.3);
      const armB = new THREE.Mesh(wStarGeo, wispMat);
      armB.scale.set(0.3, 0.24, 2.3);
      star.add(armA, armB);
      star.position.set(sx, 0, sz);
      star.scale.setScalar(size);
      star.rotation.set(0.18, tilt, 0.12);
      spin.add(star);
    }
    const sparks: { mesh: THREE.Mesh; r: number; speed: number; phase: number; tilt: number }[] = [];
    for (let s = 0; s < 3; s++) {
      const spark = new THREE.Mesh(wSparkGeo, wispSparkMat);
      spark.position.set(0.62 + s * 0.09, 0, 0);
      sparks.push({
        mesh: spark,
        r: 0.62 + s * 0.09,
        speed: (s % 2 === 0 ? 1 : -1) * (0.85 + s * 0.2),
        phase: i * 1.3 + s * 2.1,
        tilt: 0.18 + s * 0.07,
      });
      spin.add(spark);
    }
    orientOnSphere(holder, w.dir, GLOBE_RADIUS + w.altitude, i * 0.7);
    const n = new THREE.Vector3(w.dir.x, w.dir.y, w.dir.z).normalize();
    const wind = new THREE.Vector3(1, 0, 0).addScaledVector(n, -n.x);
    if (wind.lengthSq() < 0.01) wind.set(0, 0, 1).addScaledVector(n, -n.z);
    wind.normalize();
    const cross = new THREE.Vector3().crossVectors(n, wind).normalize();
    holder.userData = {
      kind: 'wisp',
      n,
      wind,
      cross,
      basePos: holder.position.clone(),
      baseQuat: holder.quaternion.clone(),
      phase: i * 1.7,
      spin,
      core,
      sparks,
      tmpV: new THREE.Vector3(),
    };
    wispsGroup.add(holder);
    checkpointMap.set(w.id, holder);
  });

  // Subtle connecting guide line dots between consecutive checkpoints so the user spots the path immediately
  const dotMat = new THREE.MeshBasicMaterial({ color: '#dcfbff', transparent: true, opacity: 0.72 });
  const dotGeo = new THREE.SphereGeometry(0.18, 6, 6);
  for (const [chain, target] of [
    [route.lanterns, lanternsGroup],
    [route.wisps, wispsGroup],
  ] as const) {
    for (let i = 1; i < chain.length; i++) {
      const a = chain[i - 1];
      const b = chain[i];
      for (let s = 1; s <= 2; s++) {
        const t = s / 3;
        const dir = toV3(a.dir).lerp(toV3(b.dir), t).normalize();
        const alt = a.altitude + (b.altitude - a.altitude) * t;
        const dot = new THREE.Mesh(dotGeo, dotMat);
        dot.position.copy(dir).multiplyScalar(GLOBE_RADIUS + alt);
        target.add(dot);
        dots.push({ mesh: dot, idA: a.id, idB: b.id });
      }
    }
  }

  return { group: g, groups: { rings: ringsGroup, lanterns: lanternsGroup, wisps: wispsGroup }, checkpointMap, dots, spiralTime, bannerRigs, applyRaceStage };
}

type ShadowCraftMode = 'biplane' | 'carpet';

const SHADOW_WATER_OFFSET = 0.105;
const SHADOW_LIFT = 0.028;
const SHADOW_GRID_SEGMENTS = 6;
const SHADOW_DIMENSIONS: Record<ShadowCraftMode, { width: number; depth: number; opacity: number }> = {
  biplane: { width: 3.15, depth: 2.35, opacity: 0.34 },
  carpet: { width: 2.05, depth: 1.85, opacity: 0.29 },
};

interface CraftShadowRig {
  group: THREE.Group;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  update(mode: VehicleMode, dir: Vec3, forward: Vec3, altitude: number): void;
  setDayLighting(dayFactor: number, sunsetAmt: number, nightAmt: number): void;
  setActive(activeMode?: VehicleMode): void;
  dispose(): void;
}

/** Canvas-drawn craft silhouette baked into a blurred-alpha DataTexture. */
function makeCraftShadowTexture(mode: ShadowCraftMode): THREE.DataTexture {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const s = size;

  if (mode === 'biplane') {
    // Canvas top maps to local +Z (forward): nose at top, tail at bottom.
    ctx.lineWidth = s * 0.09;
    ctx.beginPath();
    ctx.moveTo(s * 0.5, s * 0.2);
    ctx.lineTo(s * 0.5, s * 0.82);
    ctx.stroke();
    ctx.lineWidth = s * 0.115;
    ctx.beginPath();
    ctx.moveTo(s * 0.14, s * 0.39);
    ctx.lineTo(s * 0.86, s * 0.39);
    ctx.stroke();
    ctx.lineWidth = s * 0.095;
    ctx.beginPath();
    ctx.moveTo(s * 0.22, s * 0.57);
    ctx.lineTo(s * 0.78, s * 0.57);
    ctx.stroke();
    ctx.lineWidth = s * 0.065;
    ctx.beginPath();
    ctx.moveTo(s * 0.35, s * 0.835);
    ctx.lineTo(s * 0.65, s * 0.835);
    ctx.stroke();
  } else {
    const x = s * 0.25;
    const y = s * 0.12;
    const w = s * 0.5;
    const h = s * 0.76;
    const r = s * 0.06;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = s * 0.035;
    for (let i = 0; i < 6; i++) {
      const yy = s * (0.2 + i * 0.12);
      ctx.beginPath();
      ctx.moveTo(x, yy);
      ctx.lineTo(x - s * 0.075, yy + s * 0.035);
      ctx.moveTo(x + w, yy);
      ctx.lineTo(x + w + s * 0.075, yy + s * 0.035);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(s * 0.5, s * 0.04);
    ctx.lineTo(s * 0.5, s * 0.12);
    ctx.moveTo(s * 0.5, s * 0.88);
    ctx.lineTo(s * 0.5, s * 0.96);
    ctx.stroke();
  }

  const src = ctx.getImageData(0, 0, s, s).data;
  const alpha = new Float32Array(s * s);
  for (let i = 0; i < alpha.length; i++) alpha[i] = src[i * 4 + 3] / 255;

  const radius = mode === 'biplane' ? 5 : 6;
  const sigma = radius * 0.42;
  const kernel = new Float32Array(radius * 2 + 1);
  let kernelSum = 0;
  for (let i = -radius; i <= radius; i++) {
    const weight = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel[i + radius] = weight;
    kernelSum += weight;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= kernelSum;

  const tmp = new Float32Array(s * s);
  const blurred = new Float32Array(s * s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const xx = THREE.MathUtils.clamp(x + k, 0, s - 1);
        acc += alpha[y * s + xx] * kernel[k + radius];
      }
      tmp[y * s + x] = acc;
    }
  }
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const yy = THREE.MathUtils.clamp(y + k, 0, s - 1);
        acc += tmp[yy * s + x] * kernel[k + radius];
      }
      const u = x / (s - 1);
      const v = y / (s - 1);
      const edge = Math.min(1, Math.min(u, 1 - u, v, 1 - v) * 12);
      blurred[y * s + x] = Math.min(1, acc * 1.06) * edge;
    }
  }

  const data = new Uint8Array(s * s * 4);
  for (let i = 0; i < blurred.length; i++) {
    data[i * 4] = 255;
    data[i * 4 + 1] = 255;
    data[i * 4 + 2] = 255;
    data[i * 4 + 3] = Math.round(blurred[i] * 255);
  }
  const tex = new THREE.DataTexture(data, s, s, THREE.RGBAFormat);
  tex.flipY = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function buildCraftShadow(data: WorldData): CraftShadowRig {
  const textures: Record<ShadowCraftMode, THREE.DataTexture> = {
    biplane: makeCraftShadowTexture('biplane'),
    carpet: makeCraftShadowTexture('carpet'),
  };
  const geo = new THREE.PlaneGeometry(1, 1, SHADOW_GRID_SEGMENTS, SHADOW_GRID_SEGMENTS);
  geo.rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    color: '#0a1726',
    map: textures.biplane,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.visible = false;
  mesh.frustumCulled = false;
  const group = new THREE.Group();
  group.add(mesh);

  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const up = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const d = new THREE.Vector3();
  let shadowMode: ShadowCraftMode | undefined;
  let activeMode: VehicleMode | undefined;
  let baseOpacity = SHADOW_DIMENSIONS.biplane.opacity;
  let altitudeFade = 0;
  let daylight = 1;

  const surfaceAt = (dir: THREE.Vector3): number => {
    const r = sampleSurfaceRadius(dir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
    return r <= GLOBE_RADIUS + 1e-4 ? GLOBE_RADIUS + SHADOW_WATER_OFFSET : r;
  };

  const refreshVisibility = () => {
    const visible =
      activeMode !== undefined &&
      shadowMode !== undefined &&
      activeMode === shadowMode &&
      altitudeFade > 0.02 &&
      daylight > 0.04;
    mesh.visible = visible;
    material.opacity = baseOpacity * altitudeFade * daylight;
  };

  return {
    group,
    mesh,
    update: (mode, dir, forward, altitude) => {
      if (mode !== 'biplane' && mode !== 'carpet') {
        shadowMode = undefined;
        refreshVisibility();
        return;
      }
      shadowMode = mode;
      const dims = SHADOW_DIMENSIONS[mode];
      baseOpacity = dims.opacity;
      if (material.map !== textures[mode]) {
        material.map = textures[mode];
        material.needsUpdate = true;
      }

      up.set(dir.x, dir.y, dir.z).normalize();
      fwd.set(forward.x, forward.y, forward.z);
      fwd.addScaledVector(up, -fwd.dot(up));
      if (fwd.lengthSq() < 1e-8) {
        fwd.set(0, 0, 1).addScaledVector(up, -up.z);
        if (fwd.lengthSq() < 1e-8) fwd.set(1, 0, 0).addScaledVector(up, -up.x);
      }
      fwd.normalize();
      right.crossVectors(up, fwd).normalize();

      const centerR = surfaceAt(up);
      const clearance = Math.max(0, altitude - (centerR - GLOBE_RADIUS));
      const t = THREE.MathUtils.clamp((clearance - 2.0) / 20.0, 0, 1);
      altitudeFade = 1 - 0.82 * t * t * (3 - 2 * t);

      const invR = 1 / GLOBE_RADIUS;
      for (let i = 0; i < pos.count; i++) {
        const u = uv.getX(i);
        const v = uv.getY(i);
        const gx = (u - 0.5) * dims.width * invR;
        const gz = (0.5 - v) * dims.depth * invR;
        d.set(
          up.x + right.x * gx + fwd.x * gz,
          up.y + right.y * gx + fwd.y * gz,
          up.z + right.z * gx + fwd.z * gz,
        ).normalize();
        const rr = surfaceAt(d) + SHADOW_LIFT;
        pos.setXYZ(i, d.x * rr, d.y * rr, d.z * rr);
      }
      pos.needsUpdate = true;
      refreshVisibility();
    },
    setDayLighting: (dayFactor, sunsetAmt, nightAmt) => {
      daylight = THREE.MathUtils.clamp(
        Math.max(0, dayFactor) * (1 - nightAmt * 0.78) + sunsetAmt * 0.24 * (1 - nightAmt),
        0,
        1,
      );
      refreshVisibility();
    },
    setActive: (mode) => {
      activeMode = mode;
      refreshVisibility();
    },
    dispose: () => {
      textures.biplane.dispose();
      textures.carpet.dispose();
    },
  };
}

export function buildWorldMeshes(data: WorldData, initialRoute: CheckpointRoute): BuiltWorld {
  const root = new THREE.Group();
  const terrain = buildTerrainMesh(data);
  const craftShadow = buildCraftShadow(data);
  const ocean = createStylizedOcean(data);
  craftShadow.mesh.renderOrder = ocean.mesh.renderOrder + 1;
  const pines = buildPines(data);
  const bushes = buildBushes(data);
  const rocks = buildRocks(data);
  const courtyard = buildCourtyard(data);
  const docks = buildDocks(data);
  const balloons = buildBalloons(data);
  const clouds = createCloudSystem(data.seed);

  // Reimagined sculpted volcano: jagged basalt rim, bubbling magma pool shader, lava veins,
  // billowing wind-drifting smoke plume, rising ember sparks & flickering PointLight!
  const volcanoRig = createVolcanoRig();
  const volcanoGroup = volcanoRig.group;
  const volcanoSparks = volcanoRig.sparks;
  const vBase = sampleSurfaceRadius(data.volcanoDir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
  orientOnSphere(volcanoGroup, data.volcanoDir, vBase);

  // 3 Coastal lighthouses with soft rotating warm amber beams (dusk/night only — NO floating sphere halo!)
  const allLighthouseDirs = [data.lighthouseDir, ...data.extraLighthouses];
  const lhBeamUniforms = {
    uOpacity: { value: 0.0 },
    uColor: { value: new THREE.Color('#ffd373') },
  };
  const lhBeamMat = new THREE.ShaderMaterial({
    uniforms: lhBeamUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        // Fade cleanly at both the lantern tip (vUv.y=1) and far open edge (vUv.y=0) so no hard sphere/hotspot shows
        float along = pow(smoothstep(0.0, 0.88, vUv.y), 1.55) * smoothstep(1.0, 0.90, vUv.y);
        float edge = pow(abs(dot(normalize(vNormalV), normalize(vViewDir))), 0.92);
        float alpha = clamp(along * edge * uOpacity, 0.0, 1.0);
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  const lhBulbMat = new THREE.MeshBasicMaterial({
    color: '#ffe09a',
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const lighthouseBeams: THREE.Object3D[] = [];
  const lhPointLights: THREE.PointLight[] = [];
  const lhAnchor = new THREE.Group();
  const lhRadii: number[] = [];
  for (const lhDir of allLighthouseDirs) {
    const beamPivot = new THREE.Group();
    const beamHolder = new THREE.Group();
    const beamCone = new THREE.Mesh(new THREE.ConeGeometry(1.75, 11.2, 20, 1, true), lhBeamMat);
    beamCone.rotation.z = Math.PI / 2;
    beamCone.position.x = 5.6;
    const beamCounter = new THREE.Mesh(new THREE.ConeGeometry(1.25, 7.6, 16, 1, true), lhBeamMat);
    beamCounter.rotation.z = -Math.PI / 2;
    beamCounter.position.x = -3.8;
    // Snug warm bulb seated strictly inside the 0.33-radius lantern glass (no protruding outer sphere!)
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), lhBulbMat);
    const lhLight = new THREE.PointLight('#ffd06a', 0, 22, 1.5);
    lhPointLights.push(lhLight);
    beamPivot.add(beamCone, beamCounter, bulb, lhLight);
    beamPivot.position.y = 4.72;
    beamPivot.visible = false;
    beamHolder.add(beamPivot);
    const r = sampleSurfaceRadius(lhDir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
    lhRadii.push(r);
    orientOnSphere(beamHolder, lhDir, r, 0, 0.15);
    lhAnchor.add(beamHolder);
    lighthouseBeams.push(beamPivot);
  }
  const lighthouseBeam = lighthouseBeams[0];

  // Shared soft circular radial glow texture so PointsMaterial never renders raw square WebGL pixels
  const dotCanvas = document.createElement('canvas');
  dotCanvas.width = 64;
  dotCanvas.height = 64;
  const dotCtx = dotCanvas.getContext('2d')!;
  const dotGrad = dotCtx.createRadialGradient(32, 32, 0, 32, 32, 32);
  dotGrad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  dotGrad.addColorStop(0.32, 'rgba(255,255,255,0.85)');
  dotGrad.addColorStop(0.7, 'rgba(255,255,255,0.22)');
  dotGrad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  dotCtx.fillStyle = dotGrad;
  dotCtx.fillRect(0, 0, 64, 64);
  const softDotTex = new THREE.CanvasTexture(dotCanvas);

  // Warm village window lantern pinpoints + cozy plaza PointLights glowing brightly at evening & night!
  const winPositions: number[] = [];
  const villageLights: THREE.PointLight[] = [];
  const villageLightGroup = new THREE.Group();
  for (const v of data.villages) {
    for (const h of v.houses) {
      const n = toV3(h.dir).normalize().multiplyScalar(h.radius + 0.62);
      winPositions.push(n.x, n.y, n.z);
    }
    const vr = sampleSurfaceRadius(v.center, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
    const vLight = new THREE.PointLight('#ffbd54', 10, 18, 1.5);
    vLight.position.copy(toV3(v.center).normalize().multiplyScalar(vr + 2.4));
    villageLightGroup.add(vLight);
    villageLights.push(vLight);
  }
  const winGeo = new THREE.BufferGeometry();
  winGeo.setAttribute('position', new THREE.Float32BufferAttribute(winPositions, 3));
  const winMat = new THREE.PointsMaterial({
    color: '#ffd470',
    size: 0.92,
    map: softDotTex,
    alphaTest: 0.01,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const villageWindows = new THREE.Points(winGeo, winMat);
  const houseEmissiveMats: THREE.MeshStandardMaterial[] = [];

  const glbAnchor = new THREE.Group();
  const routeHolder = new THREE.Group();
  const fxHolder = new THREE.Group();
  let builtRoute = buildRouteGroup(initialRoute);
  routeHolder.add(builtRoute.group);

  // Expanding translucent Exhale Pulse shockwave ring + ephemeral sparkle bursts
  const pulseMat = new THREE.MeshBasicMaterial({
    color: '#7ef0fa',
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const pulseRing = new THREE.Mesh(new THREE.RingGeometry(0.82, 1.0, 48), pulseMat);
  pulseRing.visible = false;
  fxHolder.add(pulseRing);
  let pulseLife = 0;

  interface BurstParticle {
    mesh: THREE.Mesh;
    vel: THREE.Vector3;
    age: number;
    maxAge: number;
  }
  const burstGeo = new THREE.SphereGeometry(0.16, 8, 6);
  const bursts: BurstParticle[] = [];

  // Companion cratered Moon with basaltic maria seas, raised crater rims, bump relief & soft lunar glow halo!
  const moonW = 512;
  const moonH = 256;
  const mColCanvas = document.createElement('canvas');
  mColCanvas.width = moonW;
  mColCanvas.height = moonH;
  const mCtx = mColCanvas.getContext('2d')!;
  const mBumpCanvas = document.createElement('canvas');
  mBumpCanvas.width = moonW;
  mBumpCanvas.height = moonH;
  const mbCtx = mBumpCanvas.getContext('2d')!;

  mCtx.fillStyle = '#e8e2d5';
  mCtx.fillRect(0, 0, moonW, moonH);
  mbCtx.fillStyle = '#888888';
  mbCtx.fillRect(0, 0, moonW, moonH);

  // Subtle dark basaltic lunar maria (seas)
  const mariaSeeds: Array<[number, number, number, number]> = [
    [0.24, 0.36, 0.14, 0.16],
    [0.36, 0.48, 0.11, 0.12],
    [0.52, 0.34, 0.15, 0.14],
    [0.64, 0.44, 0.12, 0.15],
    [0.44, 0.62, 0.10, 0.09],
    [0.78, 0.38, 0.09, 0.11],
  ];
  for (const [ux, uy, rx, ry] of mariaSeeds) {
    const cx = ux * moonW;
    const cy = uy * moonH;
    const rad = Math.max(rx * moonW, ry * moonH);
    const mg = mCtx.createRadialGradient(cx, cy, rad * 0.1, cx, cy, rad);
    mg.addColorStop(0, 'rgba(132,126,120,0.52)');
    mg.addColorStop(0.55, 'rgba(150,144,136,0.30)');
    mg.addColorStop(1, 'rgba(150,144,136,0)');
    mCtx.fillStyle = mg;
    mCtx.beginPath();
    mCtx.ellipse(cx, cy, rx * moonW, ry * moonH, 0.3, 0, Math.PI * 2);
    mCtx.fill();

    const bg = mbCtx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    bg.addColorStop(0, 'rgba(65,65,65,0.45)');
    bg.addColorStop(1, 'rgba(136,136,136,0)');
    mbCtx.fillStyle = bg;
    mbCtx.beginPath();
    mbCtx.ellipse(cx, cy, rx * moonW, ry * moonH, 0.3, 0, Math.PI * 2);
    mbCtx.fill();
  }

  // 42 deterministic impact craters with dark recessed basins and crisp bright raised rims
  for (let i = 0; i < 42; i++) {
    const cx = ((Math.sin(i * 127.1 + 1.3) * 0.5 + 0.5) * 0.88 + 0.06) * moonW;
    const cy = ((Math.sin(i * 311.7 + 2.7) * 0.5 + 0.5) * 0.72 + 0.14) * moonH;
    const cr = 4 + Math.pow(Math.abs(Math.sin(i * 73.3)), 2.2) * 20;

    // Bright raised outer ejecta rim
    const rimG = mCtx.createRadialGradient(cx, cy, cr * 0.65, cx, cy, cr * 1.25);
    rimG.addColorStop(0, 'rgba(255,250,238,0.42)');
    rimG.addColorStop(0.55, 'rgba(255,248,232,0.18)');
    rimG.addColorStop(1, 'rgba(255,248,232,0)');
    mCtx.fillStyle = rimG;
    mCtx.beginPath();
    mCtx.arc(cx, cy, cr * 1.25, 0, Math.PI * 2);
    mCtx.fill();

    // Recessed darker crater bowl
    const pitG = mCtx.createRadialGradient(cx - cr * 0.12, cy - cr * 0.12, cr * 0.05, cx, cy, cr * 0.85);
    pitG.addColorStop(0, 'rgba(118,112,108,0.58)');
    pitG.addColorStop(0.75, 'rgba(138,132,126,0.34)');
    pitG.addColorStop(1, 'rgba(138,132,126,0)');
    mCtx.fillStyle = pitG;
    mCtx.beginPath();
    mCtx.arc(cx, cy, cr * 0.85, 0, Math.PI * 2);
    mCtx.fill();

    // Matching bump ring: bright rim, dark basin
    const bRim = mbCtx.createRadialGradient(cx, cy, cr * 0.55, cx, cy, cr * 1.15);
    bRim.addColorStop(0, 'rgba(235,235,235,0.75)');
    bRim.addColorStop(1, 'rgba(136,136,136,0)');
    mbCtx.fillStyle = bRim;
    mbCtx.beginPath();
    mbCtx.arc(cx, cy, cr * 1.15, 0, Math.PI * 2);
    mbCtx.fill();

    const bPit = mbCtx.createRadialGradient(cx, cy, 0, cx, cy, cr * 0.78);
    bPit.addColorStop(0, 'rgba(25,25,25,0.85)');
    bPit.addColorStop(1, 'rgba(136,136,136,0)');
    mbCtx.fillStyle = bPit;
    mbCtx.beginPath();
    mbCtx.arc(cx, cy, cr * 0.78, 0, Math.PI * 2);
    mbCtx.fill();
  }

  const moonTex = new THREE.CanvasTexture(mColCanvas);
  moonTex.colorSpace = THREE.SRGBColorSpace;
  const moonBump = new THREE.CanvasTexture(mBumpCanvas);

  const moonR = SIZES.moonRadius * 0.72;
  const moonMesh = new THREE.Mesh(
    new THREE.SphereGeometry(moonR, 36, 26),
    new THREE.MeshStandardMaterial({
      map: moonTex,
      bumpMap: moonBump,
      bumpScale: 0.42,
      emissive: '#cfc4b2',
      emissiveMap: moonTex,
      emissiveIntensity: 0.28,
      roughness: 0.94,
      metalness: 0.0,
      flatShading: false,
    }),
  );
  // Soft luminous radial glow halo around the Moon (zero hard disc edge!)
  const mHaloCanvas = document.createElement('canvas');
  mHaloCanvas.width = 128;
  mHaloCanvas.height = 128;
  const mhCtx = mHaloCanvas.getContext('2d')!;
  const mhg = mhCtx.createRadialGradient(64, 64, 18, 64, 64, 64);
  mhg.addColorStop(0, 'rgba(255,244,218,0.62)');
  mhg.addColorStop(0.45, 'rgba(205,216,245,0.22)');
  mhg.addColorStop(1, 'rgba(180,200,255,0)');
  mhCtx.fillStyle = mhg;
  mhCtx.fillRect(0, 0, 128, 128);
  const moonHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(mHaloCanvas),
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  moonHalo.scale.setScalar(moonR * 4.2);
  moonMesh.add(moonHalo);
  moonMesh.position.set(110, 46, -125);

  // Swirling translucent ocean wind vortex updraft columns (lift plane & carpet gently when entered!)
  const vortexDirs: Vec3[] = [
    { x: 0.36, y: 0.24, z: 0.90 },
    { x: -0.22, y: 0.34, z: 0.91 },
    { x: 0.62, y: -0.18, z: -0.76 },
    { x: -0.58, y: 0.22, z: -0.78 },
  ].map((v) => {
    const l = Math.hypot(v.x, v.y, v.z);
    return { x: v.x / l, y: v.y / l, z: v.z / l };
  });
  const vortexUniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 0.52 },
    uGameplay: oceanGameplayUniform,
  };
  const vortexMat = new THREE.ShaderMaterial({
    uniforms: vortexUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uGameplay;
      varying vec2 vUv;
      void main() {
        float alpha;
        vec3 col;
        if (uGameplay > 0.5) {
          float y = vUv.y;
          float taper = pow(max(sin(y * 3.14159265), 0.0), 1.35);
          float s1 = abs(fract(vUv.x * 2.0 + y * 2.35 - uTime * 0.17) - 0.5) * 2.0;
          float s2 = abs(fract(vUv.x * 3.0 - y * 1.9 + uTime * 0.12 + 0.37) - 0.5) * 2.0;
          float width = mix(0.08, 0.34, taper);
          float wisp1 = 1.0 - smoothstep(0.0, width, s1);
          float wisp2 = (1.0 - smoothstep(0.0, width * 0.7, s2)) * 0.55;
          float endFade = smoothstep(0.0, 0.26, y) * (1.0 - smoothstep(0.58, 1.0, y));
          float breathe = 0.62 + 0.38 * sin(y * 30.0 - uTime * 1.7 + vUv.x * 12.566);
          float air = 0.55 + 0.45 * sin(vUv.x * 18.85 + y * 8.0 + uTime * 0.6);
          alpha = (wisp1 + wisp2) * endFade * taper * breathe * air * 0.48;
          col = mix(vec3(0.52, 0.88, 1.0), vec3(0.96, 0.99, 1.0), y * 0.8 + taper * 0.2);
        } else {
          float swirl = sin(vUv.y * 28.0 - uTime * 3.8 + vUv.x * 12.566) * 0.5 + 0.5;
          float streak = sin(vUv.x * 37.699 + vUv.y * 12.0 - uTime * 2.4) * 0.5 + 0.5;
          float fade = smoothstep(0.0, 0.2, vUv.y) * smoothstep(1.0, 0.62, vUv.y);
          alpha = (0.35 + swirl * 0.45) * (0.45 + streak * 0.55) * fade * uOpacity;
          col = mix(vec3(0.55, 0.90, 1.0), vec3(0.95, 0.98, 1.0), vUv.y);
        }
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const vortexGroup = new THREE.Group();
  const vortexMeshes: THREE.Mesh[] = [];
  const vortexGeoOld = new THREE.CylinderGeometry(3.8, 0.75, 22, 20, 1, true);
  vortexGeoOld.translate(0, 11, 0);
  const vortexGeoNew = new THREE.CylinderGeometry(3.1, 0.42, 24, 28, 1, true);
  vortexGeoNew.translate(0, 12, 0);
  for (const vd of vortexDirs) {
    const m = new THREE.Mesh(vortexGeoOld, vortexMat);
    orientOnSphere(m, vd, GLOBE_RADIUS + 0.1);
    vortexGroup.add(m);
    vortexMeshes.push(m);
  }

  // Warm floating fireflies / dust motes drifting softly around islands at dusk & night
  const ffCount = 120;
  const ffArr = new Float32Array(ffCount * 3);
  for (let i = 0; i < ffCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const r = GLOBE_RADIUS + 2.2 + Math.random() * 8.5;
    ffArr[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    ffArr[i * 3 + 1] = r * Math.cos(phi);
    ffArr[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const ffGeo = new THREE.BufferGeometry();
  ffGeo.setAttribute('position', new THREE.BufferAttribute(ffArr, 3));
  const ffMat = new THREE.PointsMaterial({
    color: '#ffe89a',
    size: 0.44,
    map: softDotTex,
    alphaTest: 0.01,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const fireflies = new THREE.Points(ffGeo, ffMat);

  // Sleek twin wingtip contrail ribbons trailing softly behind the biplane
  const TRAIL_MAX = 48;
  const TRAIL_LIFE = TRAIL_MAX * 0.045;
  const trailGeo = new THREE.BufferGeometry();
  const trailPos = new Float32Array(TRAIL_MAX * 4 * 3);
  const trailUv = new Float32Array(TRAIL_MAX * 4 * 2);
  const trailIdx = new Uint16Array((TRAIL_MAX - 1) * 12);
  for (let i = 0; i < TRAIL_MAX - 1; i++) {
    const a = i * 4;
    const b = a + 4;
    const o = i * 12;
    trailIdx[o] = a; trailIdx[o + 1] = a + 1; trailIdx[o + 2] = b;
    trailIdx[o + 3] = a + 1; trailIdx[o + 4] = b + 1; trailIdx[o + 5] = b;
    trailIdx[o + 6] = a + 3; trailIdx[o + 7] = a + 2; trailIdx[o + 8] = b + 2;
    trailIdx[o + 9] = a + 3; trailIdx[o + 10] = b + 2; trailIdx[o + 11] = b + 3;
  }
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3).setUsage(THREE.DynamicDrawUsage));
  trailGeo.setAttribute('uv', new THREE.BufferAttribute(trailUv, 2).setUsage(THREE.DynamicDrawUsage));
  trailGeo.setIndex(new THREE.BufferAttribute(trailIdx, 1));
  trailGeo.setDrawRange(0, 0);
  const trailMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color('#e8fcff') } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float edge = smoothstep(0.0, 0.35, vUv.x) * (1.0 - smoothstep(0.65, 1.0, vUv.x));
        float fade = pow(1.0 - vUv.y, 1.4);
        float alpha = edge * fade * 0.55;
        if (alpha < 0.003) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  const trailMesh = new THREE.Mesh(trailGeo, trailMat);
  trailMesh.frustumCulled = false;
  trailMesh.visible = false;
  const trailGroup = new THREE.Group();
  trailGroup.add(trailMesh);
  const trailL = Array.from({ length: TRAIL_MAX }, () => new THREE.Vector3());
  const trailR = Array.from({ length: TRAIL_MAX }, () => new THREE.Vector3());
  const trailT = new Float32Array(TRAIL_MAX);
  const trailWorld = new THREE.Vector3();
  const trailLastPos = new THREE.Vector3();
  const trailTan = new THREE.Vector3();
  const trailRad = new THREE.Vector3();
  const trailSide = new THREE.Vector3();
  let trailCount = 0;
  let trailAccum = 0;
  let trailMode: VehicleMode | undefined;
  let trailHasLast = false;
  const resetTrail = () => {
    trailCount = 0;
    trailAccum = 0;
    trailGeo.setDrawRange(0, 0);
    trailMesh.visible = false;
  };
  const rebuildTrail = () => {
    if (trailCount < 2) {
      trailGeo.setDrawRange(0, 0);
      trailMesh.visible = false;
      return;
    }
    for (let i = 0; i < trailCount; i++) {
      const prev = Math.max(0, i - 1);
      const next = Math.min(trailCount - 1, i + 1);
      const t = i / (trailCount - 1);
      const w = 0.12 * Math.min(1, t / 0.045) * Math.pow(1 - t, 0.9);
      for (let k = 0; k < 2; k++) {
        const p = k === 0 ? trailL[i] : trailR[i];
        const pa = k === 0 ? trailL[prev] : trailR[prev];
        const pb = k === 0 ? trailL[next] : trailR[next];
        trailTan.subVectors(pa, pb);
        trailRad.copy(p).normalize();
        trailSide.crossVectors(trailTan, trailRad);
        if (trailSide.lengthSq() < 1e-8) trailSide.set(1, 0, 0);
        trailSide.normalize().multiplyScalar(w);
        const v = i * 4 + k * 2;
        trailPos[v * 3] = p.x - trailSide.x;
        trailPos[v * 3 + 1] = p.y - trailSide.y;
        trailPos[v * 3 + 2] = p.z - trailSide.z;
        trailPos[v * 3 + 3] = p.x + trailSide.x;
        trailPos[v * 3 + 4] = p.y + trailSide.y;
        trailPos[v * 3 + 5] = p.z + trailSide.z;
        trailUv[v * 2] = 0; trailUv[v * 2 + 1] = t;
        trailUv[v * 2 + 2] = 1; trailUv[v * 2 + 3] = t;
      }
    }
    (trailGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (trailGeo.attributes.uv as THREE.BufferAttribute).needsUpdate = true;
    trailGeo.setDrawRange(0, (trailCount - 1) * 12);
    trailMesh.visible = true;
  };

  // Minecraft "Wakes"-style boat wake: crisp sweeping V-shaped Kelvin wave arms, bow spray foam,
  // diverging ripple chevrons & soft aerated trailing turquoise slipstream wrapped over the ocean sphere.
  const WAKE_ROWS = 76;
  const WAKE_COLS = 6;
  const WAKE_LIFE = 3.4;
  const WAKE_LIFT = 0.068;
  const wakeSamples: Array<{ d: THREE.Vector3; f: THREE.Vector3; t: number }> = [];
  const wakePos = new Float32Array(WAKE_ROWS * WAKE_COLS * 2 * 3);
  const wakeUv = new Float32Array(WAKE_ROWS * WAKE_COLS * 2 * 2);
  const wakeIdx = new Uint16Array((WAKE_ROWS - 1) * (WAKE_COLS - 1) * 12);
  for (let i = 0; i < WAKE_ROWS - 1; i++) {
    for (let arm = 0; arm < 2; arm++) {
      for (let k = 0; k < WAKE_COLS - 1; k++) {
        const a = i * WAKE_COLS * 2 + arm * WAKE_COLS + k;
        const b = a + 1;
        const c = a + WAKE_COLS * 2;
        const d = c + 1;
        const o = (i * 2 + arm) * (WAKE_COLS - 1) * 6 + k * 6;
        wakeIdx[o] = a; wakeIdx[o + 1] = b; wakeIdx[o + 2] = c;
        wakeIdx[o + 3] = b; wakeIdx[o + 4] = d; wakeIdx[o + 5] = c;
      }
    }
  }
  const wakeGeo = new THREE.BufferGeometry();
  wakeGeo.setAttribute('position', new THREE.BufferAttribute(wakePos, 3).setUsage(THREE.DynamicDrawUsage));
  wakeGeo.setAttribute('uv', new THREE.BufferAttribute(wakeUv, 2).setUsage(THREE.DynamicDrawUsage));
  wakeGeo.setIndex(new THREE.BufferAttribute(wakeIdx, 1));
  wakeGeo.setDrawRange(0, 0);
  const wakeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uStrength: { value: 0 },
      uOpacity: { value: 0.96 },
      uColor: { value: new THREE.Color('#f7fdff') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uStrength;
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float a = 0.5;
        float s = 0.0;
        for (int i = 0; i < 3; i++) {
          s += a * vnoise(p);
          p = p * 2.07 + vec2(11.3, 7.1);
          a *= 0.5;
        }
        return s;
      }

      void main() {
        float side = step(0.5, vUv.x);
        float u = fract(vUv.x * 2.0); // 0 = inner wake edge, 1 = outer expanding crest edge
        float v = vUv.y;              // 0 = bow/stern, 1 = oldest tail
        float seed = side * 19.73;

        // Sweeping Kelvin wave ripple chevrons fanning outward (Minecraft Wakes mod look!)
        float wob = (vnoise(vec2(v * 14.0, seed + 2.3)) - 0.5) * 0.28;
        float posU = clamp(u + wob * 0.45, 0.0, 1.0);
        // Primary crisp outer foam crest + trailing parallel secondary ripple ridges
        float outerCrest = exp(-pow((posU - 0.72) / 0.16, 2.0));
        float midRipple = smoothstep(0.32, 0.88, sin((posU * 14.0 - v * 28.0) + wob * 3.0)) * (1.0 - posU * 0.4);
        float fleck = fbm(vec2(v * 30.0 + seed, u * 5.2 + seed * 0.37));
        float foamBody = outerCrest * smoothstep(0.24, 0.68, fleck + outerCrest * 0.45);
        float rippleLines = midRipple * smoothstep(0.05, 0.25, posU) * smoothstep(0.98, 0.62, posU) * 0.62;
        // Frothy bow/stern spray collar fanning softly around the hull with no sharp straight cut edge
        float bowSpray = (1.0 - smoothstep(0.0, 0.22, v)) * (0.4 + 0.6 * outerCrest) * smoothstep(0.18, 0.72, fleck + 0.28);

        float fade = pow(max(0.0, 1.0 - v), 1.42) * smoothstep(0.0, 0.085, v);
        float alpha = clamp(max(foamBody, max(rippleLines, bowSpray)), 0.0, 1.0) * fade * uOpacity * uStrength;
        if (alpha < 0.006) discard;

        // Crisp bright white wave crest over aerated turquoise-cyan wake wash
        vec3 wash = vec3(0.56, 0.90, 0.98);
        vec3 col = mix(wash, uColor, clamp(outerCrest * 0.85 + bowSpray * 0.45, 0.0, 1.0));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const wakeMesh = new THREE.Mesh(wakeGeo, wakeMat);
  wakeMesh.frustumCulled = false;
  wakeMesh.visible = false;
  // Radial ocean height at normalized direction n and time t, lifted so foam always floats above the water.
  const wakeWaveRadius = (n: THREE.Vector3, t: number) =>
    GLOBE_RADIUS +
    0.055 * Math.sin(89 * n.x + 64 * n.z + 1.7 * t) +
    0.032 * Math.sin(113 * n.y - 56 * n.z + 2.1 * t) +
    WAKE_LIFT;
  const wakePoint = new THREE.Vector3();
  const wakeFwd = new THREE.Vector3();
  const wakeD = new THREE.Vector3();
  const wakeF = new THREE.Vector3();
  const wakeR = new THREE.Vector3();
  const wakeV = new THREE.Vector3();
  let wakeMode: VehicleMode | undefined;
  let wakeStrength = 0;

  root.add(
    terrain,
    craftShadow.group,
    ocean.occluder,
    ocean.mesh,
    pines,
    bushes,
    rocks,
    courtyard,
    docks,
    volcanoGroup,
    lhAnchor,
    villageWindows,
    villageLightGroup,
    clouds.group,
    moonMesh,
    vortexGroup,
    fireflies,
    trailGroup,
    wakeMesh,
    glbAnchor,
    routeHolder,
    fxHolder,
  );
  for (const b of balloons) root.add(b.group);

  const windmillBlades: THREE.Object3D[] = [];
  let propeller: THREE.Object3D | null = null;
  let loaded = false;
  const vehicleMeshes: Partial<Record<VehicleMode, THREE.Object3D>> = {};

  const modelsReady = Promise.all([
    loadGlb('./models/biplane.glb'),
    loadGlb('./models/boat.glb'),
    loadGlb('./models/carpet.glb'),
    loadGlb('./models/lighthouse.glb'),
    loadGlb('./models/windmill.glb'),
    loadGlb('./models/house_dome.glb'),
    loadGlb('./models/house_cottage.glb'),
    loadGlb('./models/observatory.glb'),
    loadGlb('./models/pyramid.glb'),
    loadGlb('./models/palm.glb'),
  ])
    .then(([biplane, boat, carpet, lighthouse, windmill, houseDome, houseCottage, observatory, pyramid, palm]) => {
      // 3 hero vehicles facing cleanly down their guiding checkpoint routes
      const planeObj = biplane.scene.clone(true);
      propeller = planeObj.getObjectByName('Propeller') ?? null;
      orientWithForward(planeObj, data.biplaneDir, data.biplaneForward, GLOBE_RADIUS + SIZES.biplaneAltitude);
      glbAnchor.add(planeObj);
      vehicleMeshes.biplane = planeObj;

      const boatObj = boat.scene.clone(true);
      orientWithForward(boatObj, data.boatDir, data.boatForward, GLOBE_RADIUS + SIZES.boatAltitude);
      glbAnchor.add(boatObj);
      vehicleMeshes.boat = boatObj;

      const carpetObj = carpet.scene.clone(true);
      orientWithForward(carpetObj, data.carpetDir, data.carpetForward, GLOBE_RADIUS + SIZES.carpetAltitude);
      glbAnchor.add(carpetObj);
      vehicleMeshes.carpet = carpetObj;

      // 3 Coastal Lighthouses
      for (let i = 0; i < allLighthouseDirs.length; i++) {
        const lhObj = lighthouse.scene.clone(true);
        orientOnSphere(lhObj, allLighthouseDirs[i], lhRadii[i], i * 1.1, 0.15);
        glbAnchor.add(lhObj);
      }

      // Windmills (with spinning Blades sub-object!)
      for (const w of data.windmills) {
        const wm = windmill.scene.clone(true);
        wm.scale.setScalar(w.scale);
        orientOnSphere(wm, w.dir, w.radius, w.yaw, 0.12);
        const blades = wm.getObjectByName('Blades');
        if (blades) windmillBlades.push(blades);
        glbAnchor.add(wm);
      }

      // Observatory
      const ob = observatory.scene.clone(true);
      const obR = sampleSurfaceRadius(data.observatoryDir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
      orientOnSphere(ob, data.observatoryDir, obR, 0.4, 0.18);
      glbAnchor.add(ob);

      // Stepped Pyramid
      const py = pyramid.scene.clone(true);
      const pyR = sampleSurfaceRadius(data.pyramidDir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
      orientOnSphere(py, data.pyramidDir, pyR, 0.2, 0.25);
      glbAnchor.add(py);

      // Punch up Mediterranean cobalt-blue domes so village clusters pop cleanly from orbit
      houseDome.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
          const hex = obj.material.color.getHex();
          if (obj.material.color.b > obj.material.color.r + 0.12 && hex !== 0xffffff) {
            obj.material.color.set('#2878e8');
          }
        }
      });

      // Coastal village cottages (Blender beveled white/blue-dome + terracotta roofs)
      type Placement = { dir: Vec3; radius: number; yaw: number; scale: number; sink: number };

      const palmSwayMaterial = (source: THREE.Material, topY: number): THREE.Material => {
        const mat = source.clone();
        const height = Math.max(topY, 1e-3);
        mat.onBeforeCompile = (shader) => {
          shader.uniforms.foliageClock = foliageClock;
          shader.vertexShader = `uniform float foliageClock;\n${shader.vertexShader}`;
          shader.vertexShader = shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            #ifdef USE_INSTANCING
              vec3 iOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
              float iPhase = dot(iOrigin, vec3(1.7, 2.3, 1.1));
              float hFrac = clamp(position.y / ${height.toFixed(4)}, 0.0, 1.0);
              float bend = hFrac * hFrac;
              float a = sin(foliageClock * 1.15 + iPhase) * 0.060;
              float b = sin(foliageClock * 2.35 + iPhase * 1.7 + position.x * 2.8) * 0.020;
              float c = cos(foliageClock * 0.85 + iPhase * 1.3 + position.z * 2.4) * 0.045;
              transformed.x += (a + b) * bend;
              transformed.z += c * bend;
            #endif`,
          );
        };
        mat.customProgramCacheKey = () => `palm-sway-${height.toFixed(3)}`;
        return mat;
      };

      const instanceModel = (
        source: THREE.Group,
        placements: Placement[],
        palmSway = false,
      ): void => {
        if (placements.length === 0) return;
        source.updateMatrixWorld(true);
        const meshes: THREE.Mesh[] = [];
        source.traverse((obj) => {
          if (obj instanceof THREE.Mesh) meshes.push(obj);
        });
        let topY = 0;
        for (const mesh of meshes) {
          mesh.geometry.computeBoundingBox();
          topY = Math.max(topY, mesh.geometry.boundingBox?.max.y ?? 0);
        }
        const placementMatrix = new THREE.Matrix4();
        for (const mesh of meshes) {
          const material = Array.isArray(mesh.material)
            ? mesh.material.map((m) => (palmSway ? palmSwayMaterial(m, topY) : m.clone()))
            : palmSway
              ? palmSwayMaterial(mesh.material, topY)
              : mesh.material.clone();
          const inst = new THREE.InstancedMesh(mesh.geometry, material, placements.length);
          placements.forEach((p, i) => {
            const dummy = new THREE.Object3D();
            dummy.scale.setScalar(p.scale);
            orientOnSphere(dummy, p.dir, p.radius, p.yaw, p.sink);
            dummy.updateMatrix();
            placementMatrix.multiplyMatrices(dummy.matrix, mesh.matrixWorld);
            inst.setMatrixAt(i, placementMatrix);
          });
          inst.instanceMatrix.needsUpdate = true;
          inst.castShadow = mesh.castShadow;
          inst.receiveShadow = mesh.receiveShadow;
          inst.frustumCulled = false;
          glbAnchor.add(inst);
        }
      };

      const domePlacements: Placement[] = [];
      const cottagePlacements: Placement[] = [];
      for (const v of data.villages) {
        for (const h of v.houses) {
          (h.variant === 0 ? domePlacements : cottagePlacements).push({
            dir: h.dir,
            radius: h.radius,
            yaw: h.yaw,
            scale: h.scale,
            sink: 0.1,
          });
        }
      }
      const houseStartIdx = glbAnchor.children.length;
      instanceModel(houseDome.scene, domePlacements);
      instanceModel(houseCottage.scene, cottagePlacements);
      for (let hi = houseStartIdx; hi < glbAnchor.children.length; hi++) {
        glbAnchor.children[hi].traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const nm = (obj.name || '').toLowerCase();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (!(m instanceof THREE.MeshStandardMaterial)) continue;
            const mn = (m.name || '').toLowerCase();
            const isWindowOrGlow =
              /win|glass|lamp|lantern|glow|light|door/.test(nm) ||
              /win|glass|lamp|lantern|glow|light|door/.test(mn) ||
              m.emissive.getHex() !== 0x000000 ||
              (m.color.r > 0.78 && m.color.g > 0.62 && m.color.b < 0.42);
            if (isWindowOrGlow) {
              m.emissive.set('#ffbe52');
              m.emissiveIntensity = 0.15;
              houseEmissiveMats.push(m);
            }
          }
        });
      }

      // Coastal Blender palms (smooth arched fronds + no floating stone dish)
      const palmPlacements: Placement[] = data.palms.map((p) => ({
        dir: p.dir,
        radius: p.radius,
        yaw: p.yaw,
        scale: p.scale,
        sink: 0.14,
      }));
      instanceModel(palm.scene, palmPlacements, true);

      loaded = true;
      return true;
    })
    .catch((err) => {
      console.error('Failed to load GLB asset:', err);
      return false;
    });

  return {
    root,
    data,
    ocean,
    setRoutesVisible: (visible: boolean) => {
      routeHolder.visible = visible;
    },
    setDayLighting: (dayFactor: number, sunsetAmt: number, nightAmt: number, sunDir?: Vec3) => {
      const darkVis = Math.max(nightAmt, sunsetAmt * 0.92);
      craftShadow.setDayLighting(dayFactor, sunsetAmt, nightAmt);
      clouds.setDayLighting(dayFactor, sunsetAmt, nightAmt, sunDir);
      volcanoRig.setDayLighting(dayFactor, sunsetAmt, nightAmt);
      // Lighthouse cones, snug lantern bulb & PointLights: cleanly OFF in daylight, warm soft beacon at dusk/night!
      const lhShow = darkVis > 0.04;
      lhBeamUniforms.uOpacity.value = lhShow ? darkVis * 0.52 + nightAmt * 0.10 : 0.0;
      lhBulbMat.opacity = lhShow ? darkVis * 0.84 : 0.0;
      for (const bm of lighthouseBeams) bm.visible = lhShow;
      const lhLightInt = sunsetAmt * 14 + nightAmt * 26;
      for (const pl of lhPointLights) pl.intensity = lhLightInt;
      // Brighter warm house window emission + cozy village plaza PointLights at evening & night
      winMat.opacity = Math.min(1, darkVis * 0.92 + nightAmt * 0.22);
      villageWindows.visible = darkVis > 0.08;
      const vLightInt = sunsetAmt * 12 + nightAmt * 26;
      for (const vl of villageLights) vl.intensity = vLightInt;
      const houseEm = sunsetAmt * 1.45 + nightAmt * 2.55;
      for (const hm of houseEmissiveMats) hm.emissiveIntensity = Math.max(0.08, houseEm);
      ffMat.opacity = darkVis * 0.72;
      fireflies.visible = darkVis > 0.08;
      moonMesh.visible = true;
      (moonMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.25 + darkVis * 0.62;
    },
    setWeatherVisuals: (weather: 'clear' | 'breezy' | 'rain' | 'mist') => {
      clouds.setWeather(weather);
      vortexGroup.visible = weather === 'breezy' || weather === 'rain' || weather === 'clear';
      vortexUniforms.uOpacity.value = weather === 'breezy' ? 0.68 : weather === 'rain' ? 0.55 : weather === 'mist' ? 0.28 : 0.22;
    },
    getVortexDirs: () => vortexDirs,
    setCheckpointCleared: (id: number, cleared: boolean) => {
      const obj = builtRoute.checkpointMap.get(id);
      if (obj) obj.visible = !cleared;
      for (const d of builtRoute.dots) {
        if (d.idA === id || d.idB === id) {
          if (cleared) d.mesh.visible = false;
        }
      }
    },
    setRaceStage: (stage: number) => {
      builtRoute.applyRaceStage(stage);
    },
    placeVehicle: (mode: VehicleMode, dir: Vec3, forward: Vec3, altitude: number, bankAngle: number, pitchAngle = 0) => {
      const v = vehicleMeshes[mode];
      if (v) orientWithForward(v, dir, forward, GLOBE_RADIUS + altitude, bankAngle, pitchAngle);
      craftShadow.update(mode, dir, forward, altitude);
    },
    triggerPulse: (dir: Vec3, altitude: number, colorHex: string) => {
      const up = toV3(dir).normalize();
      pulseRing.position.copy(up).multiplyScalar(GLOBE_RADIUS + altitude);
      pulseRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), up);
      pulseMat.color.set(colorHex);
      pulseMat.opacity = 0.9;
      pulseRing.scale.setScalar(1.0);
      pulseRing.visible = true;
      pulseLife = 0.95;
    },
    spawnBurst: (dir: Vec3, altitude: number, colorHex: string) => {
      const up = toV3(dir).normalize();
      const basePos = up.clone().multiplyScalar(GLOBE_RADIUS + altitude);
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      for (let i = 0; i < 12; i++) {
        const mesh = new THREE.Mesh(burstGeo, mat);
        mesh.position.copy(basePos);
        const vel = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
          .normalize()
          .multiplyScalar(4.5 + Math.random() * 5.0)
          .addScaledVector(up, 2.2);
        fxHolder.add(mesh);
        bursts.push({ mesh, vel, age: 0, maxAge: 0.65 + Math.random() * 0.35 });
      }
    },
    updateEffects: (dt: number, elapsed: number, activeMode?: VehicleMode, activeSpeed = 0, windStrength = 0.8) => {
      vortexUniforms.uTime.value = elapsed;
      builtRoute.spiralTime.value = elapsed;
      clouds.update(dt, elapsed, windStrength);
      volcanoRig.update(elapsed, windStrength);
      for (const b of builtRoute.bannerRigs) b.update(elapsed, windStrength);
      oceanGameplayUniform.value = activeMode ? 1 : 0;
      foliageClock.value = elapsed;
      craftShadow.setActive(activeMode);
      for (const m of vortexMeshes) m.geometry = activeMode ? vortexGeoNew : vortexGeoOld;
      builtRoute.groups.rings.visible = !activeMode || activeMode === 'biplane';
      builtRoute.groups.lanterns.visible = !activeMode || activeMode === 'boat';
      builtRoute.groups.wisps.visible = !activeMode || activeMode === 'carpet';
      if (vehicleMeshes.biplane) vehicleMeshes.biplane.visible = !activeMode || activeMode === 'biplane';
      if (vehicleMeshes.boat) vehicleMeshes.boat.visible = !activeMode || activeMode === 'boat';
      if (vehicleMeshes.carpet) vehicleMeshes.carpet.visible = !activeMode || activeMode === 'carpet';
      fireflies.rotation.y = elapsed * 0.03;
      moonMesh.position.set(
        118 * Math.cos(elapsed * 0.015),
        48 + Math.sin(elapsed * 0.018) * 10,
        -122 * Math.sin(elapsed * 0.015) - 45,
      );
      // Sample sleek wingtip contrail ribbons behind the biplane when flying
      const planeObj = vehicleMeshes.biplane;
      if (activeMode !== trailMode) {
        trailMode = activeMode;
        trailHasLast = false;
        resetTrail();
      }
      if (planeObj && activeMode === 'biplane') {
        planeObj.getWorldPosition(trailWorld);
        const jumpSq = trailHasLast ? trailWorld.distanceToSquared(trailLastPos) : 0;
        trailLastPos.copy(trailWorld);
        trailHasLast = true;
        if (jumpSq > 9.0) resetTrail();
        if (activeSpeed > 0.02) {
          trailAccum += dt;
          if (trailAccum >= 0.045) {
            trailAccum %= 0.045;
            if (trailCount === TRAIL_MAX) trailCount--;
            for (let i = trailCount; i > 0; i--) {
              trailL[i].copy(trailL[i - 1]);
              trailR[i].copy(trailR[i - 1]);
              trailT[i] = trailT[i - 1];
            }
            trailL[0].set(-1.05, 0.08, -0.35).applyMatrix4(planeObj.matrixWorld);
            trailR[0].set(1.05, 0.08, -0.35).applyMatrix4(planeObj.matrixWorld);
            root.worldToLocal(trailL[0]);
            root.worldToLocal(trailR[0]);
            trailT[0] = elapsed;
            trailCount++;
          }
        }
        while (trailCount > 0 && elapsed - trailT[trailCount - 1] > TRAIL_LIFE) trailCount--;
        rebuildTrail();
      } else {
        resetTrail();
      }

      // Sample the boat stern and resample the reusable V wake on the moving ocean surface
      const wakeBoat = vehicleMeshes.boat;
      if (activeMode !== wakeMode) {
        wakeMode = activeMode;
        wakeSamples.length = 0;
        wakeStrength = 0;
      }
      const wakeMoving = !!wakeBoat && activeMode === 'boat' && activeSpeed > 0.02;
      if (wakeMoving && wakeBoat) {
        wakeBoat.updateWorldMatrix(true, false);
        // Anchor wake forward under the boat bow/midship so V-arms peel cleanly off both sides of the hull!
        wakePoint.set(0, 0.04, 0.22).applyMatrix4(wakeBoat.matrixWorld);
        root.worldToLocal(wakePoint).normalize();
        wakeFwd.set(0, 0, 1).transformDirection(wakeBoat.matrixWorld);
        if (wakeSamples.length === 0 || elapsed - wakeSamples[0].t >= 0.04 || elapsed < wakeSamples[0].t) {
          wakeSamples.unshift({ d: wakePoint.clone(), f: wakeFwd.clone(), t: elapsed });
          if (wakeSamples.length > 78) wakeSamples.pop();
        } else {
          wakeSamples[0].d.copy(wakePoint);
          wakeSamples[0].f.copy(wakeFwd);
        }
      }
      while (wakeSamples.length > 0 && elapsed - wakeSamples[wakeSamples.length - 1].t > WAKE_LIFE) wakeSamples.pop();
      const wakeTarget = wakeMoving ? Math.min(1, activeSpeed / 0.06) : 0;
      wakeStrength += (wakeTarget - wakeStrength) * Math.min(1, dt * (wakeMoving ? 9 : 8));
      if (!wakeMoving && wakeStrength < 0.02) {
        wakeStrength = 0;
        wakeSamples.length = 0;
      }
      if (wakeStrength > 0.01 && wakeSamples.length >= 2) {
        const wakeCount = wakeSamples.length;
        const wakeStride = WAKE_COLS * 2;
        for (let i = 0; i < WAKE_ROWS; i++) {
          const s = wakeSamples[Math.min(i, wakeCount - 1)];
          const ageT = Math.max(0, elapsed - s.t);
          const a = Math.min(1, ageT / WAKE_LIFE);
          wakeD.copy(s.d).normalize();
          wakeF.copy(s.f);
          wakeF.addScaledVector(wakeD, -wakeF.dot(wakeD));
          if (wakeF.lengthSq() < 1e-8) wakeF.set(wakeD.z, wakeD.x, wakeD.y);
          wakeF.normalize();
          wakeR.crossVectors(wakeD, wakeF).normalize();
          // Wide Kelvin V-angle fanning broadly outward with trailing multi-ripple wave width
          const lat = 0.009 + 0.056 * ageT + 0.007 * ageT * ageT;
          const halfW = (0.011 + 0.022 * a) * Math.pow(1 - a, 0.42) + 0.0014;
          for (let arm = 0; arm < 2; arm++) {
            const sgn = arm === 0 ? 1 : -1;
            for (let k = 0; k < WAKE_COLS; k++) {
              const kf = k / (WAKE_COLS - 1);
              wakeV.copy(wakeD).addScaledVector(wakeR, sgn * (lat + (kf - 0.5) * 2 * halfW)).normalize();
              const r = wakeWaveRadius(wakeV, elapsed);
              const vi = i * wakeStride + arm * WAKE_COLS + k;
              wakePos[vi * 3] = wakeV.x * r;
              wakePos[vi * 3 + 1] = wakeV.y * r;
              wakePos[vi * 3 + 2] = wakeV.z * r;
              // kf=0 inner slipstream -> kf=1 outer Kelvin wave crest (symmetric both sides!)
              wakeUv[vi * 2] = arm * 0.5 + kf * 0.499;
              wakeUv[vi * 2 + 1] = a;
            }
          }
        }
        (wakeGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        (wakeGeo.attributes.uv as THREE.BufferAttribute).needsUpdate = true;
        wakeGeo.setDrawRange(0, wakeIdx.length);
        wakeMat.uniforms.uStrength.value = wakeStrength;
        wakeMesh.visible = true;
      } else {
        wakeGeo.setDrawRange(0, 0);
        wakeMesh.visible = false;
      }

      // Gentle float & spin on active wisps and lanterns so route markers feel alive!
      builtRoute.checkpointMap.forEach((obj) => {
        if (!obj.visible) return;
        const ud = obj.userData;
        if (ud.kind === 'lantern') {
          const n = ud.n as THREE.Vector3;
          const s1 = Math.sin(89 * n.x + 64 * n.z + 1.7 * elapsed);
          const s2 = Math.sin(113 * n.y - 56 * n.z + 2.1 * elapsed);
          const h = 0.055 * s1 + 0.032 * s2;
          const phase = ud.phase as number;
          obj.position.copy(ud.basePos as THREE.Vector3).addScaledVector(n, h);
          (ud.tmpE as THREE.Euler).set(
            0.09 * s2 + 0.05 * s1,
            0.1 * Math.sin(elapsed * 0.6 + phase),
            0.085 * s1 - 0.045 * s2,
          );
          (ud.tmpQ as THREE.Quaternion).setFromEuler(ud.tmpE as THREE.Euler);
          obj.quaternion.copy(ud.baseQuat as THREE.Quaternion).multiply(ud.tmpQ as THREE.Quaternion);
          const rs = 1 + 1.5 * h + 0.07 * Math.sin(elapsed * 2.3 + phase);
          (ud.reflection as THREE.Mesh).scale.set(rs, rs, 1);
        } else if (ud.kind === 'wisp') {
          const t = elapsed;
          const n = ud.n as THREE.Vector3;
          const phase = ud.phase as number;
          const gust = 0.12 * Math.sin(t * 0.85 + phase) + 0.05 * Math.sin(t * 1.9 + phase * 2.3);
          const cross = 0.075 * Math.sin(t * 0.65 + phase * 1.7 + 1.1);
          const lift = 0.055 * Math.sin(t * 1.15 + phase * 0.7);
          const offset = (ud.tmpV as THREE.Vector3)
            .copy(ud.wind as THREE.Vector3)
            .multiplyScalar(gust)
            .addScaledVector(ud.cross as THREE.Vector3, cross)
            .addScaledVector(n, lift);
          obj.position.copy(ud.basePos as THREE.Vector3).add(offset);
          (ud.spin as THREE.Group).rotation.set(
            0.12 * Math.sin(t * 0.9 + phase * 1.4),
            t * 0.55 + phase,
            0.1 * Math.cos(t * 0.75 + phase),
          );
          const sh = 1 + 0.12 * Math.sin(t * 2.2 + phase) + 0.05 * Math.sin(t * 3.7 + phase * 2.0);
          (ud.core as THREE.Mesh).scale.set(1.1 * sh, 0.75 * sh, 1.1 * sh);
          const sparks = ud.sparks as { mesh: THREE.Mesh; r: number; speed: number; phase: number; tilt: number }[];
          for (const sp of sparks) {
            const a = t * sp.speed + sp.phase;
            sp.mesh.position.set(Math.cos(a) * sp.r, Math.sin(a * 1.3 + sp.phase) * sp.tilt, Math.sin(a) * sp.r);
          }
        }
      });
      if (pulseLife > 0) {
        pulseLife = Math.max(0, pulseLife - dt);
        const t = 1 - pulseLife / 0.95;
        pulseRing.scale.setScalar(1.0 + t * 18.0);
        pulseMat.opacity = Math.max(0, (1 - t) * 0.85);
        if (pulseLife <= 0) pulseRing.visible = false;
      }
      for (let i = bursts.length - 1; i >= 0; i--) {
        const p = bursts[i];
        p.age += dt;
        if (p.age >= p.maxAge) {
          fxHolder.remove(p.mesh);
          bursts.splice(i, 1);
          continue;
        }
        p.mesh.position.addScaledVector(p.vel, dt);
        p.vel.multiplyScalar(0.94);
        const s = 1 - p.age / p.maxAge;
        p.mesh.scale.setScalar(Math.max(0.05, s * 1.15));
      }
    },
    windmillBlades,
    balloons,
    lighthouseBeam,
    lighthouseBeams,
    volcanoSparks,
    get propeller() {
      return propeller;
    },
    setRoute(route: CheckpointRoute) {
      while (routeHolder.children.length > 0) {
        routeHolder.remove(routeHolder.children[0]);
      }
      builtRoute = buildRouteGroup(route);
      routeHolder.add(builtRoute.group);
    },
    modelsReady,
    isModelsLoaded: () => loaded,
    dispose() {
      if (terrain.userData.groundMap instanceof THREE.Texture) {
        terrain.userData.groundMap.dispose();
      }
      clouds.dispose();
      volcanoRig.dispose();
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) m.dispose();
        }
      });
      craftShadow.dispose();
    },
  };
}
