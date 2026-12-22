import * as THREE from 'three';
import { createRng } from '../core/sphere.ts';

export interface SkyDomeRig {
  group: THREE.Group;
  update(params: {
    elapsed: number;
    dayFactor: number;
    sunsetAmt: number;
    nightAmt: number;
    localSunDir: THREE.Vector3;
    weather: 'clear' | 'breezy' | 'rain' | 'mist';
  }): void;
  dispose(): void;
}

const SKY_RADIUS = 420;
const STAR_RADIUS = 398;

/**
 * Full 3D celestial sky dome attached to `worldPivot` so stars, Milky Way, sun glow,
 * and towering aurora curtains stay FIXED in 3D space and rotate naturally as you fly,
 * turn, or orbit the globe (never a static 2D wallpaper!):
 * - Real-time atmospheric sky gradient synced with sun direction, day/evening/night & weather
 * - Visible glowing 3D sun disk & Mie scatter halo aligned exactly to directional shadow light
 * - ~2,600 fixed 3D spectral stars + dense Milky Way dust band with soft twinkling circular sprites
 * - Multi-layered 3D folding aurora borealis curtains modeled after real photography:
 *   electric pink/magenta nitrogen lower border, luminous emerald-green oxygen core,
 *   vertical magnetic-field rays, and fading high-altitude violet/crimson top fringe.
 */
