import * as THREE from 'three';
import { GLOBE_RADIUS, RATIOS, SIZES } from './ratios.ts';

export interface VolcanoRig {
  group: THREE.Group;
  sparks: Array<{ mesh: THREE.Mesh; phase: number; speed: number; radial: number; angle: number }>;
  update(elapsed: number, windStrength: number): void;
  setDayLighting(dayFactor: number, sunsetAmt: number, nightAmt: number): void;
  dispose(): void;
}

/**
 * Exact local Y surface offset of the terrain volcano cone relative to the crater summit center,
 * so jagged basalt spires, buttress ridges, boulders, AND flowing lava rivers sit cleanly ON TOP
 * of the exterior mountain slope (never buried inside the terrain mesh!).
 */
function volcanoSlopeY(radialDist: number): number {
  const ang = radialDist / GLOBE_RADIUS;
  const coneAt = (a: number): number => {
    if (a >= RATIOS.volcanoRadiusAngle) return 0;
    const t = 1 - a / RATIOS.volcanoRadiusAngle;
    let c = Math.pow(t, 1.32) * SIZES.volcanoHeight * 1.15;
    if (a < RATIOS.volcanoCraterAngle * 1.15) {
      const inner = 1 - a / (RATIOS.volcanoCraterAngle * 1.15);
      c -= inner * inner * SIZES.volcanoHeight * 0.42;
    }
    return Math.max(0, c);
  };
  const centerH = coneAt(0);
  // Subtle sphere curvature drop-off over distance r from summit tangent plane
  const sphereDrop = (radialDist * radialDist) / (2 * GLOBE_RADIUS);
  return coneAt(ang) - centerH - sphereDrop;
}

/**
 * Redesigned dramatic stratovolcano crowning the Northern Crown ridge:
 * - Exterior dark basalt caldera spire crown & massive buttress ridges hugging the real cone slope
 * - Churning incandescent magma lake filling the summit crater
 * - 6 branching animated GLSL lava rivers cascading down the VISIBLE outer mountain flanks
 * - Soft radial atmospheric crater bloom (zero hard edge)
 * - Graceful billowing widening smoke plume curving with wind (warm ember underglow ONLY near base!)
 * - 30 spiraling incandescent ember sparks
 */
