import * as THREE from 'three';
import { angularDistance, createRng, randomSphereDir, type Vec3 } from '../core/sphere.ts';
import { GLOBE_RADIUS } from './ratios.ts';

export interface CloudSystem {
  group: THREE.Group;
  update(dt: number, elapsed: number, windStrength: number): void;
  setDayLighting(dayFactor: number, sunsetAmt: number, nightAmt: number, sunDir?: Vec3): void;
  setWeather(weather: 'clear' | 'breezy' | 'rain' | 'mist'): void;
  dispose(): void;
}

interface CloudEntry {
  holder: THREE.Group;
  visual: THREE.Mesh;
  baseDir: THREE.Vector3;
  axis: THREE.Vector3;
  altitude: number;
  speed: number;
  bobPhase: number;
  yaw: number;
  isStormExtra: boolean;
  isClearVisible: boolean;
}

interface PuffSpec {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

/**
 * Generates plump, cohesive, storybook cumulus cloud clusters (Pixar / cozy diorama style).
 * Uses smooth SphereGeometry puffs with radial-dome blended normals so overlapping spheres
 * shade cleanly as ONE fluffy, sunlit marshmallow mass — zero harsh low-poly rock facets and
 * zero flat pancake slivers on the horizon.
 */
function buildSculptedCloudGeometry(seed: number, archetype: 0 | 1 | 2 | 3): THREE.BufferGeometry {
  const rng = createRng(seed);
  const puffs: PuffSpec[] = [];

  if (archetype === 0) {
    // Classic hero cumulus: tall plump central crown, wide cozy shoulders, smooth broad bottom shelf
    puffs.push({ x: -0.08, y: 0.42, z: 0.0, rx: 1.18, ry: 0.78, rz: 0.98 });
    puffs.push({ x: 1.05, y: 0.22, z: 0.14, rx: 1.02, ry: 0.62, rz: 0.88 });
    puffs.push({ x: -1.16, y: 0.18, z: -0.10, rx: 0.98, ry: 0.58, rz: 0.84 });
    puffs.push({ x: 1.88, y: 0.02, z: -0.04, rx: 0.74, ry: 0.40, rz: 0.68 });
    puffs.push({ x: -1.94, y: 0.00, z: 0.08, rx: 0.70, ry: 0.38, rz: 0.64 });
    puffs.push({ x: 0.20, y: 0.14, z: -0.64, rx: 0.88, ry: 0.52, rz: 0.76 });
    puffs.push({ x: -0.24, y: 0.12, z: 0.62, rx: 0.84, ry: 0.50, rz: 0.72 });
  } else if (archetype === 1) {
    // Cozy puffy drifting bank (wide horizontal ribbon, soft full top)
    puffs.push({ x: -0.96, y: 0.20, z: 0.06, rx: 1.04, ry: 0.56, rz: 0.86 });
    puffs.push({ x: 0.06, y: 0.34, z: -0.06, rx: 1.24, ry: 0.68, rz: 0.96 });
    puffs.push({ x: 1.14, y: 0.16, z: 0.08, rx: 1.00, ry: 0.54, rz: 0.82 });
    puffs.push({ x: 1.98, y: -0.02, z: -0.04, rx: 0.70, ry: 0.38, rz: 0.62 });
    puffs.push({ x: -1.88, y: -0.02, z: -0.06, rx: 0.68, ry: 0.36, rz: 0.60 });
    puffs.push({ x: 0.14, y: 0.10, z: 0.56, rx: 0.80, ry: 0.44, rz: 0.68 });
  } else if (archetype === 2) {
    // Twin-domed cotton-ball cumulus
    puffs.push({ x: -0.62, y: 0.36, z: 0.04, rx: 1.06, ry: 0.70, rz: 0.92 });
    puffs.push({ x: 0.62, y: 0.28, z: -0.08, rx: 1.00, ry: 0.64, rz: 0.88 });
    puffs.push({ x: 1.44, y: 0.04, z: 0.14, rx: 0.78, ry: 0.46, rz: 0.70 });
    puffs.push({ x: -1.42, y: 0.04, z: -0.10, rx: 0.74, ry: 0.44, rz: 0.68 });
    puffs.push({ x: 0.0, y: 0.12, z: 0.56, rx: 0.86, ry: 0.48, rz: 0.72 });
    puffs.push({ x: 0.02, y: 0.10, z: -0.54, rx: 0.84, ry: 0.46, rz: 0.70 });
  } else {
    // Soft broad stratocumulus rain/mist bank
    puffs.push({ x: 0.0, y: 0.22, z: 0.0, rx: 1.44, ry: 0.58, rz: 1.08 });
    puffs.push({ x: 1.28, y: 0.10, z: 0.20, rx: 1.12, ry: 0.46, rz: 0.92 });
    puffs.push({ x: -1.30, y: 0.12, z: -0.18, rx: 1.14, ry: 0.48, rz: 0.94 });
    puffs.push({ x: 0.46, y: 0.32, z: -0.46, rx: 0.94, ry: 0.54, rz: 0.82 });
    puffs.push({ x: -0.50, y: 0.28, z: 0.46, rx: 0.92, ry: 0.52, rz: 0.80 });
    puffs.push({ x: 2.04, y: -0.02, z: -0.04, rx: 0.74, ry: 0.38, rz: 0.66 });
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const heights: number[] = [];

  const domeCenter = new THREE.Vector3(0, -0.42, 0);
  const tmpP = new THREE.Vector3();
  const localN = new THREE.Vector3();
  const domeN = new THREE.Vector3();

  let minY = Infinity;
  let maxY = -Infinity;

  for (const p of puffs) {
    const jx = (rng() - 0.5) * 0.09;
    const jy = (rng() - 0.5) * 0.06;
    const jz = (rng() - 0.5) * 0.09;

    const raw = new THREE.SphereGeometry(1, 16, 12);
    const g = raw.index ? raw.toNonIndexed() : raw;
    const pos = g.getAttribute('position');
    const norm = g.getAttribute('normal');

    for (let i = 0; i < pos.count; i++) {
      const sx = pos.getX(i);
      const sy = pos.getY(i);
      const sz = pos.getZ(i);

      // Classic flat-bottomed fluffy cumulus cushion
      let yScaled = sy * p.ry;
      if (yScaled < -0.14 * p.ry) {
        const excess = yScaled + 0.14 * p.ry;
        yScaled = -0.14 * p.ry + Math.tanh(excess / (p.ry * 0.42)) * p.ry * 0.16;
      }

      // Subtle organic billow wobble so spheres feel naturally sculpted
      const bump = 1.0 + 0.05 * Math.sin(sx * 2.9 + sz * 2.5 + seed) * Math.cos(sy * 2.7 - sx * 1.9);
      tmpP.set(
        sx * p.rx * bump + p.x + jx,
        yScaled * bump + p.y + jy,
        sz * p.rz * bump + p.z + jz,
      );
      positions.push(tmpP.x, tmpP.y, tmpP.z);

      if (tmpP.y < minY) minY = tmpP.y;
      if (tmpP.y > maxY) maxY = tmpP.y;

      // Blend each puff's normal strongly toward the overall cluster dome normal
      // -> removes dark overlapping sphere creases so the whole cloud reads like one seamless cotton puff!
      localN.set(norm.getX(i) / p.rx, norm.getY(i) / p.ry, norm.getZ(i) / p.rz).normalize();
      domeN.copy(tmpP).sub(domeCenter);
      domeN.y *= 1.15;
      domeN.normalize();
      localN.lerp(domeN, 0.72).normalize();
      normals.push(localN.x, localN.y, localN.z);

      heights.push(tmpP.y);
    }
    raw.dispose();
    if (g !== raw) g.dispose();
  }

  const spanY = Math.max(0.01, maxY - minY);
  const heightArr = new Float32Array(heights.length);
  for (let i = 0; i < heights.length; i++) {
    heightArr[i] = Math.max(0, Math.min(1, (heights[i] - minY) / spanY));
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('aHeight', new THREE.BufferAttribute(heightArr, 1));
  return geo;
}

/**
 * Dreamy, plump, cotton-soft cumulus clouds orbiting the globe (menu & gameplay).
 * Opaque depth-written custom ShaderMaterial eliminates internal overlapping puff ghosts while
 * delivering silky wrapped sunlight, pastel day/sunset/night/rain/mist palettes, and warm backlit
 * silver/gold rim glow aligned 100% with the live sun arc.
 */
export function createCloudSystem(seed = 42): CloudSystem {
  const group = new THREE.Group();
  const rng = createRng(seed + 101);
  const geos = [
    buildSculptedCloudGeometry(seed + 11, 0),
    buildSculptedCloudGeometry(seed + 23, 1),
    buildSculptedCloudGeometry(seed + 37, 2),
    buildSculptedCloudGeometry(seed + 53, 3),
  ];

  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.52).normalize() },
    uTopColor: { value: new THREE.Color('#ffffff') },
    uMidColor: { value: new THREE.Color('#f0f7ff') },
    uBottomColor: { value: new THREE.Color('#b6d7f5') },
    uRimColor: { value: new THREE.Color('#fffbe8') },
    uRimStrength: { value: 0.48 },
    uMistFade: { value: 1.0 },
  };