export function createSkyDome(seed = 7): SkyDomeRig {
  const group = new THREE.Group();
  const rng = createRng(seed + 777);

  // ------------------------------------------------------------------
  // 1. 3D Atmospheric Sky Shell (BackSide sphere, no fog, depthWrite false)
  // ------------------------------------------------------------------
  const skyUniforms = {
    uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.5).normalize() },
    uDay: { value: 1.0 },
    uSunset: { value: 0.0 },
    uNight: { value: 0.0 },
    uRain: { value: 0.0 },
    uMist: { value: 0.0 },
    uTime: { value: 0.0 },
  };

  const skyGeo = new THREE.SphereGeometry(SKY_RADIUS, 48, 32);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uDay;
      uniform float uSunset;
      uniform float uNight;
      uniform float uRain;
      uniform float uMist;
      uniform float uTime;
      varying vec3 vDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        vec3 dir = normalize(vDir);
        vec3 sunDir = normalize(uSunDir);
        float elev = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
        float sunAlign = max(dot(dir, sunDir), 0.0);

        // Smooth C1 time-of-day atmospheric gradients
        float tN = clamp(1.0 - uDay * 2.0, 0.0, 1.0);
        float tD = clamp((uDay - 0.5) * 2.0, 0.0, 1.0);
        float wNight = tN * tN * (3.0 - 2.0 * tN);
        float wDay = tD * tD * (3.0 - 2.0 * tD);
        float wSunset = max(0.0, 1.0 - wNight - wDay);

        // Deep starry indigo-navy night -> rich crimson-violet-peach evening -> crisp azure morning day
        vec3 nightLow = vec3(0.055, 0.075, 0.21);
        vec3 nightMid = vec3(0.025, 0.036, 0.125);
        vec3 nightTop = vec3(0.012, 0.018, 0.068);

        vec3 sunsetLow = vec3(0.96, 0.44, 0.30);
        vec3 sunsetMid = vec3(0.46, 0.16, 0.38);
        vec3 sunsetTop = vec3(0.11, 0.08, 0.28);

        vec3 dayLow = vec3(0.58, 0.90, 0.96);
        vec3 dayMid = vec3(0.14, 0.56, 0.88);
        vec3 dayTop = vec3(0.045, 0.26, 0.64);

        vec3 lowCol = nightLow * wNight + sunsetLow * wSunset + dayLow * wDay;
        vec3 midCol = nightMid * wNight + sunsetMid * wSunset + dayMid * wDay;
        vec3 topCol = nightTop * wNight + sunsetTop * wSunset + dayTop * wDay;

        float bandA = smoothstep(0.18, 0.58, elev);
        float bandB = smoothstep(0.52, 0.96, elev);
        vec3 col = mix(lowCol, midCol, bandA);
        col = mix(col, topCol, bandB);

        // Soft 3D tilted Milky Way dust & nebula glow (visible at night & fades into twilight)
        if (wNight > 0.01 || wSunset > 0.1) {
          float mwAxis = dot(dir, normalize(vec3(0.42, 0.58, -0.69)));
          float mwBand = exp(-mwAxis * mwAxis * 16.0);
          float mwN1 = noise2(vec2(dir.x * 5.2 + dir.z * 3.1, dir.y * 5.6 - dir.x * 2.4));
          float mwN2 = noise2(vec2(dir.z * 9.5 - dir.y * 4.2, dir.x * 8.4 + dir.z * 3.7));
          float dustRift = smoothstep(0.32, 0.78, mwN1 * 0.6 + mwN2 * 0.45);
          vec3 mwColor = mix(vec3(0.14, 0.22, 0.48), vec3(0.38, 0.26, 0.58), mwN2);
          float mwVis = (wNight * 0.95 + wSunset * 0.18) * (1.0 - uRain * 0.75);
          col += mwColor * mwBand * dustRift * mwVis * 0.52;

          // Subtle diffuse polar aurora skyglow behind the 3D curtains
          float polarGlow = exp(-pow(abs(dir.y - 0.36), 2.0) * 8.5);
          float waveGlow = 0.5 + 0.5 * sin(atan(dir.z, dir.x) * 3.0 + uTime * 0.12 + mwN1 * 3.0);
          col += vec3(0.06, 0.28, 0.22) * polarGlow * waveGlow * wNight * (1.0 - uRain * 0.7) * 0.36;
        }

        // Radiant 3D Sun with warm limb-darkened photosphere, soft golden corona rays & Mie scatter halo!
        float daySunVis = smoothstep(0.14, 0.45, uDay) * (1.0 - uRain * 0.72 - uMist * 0.35);
        float mieWide = pow(sunAlign, 4.5);
        float mieTight = pow(sunAlign, 36.0);
        float sunDisk = smoothstep(0.9964, 0.9986, sunAlign);
        float sunCore = smoothstep(0.9982, 0.9996, sunAlign);

        // Gentle rotating angular corona rays around the sun disk (never a plain flat ball!)
        vec3 sRef = abs(sunDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 sRight = normalize(cross(sRef, sunDir));
        vec3 sUp = normalize(cross(sunDir, sRight));
        vec3 rel = dir - sunDir * dot(dir, sunDir);
        float rayAng = atan(dot(rel, sUp), dot(rel, sRight));
        float raysLong = pow(0.5 + 0.5 * cos(rayAng * 8.0 + uTime * 0.08), 5.0);
        float raysFine = pow(0.5 + 0.5 * cos(rayAng * 14.0 - uTime * 0.11 + 1.2), 7.0);
        float rayEnv = pow(sunAlign, 22.0) * (1.0 - smoothstep(0.9980, 0.9994, sunAlign));
        float coronaRays = (raysLong * 0.62 + raysFine * 0.38) * rayEnv;

        vec3 sunGlowCol = mix(vec3(1.0, 0.50, 0.24), vec3(1.0, 0.94, 0.76), wDay);
        vec3 sunRimCol = mix(vec3(1.0, 0.58, 0.26), vec3(1.0, 0.88, 0.56), wDay);
        col += sunGlowCol * (mieWide * (0.30 + wSunset * 0.48) + mieTight * 0.68 + coronaRays * 1.15) * daySunVis;
        col = mix(col, sunRimCol, sunDisk * daySunVis * 0.92);
        col = mix(col, vec3(1.0, 0.99, 0.94), sunCore * daySunVis * 0.96);

        // Soft cool moonlight atmospheric glow around sunDir at night
        col += vec3(0.28, 0.42, 0.72) * pow(sunAlign, 8.0) * wNight * (1.0 - uRain * 0.6) * 0.34;

        // Subtle high-altitude sky wisps (fixed in 3D, rotating with flight!)
        float wisp = noise2(vec2(dir.x * 3.8 + uTime * 0.008, dir.z * 3.8 - dir.y * 2.2));
        float wisp2 = noise2(vec2(dir.z * 7.2 - uTime * 0.006, dir.x * 6.4 + dir.y * 3.0));
        float cirrus = smoothstep(0.58, 0.90, wisp * 0.65 + wisp2 * 0.4) * smoothstep(-0.15, 0.55, dir.y);
        vec3 cirrusCol = mix(vec3(0.86, 0.95, 1.0), vec3(1.0, 0.68, 0.56), wSunset);
        col = mix(col, cirrusCol, cirrus * (0.14 * wDay + 0.22 * wSunset) * (1.0 - uRain * 0.6));

        // Weather mood: overcast slate storm tint in rain, soft luminous pearl haze in mist
        col = mix(col, vec3(0.14, 0.19, 0.29) * (0.65 + 0.7 * wDay), uRain * 0.58);
        col = mix(col, vec3(0.68, 0.79, 0.86) * (0.55 + 0.55 * wDay), uMist * 0.48);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyShell = new THREE.Mesh(skyGeo, skyMat);
  skyShell.renderOrder = -1000;
  skyShell.frustumCulled = false;
  skyShell.userData.noShadowCast = true;
  group.add(skyShell);

  // ------------------------------------------------------------------
  // 2. Fixed 3D Celestial Starfield (2,600 spectral stars + Milky Way band)
  //    Every star stays anchored at a real 3D direction inside worldPivot!
  // ------------------------------------------------------------------
  const starCount = 2600;
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  const starSize = new Float32Array(starCount);
  const starPhase = new Float32Array(starCount);

  const spectralColors = [
    new THREE.Color('#c8deff'), // blue-white O/B
    new THREE.Color('#edf4ff'), // pure white A
    new THREE.Color('#fff9eb'), // warm white F
    new THREE.Color('#ffe8bc'), // solar gold G
    new THREE.Color('#ffcfa0'), // amber K
    new THREE.Color('#ffbfa8'), // soft coral M
  ];

  // Tilted Milky Way normal so a luminous river of micro-stars arcs diagonally across the 3D sky
  const mwNormal = new THREE.Vector3(0.42, 0.58, -0.69).normalize();
  const vTmp = new THREE.Vector3();

  for (let i = 0; i < starCount; i++) {
    const inMilkyWay = i >= 1650;
    if (inMilkyWay) {
      // Sample tightly around the Milky Way galactic plane
      const phi = rng() * Math.PI * 2;
      const spread = (rng() + rng() + rng() - 1.5) * 0.24;
      const u = new THREE.Vector3(1, 0, 0).cross(mwNormal).normalize();
      const v = new THREE.Vector3().crossVectors(mwNormal, u).normalize();
      vTmp.set(0, 0, 0)
        .addScaledVector(u, Math.cos(phi))
        .addScaledVector(v, Math.sin(phi))
        .addScaledVector(mwNormal, spread)
        .normalize();
    } else {
      // Uniform sphere sampling
      const z = rng() * 2 - 1;
      const theta = rng() * Math.PI * 2;
      const rXY = Math.sqrt(Math.max(0, 1 - z * z));
      vTmp.set(rXY * Math.cos(theta), z, rXY * Math.sin(theta));
    }

    starPos[i * 3] = vTmp.x * STAR_RADIUS;
    starPos[i * 3 + 1] = vTmp.y * STAR_RADIUS;
    starPos[i * 3 + 2] = vTmp.z * STAR_RADIUS;

    const tint = spectralColors[Math.floor(rng() * spectralColors.length)];
    const brightness = inMilkyWay ? 0.35 + rng() * 0.55 : 0.48 + Math.pow(rng(), 2.2) * 0.52;
    starCol[i * 3] = tint.r * brightness;
    starCol[i * 3 + 1] = tint.g * brightness;
    starCol[i * 3 + 2] = tint.b * brightness;

    const mag = Math.pow(rng(), 3.2);
    starSize[i] = inMilkyWay ? 1.4 + mag * 2.2 : 1.7 + mag * 4.8;
    starPhase[i] = rng() * Math.PI * 2;
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(starCol, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1));

  const starUniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 1 },
    uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
  };
  const starMat = new THREE.ShaderMaterial({
    uniforms: starUniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    fog: false,
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vColor = aColor;
        vTwinkle = 0.72 + 0.28 * sin(uTime * (1.2 + fract(aPhase) * 2.1) + aPhase * 6.2831);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (0.9 + 0.25 * vTwinkle);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c) * 2.0;
        if (d > 1.0) discard;
        // Crisp star core + delicate airy halo (zero square pixels!)
        float core = exp(-d * d * 7.5);
        float halo = exp(-d * d * 2.2) * 0.35;
        float alpha = (core + halo) * vTwinkle * uOpacity;
        gl_FragColor = vec4(vColor * (1.1 + core * 0.6), alpha);
      }
    `,
  });
  const starPoints = new THREE.Points(starGeo, starMat);
  starPoints.renderOrder = -999;
  starPoints.frustumCulled = false;
  starPoints.userData.noShadowCast = true;
  group.add(starPoints);

  // ------------------------------------------------------------------
  // 3. Real-Photo-Inspired 3D Aurora Borealis Curtains
  //    Multi-layered folded silk ribbons with vertical magnetic rays,
  //    electric pink/magenta nitrogen lower border, dominant emerald-green
  //    oxygen core, and fading high-altitude violet/crimson upper tail.
  // ------------------------------------------------------------------
  const auroraUniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 0 },
  };
  const auroraMat = new THREE.ShaderMaterial({
    uniforms: auroraUniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute float aSeed;
      varying vec2 vUv;
      varying float vFold;
      void main() {
        vUv = uv;
        vec3 p = position;
        // Gentle billowing magnetic drapery wave folding along the ribbon!
        float w1 = sin(uv.x * 12.566 + uTime * 0.38 + aSeed);
        float w2 = cos(uv.x * 25.132 - uTime * 0.27 + aSeed * 1.7);
        float sway = (w1 * 0.65 + w2 * 0.35) * (0.25 + 0.75 * uv.y);
        p += normalize(vec3(p.x, 0.0, p.z)) * (sway * 14.0);
        vFold = 0.55 + 0.45 * abs(w1 * 0.6 + w2 * 0.4);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      varying float vFold;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        float x = vUv.x;
        float y = vUv.y;
        float t = uTime;

        // Taper curtain ends gracefully into the starry night sky
        float endFade = smoothstep(0.0, 0.14, x) * smoothstep(1.0, 0.86, x);

        // Authentic vertical striated rays aligned with magnetic field lines
        float rayWarp = noise2(vec2(x * 8.0 + t * 0.06, t * 0.05)) * 0.25;
        float raysFine = noise2(vec2(x * 46.0 + rayWarp + t * 0.14, y * 1.4 - t * 0.08));
        float raysBold = noise2(vec2(x * 16.0 - t * 0.09, y * 0.9 + t * 0.04));
        float rayShimmer = pow(clamp(raysFine * 0.62 + raysBold * 0.56, 0.0, 1.0), 1.45);
        // Subtle travelling curtain brightness wave
        float pulse = 0.65 + 0.35 * sin(x * 18.0 - t * 0.52 + raysBold * 3.0);

        // Sharp lower nitrogen edge (where solar particles hit dense air!) + soft fading top tail
        float lowerRim = smoothstep(0.0, 0.095, y);
        float verticalBody = lowerRim * pow(max(1.0 - y, 0.0), 1.42);
        // Slight organic waviness in the bottom border height
        float baseRipple = (noise2(vec2(x * 9.0 + t * 0.08, 1.7)) - 0.5) * 0.08;
        float yShifted = clamp(y + baseRipple, 0.0, 1.0);

        // Real aurora emission altitude gradient:
        //   0.00-0.16: Electric pink/magenta nitrogen fringe along bottom border
        //   0.15-0.58: Dominant neon emerald-green / cyan-green oxygen core
        //   0.56-1.00: Fading violet & deep crimson-red high-altitude atomic oxygen
        vec3 pinkEdge = vec3(1.0, 0.22, 0.66);
        vec3 emeraldCore = vec3(0.14, 0.98, 0.54);
        vec3 cyanTint = vec3(0.24, 0.95, 0.80);
        vec3 violetHigh = vec3(0.54, 0.20, 0.92);
        vec3 crimsonTop = vec3(0.84, 0.16, 0.34);

        vec3 col = mix(pinkEdge, emeraldCore, smoothstep(0.05, 0.22, yShifted));
        col = mix(col, cyanTint, smoothstep(0.32, 0.52, yShifted) * 0.45);
        col = mix(col, violetHigh, smoothstep(0.50, 0.78, yShifted));
        col = mix(col, crimsonTop, smoothstep(0.76, 0.98, yShifted) * 0.72);

        // Extra crisp pink glow concentrated right along the bright lower lip
        float pinkLip = smoothstep(0.16, 0.05, yShifted) * smoothstep(0.0, 0.045, yShifted);
        col += pinkEdge * pinkLip * 0.45 * rayShimmer;

        float alpha = verticalBody * (0.28 + 0.95 * rayShimmer) * pulse * vFold * endFade * uOpacity;
        alpha = clamp(alpha * 0.88, 0.0, 0.92);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const auroraGeos: THREE.BufferGeometry[] = [];
  const auroraSpecs = [
    { radius: 245, arc: Math.PI * 0.92, height: 118, yBase: 62, yaw: 0.4, tiltX: 0.16, seed: 0.0 },
    { radius: 268, arc: Math.PI * 0.82, height: 130, yBase: 92, yaw: 2.35, tiltX: -0.22, seed: 2.1 },
    { radius: 225, arc: Math.PI * 0.68, height: 96, yBase: 36, yaw: -1.45, tiltX: 0.28, seed: 4.3 },
    { radius: 282, arc: Math.PI * 0.76, height: 116, yBase: -42, yaw: 1.15, tiltX: -0.34, seed: 6.2 },
    { radius: 256, arc: Math.PI * 0.62, height: 108, yBase: 118, yaw: -2.6, tiltX: 0.12, seed: 8.5 },
  ];

  for (const spec of auroraSpecs) {
    const segX = 72;
    const segY = 10;
    const geo = new THREE.PlaneGeometry(1, 1, segX, segY);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const seeds = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) + 0.5;
      const v = pos.getY(i) + 0.5;
      const ang = (u - 0.5) * spec.arc;
      // Graceful natural S-curve ribbon contour across the sky
      const rWave = Math.sin(u * Math.PI * 2.5 + spec.seed) * 28 + Math.cos(u * Math.PI * 4.2 - spec.seed) * 12;
      const r = spec.radius + rWave;
      const x = Math.sin(ang) * r;
      const z = -Math.cos(ang) * r;
      const y = spec.yBase + v * spec.height + Math.sin(u * Math.PI * 3.0 + spec.seed) * 16;
      pos.setXYZ(i, x, y, z);
      seeds[i] = spec.seed;
    }
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geo.computeVertexNormals();
    auroraGeos.push(geo);

    const curtain = new THREE.Mesh(geo, auroraMat);
    curtain.rotation.set(spec.tiltX, spec.yaw, 0);
    curtain.renderOrder = -998;
    curtain.frustumCulled = false;
    curtain.userData.noShadowCast = true;
    group.add(curtain);
  }

  return {
    group,
    update({ elapsed, dayFactor, sunsetAmt, nightAmt, localSunDir, weather }) {
      skyUniforms.uTime.value = elapsed;
      skyUniforms.uDay.value = dayFactor;
      skyUniforms.uSunset.value = sunsetAmt;
      skyUniforms.uNight.value = nightAmt;
      skyUniforms.uSunDir.value.copy(localSunDir).normalize();
      skyUniforms.uRain.value = weather === 'rain' ? 1.0 : 0.0;
      skyUniforms.uMist.value = weather === 'mist' ? 1.0 : 0.0;

      // Stars shine crisply at night & peek gently during deep twilight, fading away cleanly in daylight
      const weatherDim = weather === 'rain' ? 0.25 : weather === 'mist' ? 0.45 : 1.0;
      starUniforms.uTime.value = elapsed;
      starUniforms.uOpacity.value = Math.max(0, Math.min(1, nightAmt * 1.15 + sunsetAmt * 0.28)) * weatherDim;

      // Aurora blooms vividly at night (and whispers softly in late dusk), fading cleanly out by day
      auroraUniforms.uTime.value = elapsed;
      auroraUniforms.uOpacity.value = Math.max(0, Math.min(1, nightAmt * 1.05 + Math.max(0, 0.52 - dayFactor) * 0.35)) * weatherDim;
    },
    dispose() {
      skyGeo.dispose();
      skyMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      for (const g of auroraGeos) g.dispose();
      auroraMat.dispose();
    },
  };
}