export function createVolcanoRig(): VolcanoRig {
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  const basaltMat = track(
    new THREE.MeshStandardMaterial({ color: '#382c28', roughness: 0.94, metalness: 0.04, flatShading: true }),
  );
  const ashRockMat = track(
    new THREE.MeshStandardMaterial({ color: '#543f34', roughness: 0.96, metalness: 0.02, flatShading: true }),
  );
  const rimEmberMat = track(
    new THREE.MeshStandardMaterial({
      color: '#4c2c20',
      emissive: '#ff4e14',
      emissiveIntensity: 0.25,
      roughness: 0.9,
      flatShading: true,
    }),
  );

  // 1. Exterior jagged caldera crown spire teeth + massive flank buttresses + volcanic boulders
  const rimGroup = new THREE.Group();
  const spireGeo = track(new THREE.ConeGeometry(1.0, 1.0, 6));
  const boulderGeo = track(new THREE.DodecahedronGeometry(0.75, 0));

  const rimR = RATIOS.volcanoCraterAngle * GLOBE_RADIUS * 1.18; // ~3.1 units — right ON the visible rim lip!
  const rimTeeth = 22;
  for (let i = 0; i < rimTeeth; i++) {
    const ang = (i / rimTeeth) * Math.PI * 2 + Math.sin(i * 4.3) * 0.06;
    const rad = rimR + Math.sin(i * 2.7) * 0.32;
    const baseY = volcanoSlopeY(rad);
    const isPeak = i % 3 === 0 || i % 5 === 0;
    const h = (isPeak ? 2.1 : 1.25) + ((i * 29) % 7) * 0.16;
    const w = 0.85 + ((i * 19) % 5) * 0.16;
    const tooth = new THREE.Mesh(isPeak ? spireGeo : boulderGeo, i % 4 === 0 ? rimEmberMat : basaltMat);
    tooth.position.set(Math.cos(ang) * rad, baseY + h * 0.32, Math.sin(ang) * rad);
    tooth.scale.set(w * 1.1, h, w * 0.95);
    tooth.rotation.set(Math.sin(i) * 0.18, ang + i * 0.3, Math.cos(i * 2) * 0.2);
    tooth.castShadow = true;
    tooth.receiveShadow = true;
    rimGroup.add(tooth);
  }

  // Sweeping basalt flank ridges hugging the actual exterior mountain slope from rim down to mid-flank!
  const ridgeCount = 12;
  for (let i = 0; i < ridgeCount; i++) {
    const ang = (i / ridgeCount) * Math.PI * 2 + 0.14;
    for (let tier = 0; tier < 3; tier++) {
      const rad = rimR + 0.9 + tier * 2.15 + (i % 2) * 0.35;
      const baseY = volcanoSlopeY(rad);
      const ridge = new THREE.Mesh(boulderGeo, tier === 0 ? basaltMat : ashRockMat);
      const s = 1.05 + tier * 0.38;
      ridge.position.set(Math.cos(ang) * rad, baseY + 0.15, Math.sin(ang) * rad);
      ridge.scale.set(s * 1.55, s * 0.78, s * 0.92);
      ridge.rotation.set(0.12, -ang, -0.45);
      ridge.castShadow = true;
      ridge.receiveShadow = true;
      rimGroup.add(ridge);
    }
  }

  // 2. Churning incandescent magma lake filling the summit caldera (elevated neatly above crater floor!)
  const magmaUniforms = {
    uTime: { value: 0 },
    uGlow: { value: 1.0 },
  };
  const magmaMat = track(
    new THREE.ShaderMaterial({
      uniforms: magmaUniforms,
      transparent: true,
      depthWrite: true,
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec2 c = uv * 2.0 - 1.0;
          float r = length(c);
          float pulse = sin(uTime * 1.9 + c.x * 5.2 + c.y * 4.4) * 0.08
                      + cos(uTime * 2.7 - c.y * 6.5) * 0.04;
          vec3 p = position;
          p.z += pulse * (1.0 - smoothstep(0.55, 1.0, r));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uGlow;
        varying vec2 vUv;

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
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          float t = uTime * 0.45;
          float n1 = noise2(p * 3.8 + vec2(t * 0.55, -t * 0.35));
          float n2 = noise2(p * 7.4 - vec2(t * 0.42, t * 0.58) + n1 * 1.4);
          float crustPlates = smoothstep(0.28, 0.72, abs(n1 - n2) * 2.35);
          float core = smoothstep(1.0, 0.16, r);
          float pulse = 0.90 + 0.10 * sin(uTime * 2.4 + n1 * 4.0);
          float molten = clamp((core * 0.58 + (1.0 - crustPlates) * 0.76 * core) * pulse, 0.0, 1.0);

          vec3 crust = vec3(0.11, 0.05, 0.045);
          vec3 ember = vec3(0.96, 0.22, 0.03);
          vec3 orange = vec3(1.0, 0.54, 0.08);
          vec3 gold = vec3(1.0, 0.92, 0.48);
          vec3 col = mix(crust, ember, smoothstep(0.16, 0.48, molten));
          col = mix(col, orange, smoothstep(0.42, 0.74, molten));
          col = mix(col, gold, smoothstep(0.68, 0.96, molten));
          col *= 0.85 + uGlow * 0.95;
          float alpha = smoothstep(1.02, 0.78, r);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    }),
  );
  const magmaGeo = track(new THREE.CircleGeometry(rimR * 0.98, 28));
  const magmaCore = new THREE.Mesh(magmaGeo, magmaMat);
  magmaCore.rotation.x = -Math.PI / 2;
  magmaCore.position.y = volcanoSlopeY(rimR * 0.72) + 0.25;
  magmaCore.userData.noShadowCast = true;

  // 3. 6 Branching flowing lava rivers riding STRICTLY ON TOP of the outer volcano cone slope!
  const riverUniforms = {
    uTime: { value: 0 },
    uGlow: { value: 1.0 },
  };
  const riverMat = track(
    new THREE.ShaderMaterial({
      uniforms: riverUniforms,
      transparent: true,
      depthWrite: true,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uGlow;
        varying vec2 vUv;

        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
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

        void main() {
          float flow = vnoise(vec2(vUv.x * 11.0 - uTime * 1.15, vUv.y * 4.0));
          float crust = vnoise(vec2(vUv.x * 18.0 - uTime * 0.72, vUv.y * 6.5 + 2.3));
          float heat = clamp((1.0 - vUv.x * 0.58) * (0.62 + 0.58 * flow) - crust * 0.24, 0.0, 1.0);
          vec3 cooled = vec3(0.20, 0.06, 0.04);
          vec3 red = vec3(0.98, 0.24, 0.03);
          vec3 gold = vec3(1.0, 0.88, 0.36);
          vec3 col = mix(cooled, red, smoothstep(0.10, 0.48, heat));
          col = mix(col, gold, smoothstep(0.52, 0.88, heat));
          col *= 0.88 + uGlow * 0.95;
          float alpha = smoothstep(1.0, 0.78, vUv.x);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    }),
  );

  const veinGroup = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + 0.32;
    const reach = i % 2 === 0 ? 7.6 : 5.8;
    const pts: THREE.Vector3[] = [];
    for (let s = 0; s <= 12; s++) {
      const f = s / 12;
      const rad = rimR * 0.82 + f * reach;
      const wobble = Math.sin(f * Math.PI * 2.4 + i * 2.1) * 0.52;
      const a = ang + wobble / Math.max(rad, 1);
      // Ride +0.42..0.52 proudly ABOVE the exterior mountain slope so lava rivers glow clearly everywhere!
      const y = volcanoSlopeY(rad) + 0.48 - f * 0.14;
      pts.push(new THREE.Vector3(Math.cos(a) * rad, y, Math.sin(a) * rad));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tubeRadius = i % 2 === 0 ? 0.34 : 0.24;
    const g = track(new THREE.TubeGeometry(curve, 26, tubeRadius, 6, false));
    const vein = new THREE.Mesh(g, riverMat);
    vein.userData.noShadowCast = true;
    veinGroup.add(vein);

    // Secondary glowing fork branching down the flank
    if (i % 2 === 0) {
      const forkPts: THREE.Vector3[] = [];
      for (let k = 0; k <= 6; k++) {
        const kf = k / 6;
        const rad = rimR * 0.82 + reach * 0.36 + kf * 3.8;
        const a = ang + (i === 0 ? 1 : -1) * (0.14 + kf * 0.28);
        forkPts.push(new THREE.Vector3(Math.cos(a) * rad, volcanoSlopeY(rad) + 0.42 - kf * 0.12, Math.sin(a) * rad));
      }
      const fg = track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(forkPts), 14, 0.17, 5, false));
      const fork = new THREE.Mesh(fg, riverMat);
      fork.userData.noShadowCast = true;
      veinGroup.add(fork);
    }
  }

  // 4. Graceful drifting billowing ash/smoke plume (individual per-puff fade & warm base-only ember glow!)
  const smokeGeo = track(new THREE.SphereGeometry(0.82, 12, 9));
  interface SmokePuff {
    mesh: THREE.Mesh;
    mat: THREE.MeshStandardMaterial;
    phase: number;
    speed: number;
    idx: number;
  }
  const smokePuffs: SmokePuff[] = [];
  const smokeGroup = new THREE.Group();
  for (let i = 0; i < 12; i++) {
    const mat = track(
      new THREE.MeshStandardMaterial({
        color: '#e5e0d8',
        emissive: '#ff5a1a',
        emissiveIntensity: 0.0,
        roughness: 0.98,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      }),
    );
    const puff = new THREE.Mesh(smokeGeo, mat);
    puff.userData.noShadowCast = true;
    smokeGroup.add(puff);
    smokePuffs.push({ mesh: puff, mat, phase: i / 12, speed: 0.095 + (i % 3) * 0.015, idx: i });
  }

  // 5. 30 Spiraling glowing ember sparks rising out of the caldera
  const sparkMat = track(
    new THREE.MeshBasicMaterial({
      color: '#ffd25e',
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const sparkGeo = track(new THREE.OctahedronGeometry(0.20, 0));
  const sparks: VolcanoRig['sparks'] = [];
  const sparkGroup = new THREE.Group();
  for (let i = 0; i < 30; i++) {
    const mesh = new THREE.Mesh(sparkGeo, sparkMat);
    mesh.userData.noShadowCast = true;
    const angle = (i / 30) * Math.PI * 2 + (i % 5) * 0.28;
    const radial = 0.25 + ((i * 37) % 10) * 0.24;
    const phase = (i / 30) * 6.283;
    const speed = 0.42 + ((i * 19) % 10) * 0.06;
    sparkGroup.add(mesh);
    sparks.push({ mesh, phase, speed, radial, angle });
  }

  // 6. Soft radial-gradient atmospheric crater bloom (zero hard disc edge!)
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = 64;
  glowCanvas.height = 64;
  const gctx = glowCanvas.getContext('2d')!;
  const gg = gctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gg.addColorStop(0.0, 'rgba(255,140,42,0.95)');
  gg.addColorStop(0.45, 'rgba(255,78,18,0.42)');
  gg.addColorStop(1.0, 'rgba(255,40,0,0.0)');
  gctx.fillStyle = gg;
  gctx.fillRect(0, 0, 64, 64);
  const glowTex = track(new THREE.CanvasTexture(glowCanvas));
  const glowHaloMat = track(
    new THREE.MeshBasicMaterial({
      map: glowTex,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const glowHaloGeo = track(new THREE.PlaneGeometry(10.5, 10.5));
  const glowHalo = new THREE.Mesh(glowHaloGeo, glowHaloMat);
  glowHalo.rotation.x = -Math.PI / 2;
  glowHalo.position.y = volcanoSlopeY(rimR * 0.72) + 0.52;
  glowHalo.userData.noShadowCast = true;

  const craterLight = new THREE.PointLight('#ff6d1f', 20, 38, 1.4);
  craterLight.position.set(0, volcanoSlopeY(rimR * 0.72) + 2.6, 0);

  group.add(rimGroup, magmaCore, veinGroup, glowHalo, smokeGroup, sparkGroup, craterLight);

  let darkBoost = 0.4;
  let smokeBaseCol = new THREE.Color('#dfd9d0');
  const plumeStartY = volcanoSlopeY(rimR * 0.72) + 0.65;

  return {
    group,
    sparks,
    update(elapsed: number, windStrength: number) {
      magmaUniforms.uTime.value = elapsed;
      riverUniforms.uTime.value = elapsed;
      const flicker = 0.88 + 0.12 * Math.sin(elapsed * 5.7) + 0.06 * Math.cos(elapsed * 11.3);
      craterLight.intensity = (12 + darkBoost * 44) * flicker;
      glowHaloMat.opacity = (0.14 + darkBoost * 0.52) * flicker;

      for (let i = 0; i < smokePuffs.length; i++) {
        const sp = smokePuffs[i];
        const life = (elapsed * sp.speed + sp.phase) % 1;
        // Graceful widening wind-curved ash plume (NOT a vertical stacked pebble tower!)
        const driftX = Math.pow(life, 1.35) * (3.8 + windStrength * 5.2);
        const driftZ = Math.sin(elapsed * 0.55 + sp.idx * 0.9) * 1.15 * life;
        sp.mesh.position.set(driftX, plumeStartY + life * 11.8, driftZ);
        const s = 0.72 + life * 2.8;
        sp.mesh.scale.set(s * 1.25, s * 0.72, s * 1.05);
        // Smooth fade in right out of the crater, fading softly into sky near top
        const fade = Math.sin(life * Math.PI);
        sp.mat.opacity = fade * (0.48 - life * 0.16);
        sp.mat.color.copy(smokeBaseCol);
        // Only the lowest 30% of the plume picks up warm caldera fire glow from underneath!
        sp.mat.emissiveIntensity = Math.pow(1 - life, 2.6) * (0.28 + darkBoost * 1.15);
      }
    },
    setDayLighting(dayFactor: number, sunsetAmt: number, nightAmt: number) {
      darkBoost = Math.max(nightAmt, sunsetAmt * 0.95);
      magmaUniforms.uGlow.value = 0.55 + darkBoost * 1.35;
      riverUniforms.uGlow.value = 0.55 + darkBoost * 1.45;
      rimEmberMat.emissiveIntensity = 0.15 + darkBoost * 0.75;
      smokeBaseCol.set(dayFactor > 0.55 ? '#e4dfd8' : sunsetAmt > 0.4 ? '#80646e' : '#3a4054');
      sparkMat.opacity = 0.30 + darkBoost * 0.70;
      sparkGroup.visible = true;
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