  // Opaque depth-written stylized cloud shader -> crisp solid plush volume, ZERO ghost overlap!
  const cloudMat = new THREE.ShaderMaterial({
    uniforms,
    transparent: false,
    depthWrite: true,
    vertexShader: /* glsl */ `
      attribute float aHeight;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;
      varying float vHeight;

      void main() {
        vHeight = aHeight;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uBottomColor;
      uniform vec3 uRimColor;
      uniform float uRimStrength;
      uniform float uMistFade;

      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;
      varying float vHeight;

      void main() {
        vec3 n = normalize(vNormalW);
        vec3 v = normalize(vViewDir);
        vec3 l = normalize(uSunDir);

        // Silky wrapped diffuse lighting (soft Pixar cotton falloff — never turns muddy charcoal!)
        float ndl = dot(n, l);
        float wrap = smoothstep(-0.78, 0.92, ndl);
        float shade = clamp(mix(vHeight, wrap, 0.62), 0.0, 1.0);

        vec3 col = shade < 0.48
          ? mix(uBottomColor, uMidColor, shade / 0.48)
          : mix(uMidColor, uTopColor, (shade - 0.48) / 0.52);

        // Subtle luminous internal bounce so undersides stay dreamy & airy
        float bellyBounce = (1.0 - vHeight) * 0.08;
        col += uMidColor * bellyBounce;

        // Soft animated sunlit shimmer across puff crowns
        float shimmer = sin(vWorldPos.x * 0.16 + vWorldPos.z * 0.14 + uTime * 0.28) * 0.5 + 0.5;
        col += uTopColor * shimmer * 0.045 * vHeight;

        // Glowing sunlit Fresnel rim ("silver/gold lining" aligned with the sun!)
        float ndv = clamp(dot(n, v), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 2.35);
        float backLight = pow(max(dot(v, -l), 0.0), 1.8);
        float sunMask = smoothstep(-0.35, 0.72, ndl * 0.55 + backLight * 0.85);
        col += uRimColor * fresnel * (0.30 + 0.70 * sunMask) * uRimStrength;

        // Soft misty air perspective blend in Mist weather
        col = mix(vec3(0.84, 0.90, 0.96), col, uMistFade);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  // Super lightweight shadow-only capsule proxy so directional shadow rig stays fast
  const proxyGeo = new THREE.SphereGeometry(1, 8, 5);
  proxyGeo.scale(1.55, 0.45, 0.92);
  proxyGeo.translate(0, 0.14, 0);
  const proxyMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
  });

  const clouds: CloudEntry[] = [];
  const totalCount = 32;
  const baseCount = 22;
  const clearCount = 13;
  const upY = new THREE.Vector3(0, 1, 0);
  const spinQ = new THREE.Quaternion();

  // Luminous storybook palettes (ZERO muddy brown/salmon clay!)
  const dayTop = new THREE.Color('#ffffff');
  const dayMid = new THREE.Color('#f1f8ff');
  const dayBot = new THREE.Color('#c8e4fb');
  const dayRim = new THREE.Color('#fffbe8');

  const sunsetTop = new THREE.Color('#fff1da');
  const sunsetMid = new THREE.Color('#ffc4d4');
  const sunsetBot = new THREE.Color('#a478c4');
  const sunsetRim = new THREE.Color('#ffd38a');

  const nightTop = new THREE.Color('#c2daff');
  const nightMid = new THREE.Color('#6f8ac9');
  const nightBot = new THREE.Color('#344880');
  const nightRim = new THREE.Color('#7cf0e0');

  const rainTop = new THREE.Color('#dce6f2');
  const rainMid = new THREE.Color('#a6b8d2');
  const rainBot = new THREE.Color('#6c80a2');
  const rainRim = new THREE.Color('#e6f2ff');

  const mistTop = new THREE.Color('#f5f9fe');
  const mistMid = new THREE.Color('#dde9f5');
  const mistBot = new THREE.Color('#b5cae0');
  const mistRim = new THREE.Color('#ffffff');

  const tmpTop = new THREE.Color();
  const tmpMid = new THREE.Color();
  const tmpBot = new THREE.Color();
  const tmpRim = new THREE.Color();

  let currentWeather: 'clear' | 'breezy' | 'rain' | 'mist' = 'breezy';
  let currentDay = 1;
  let currentSunset = 0;
  let currentNight = 0;

  const syncMaterial = () => {
    const dW = Math.max(0, (currentDay - 0.42) / 0.58);
    const sW = currentSunset;
    const nW = currentNight;
    const sum = Math.max(0.001, dW + sW + nW);
    const nd = dW / sum;
    const ns = sW / sum;
    const nn = nW / sum;

    tmpTop.setRGB(
      dayTop.r * nd + sunsetTop.r * ns + nightTop.r * nn,
      dayTop.g * nd + sunsetTop.g * ns + nightTop.g * nn,
      dayTop.b * nd + sunsetTop.b * ns + nightTop.b * nn,
    );
    tmpMid.setRGB(
      dayMid.r * nd + sunsetMid.r * ns + nightMid.r * nn,
      dayMid.g * nd + sunsetMid.g * ns + nightMid.g * nn,
      dayMid.b * nd + sunsetMid.b * ns + nightMid.b * nn,
    );
    tmpBot.setRGB(
      dayBot.r * nd + sunsetBot.r * ns + nightBot.r * nn,
      dayBot.g * nd + sunsetBot.g * ns + nightBot.g * nn,
      dayBot.b * nd + sunsetBot.b * ns + nightBot.b * nn,
    );
    tmpRim.setRGB(
      dayRim.r * nd + sunsetRim.r * ns + nightRim.r * nn,
      dayRim.g * nd + sunsetRim.g * ns + nightRim.g * nn,
      dayRim.b * nd + sunsetRim.b * ns + nightRim.b * nn,
    );

    if (currentWeather === 'rain') {
      tmpTop.lerp(rainTop, 0.58);
      tmpMid.lerp(rainMid, 0.60);
      tmpBot.lerp(rainBot, 0.62);
      tmpRim.lerp(rainRim, 0.42);
      uniforms.uRimStrength.value = 0.34 + currentSunset * 0.25;
      uniforms.uMistFade.value = 0.92;
    } else if (currentWeather === 'mist') {
      tmpTop.lerp(mistTop, 0.62);
      tmpMid.lerp(mistMid, 0.62);
      tmpBot.lerp(mistBot, 0.56);
      tmpRim.lerp(mistRim, 0.52);
      uniforms.uRimStrength.value = 0.38;
      uniforms.uMistFade.value = 0.72;
    } else if (currentWeather === 'clear') {
      uniforms.uRimStrength.value = 0.58;
      uniforms.uMistFade.value = 1.0;
    } else {
      uniforms.uRimStrength.value = 0.50 + currentSunset * 0.28;
      uniforms.uMistFade.value = 1.0;
    }

    uniforms.uTopColor.value.copy(tmpTop);
    uniforms.uMidColor.value.copy(tmpMid);
    uniforms.uBottomColor.value.copy(tmpBot);
    uniforms.uRimColor.value.copy(tmpRim);
  };

  // Sample well-separated cloud directions keeping the center title logo crisp & readable at boot
  const placedDirs: Vec3[] = [];
  const heroDir: Vec3 = { x: 0, y: 0.08, z: 0.9968 };

  for (let i = 0; i < totalCount; i++) {
    let rawDir: Vec3 = randomSphereDir(rng);
    let bestDir = rawDir;
    let bestMinDist = -1;
    for (let attempt = 0; attempt < 120; attempt++) {
      const cand = randomSphereDir(rng);
      if (i < baseCount && angularDistance(cand, heroDir) < 0.54) continue;
      let minD = Infinity;
      for (const p of placedDirs) {
        const d = angularDistance(cand, p);
        if (d < minD) minD = d;
      }
      if (minD >= 0.42) {
        bestDir = cand;
        break;
      }
      if (minD > bestMinDist) {
        bestMinDist = minD;
        bestDir = cand;
      }
    }
    rawDir = bestDir;
    placedDirs.push(rawDir);

    const baseDir = new THREE.Vector3(rawDir.x, rawDir.y, rawDir.z).normalize();
    const ref = Math.abs(baseDir.y) < 0.85 ? upY : new THREE.Vector3(1, 0, 0);
    const axis = new THREE.Vector3().crossVectors(baseDir, ref).normalize();
    axis.applyAxisAngle(baseDir, (rng() - 0.5) * 0.9);

    const archIdx = i >= baseCount ? (rng() < 0.6 ? 3 : i % 3) : i % 3;
    const holder = new THREE.Group();

    const visual = new THREE.Mesh(geos[archIdx], cloudMat);
    const proxy = new THREE.Mesh(proxyGeo, proxyMat);
    proxy.userData.isCloud = true;
    proxy.castShadow = true;
    proxy.receiveShadow = false;
    holder.add(visual, proxy);

    // Plump balanced proportions — cozy puffy volume on both title horizon & close-up flight!
    const altitude = GLOBE_RADIUS + 14.5 + rng() * 10.5;
    const baseScale = archIdx === 3 ? 2.15 + rng() * 0.95 : 1.75 + rng() * 0.88;
    const stretchX = baseScale * (1.06 + rng() * 0.24);
    const stretchY = baseScale * (0.94 + rng() * 0.18);
    const stretchZ = baseScale * (0.96 + rng() * 0.18);
    holder.scale.set(stretchX, stretchY, stretchZ);

    const yaw = rng() * Math.PI * 2;
    holder.position.copy(baseDir).multiplyScalar(altitude);
    holder.quaternion.setFromUnitVectors(upY, baseDir);
    holder.rotateY(yaw);

    const isStormExtra = i >= baseCount;
    const isClearVisible = i < clearCount;
    holder.visible = !isStormExtra;
    group.add(holder);

    clouds.push({
      holder,
      visual,
      baseDir,
      axis,
      altitude,
      speed: 0.011 + rng() * 0.016,
      bobPhase: rng() * Math.PI * 2,
      yaw,
      isStormExtra,
      isClearVisible,
    });
  }

  return {
    group,
    update(dt: number, elapsed: number, windStrength: number) {
      uniforms.uTime.value = elapsed;
      const rate = 0.55 + windStrength * 1.1;
      for (let i = 0; i < clouds.length; i++) {
        const c = clouds[i];
        if (!c.holder.visible) continue;
        spinQ.setFromAxisAngle(c.axis, c.speed * rate * dt);
        c.baseDir.applyQuaternion(spinQ).normalize();
        const bob = Math.sin(elapsed * 0.38 + c.bobPhase) * 0.38;
        const altOffset = currentWeather === 'mist' ? -2.6 : currentWeather === 'rain' ? -1.4 : 0;
        c.holder.position.copy(c.baseDir).multiplyScalar(c.altitude + altOffset + bob);
        c.holder.quaternion.setFromUnitVectors(upY, c.baseDir);
        c.holder.rotateY(c.yaw);
      }
    },
    setDayLighting(dayFactor: number, sunsetAmt: number, nightAmt: number, sunDir?: Vec3) {
      currentDay = dayFactor;
      currentSunset = sunsetAmt;
      currentNight = nightAmt;
      if (sunDir) {
        uniforms.uSunDir.value.set(sunDir.x, sunDir.y, sunDir.z).normalize();
      }
      syncMaterial();
    },
    setWeather(weather: 'clear' | 'breezy' | 'rain' | 'mist') {
      currentWeather = weather;
      const showExtras = weather === 'rain' || weather === 'mist';
      for (let i = 0; i < clouds.length; i++) {
        const c = clouds[i];
        if (weather === 'clear') {
          c.holder.visible = c.isClearVisible;
        } else if (showExtras) {
          c.holder.visible = true;
        } else {
          c.holder.visible = !c.isStormExtra;
        }
      }
      syncMaterial();
    },
    dispose() {
      for (const g of geos) g.dispose();
      proxyGeo.dispose();
      cloudMat.dispose();
      proxyMat.dispose();
    },
  };
}
