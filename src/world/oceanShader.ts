import * as THREE from 'three';
import { GLOBE_RADIUS } from './ratios.ts';
import { sampleSurfaceRadius, type WorldData } from './terrain.ts';

export interface OceanRig {
  mesh: THREE.Mesh;
  occluder: THREE.Mesh;
  uniforms: {
    uTime: { value: number };
    uDayFactor: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uGameplay: { value: number };
  };
  dispose(): void;
}

export const oceanGameplayUniform = { value: 0 };

/**
 * Stylized spherical ocean ShaderMaterial (single draw call, zero polygon web, zero plaid grid):
 * - Signed depth from sampleSurfaceRadius() - GLOBE_RADIUS matching 224x160 terrain exactly
 * - Real shallow transparency (transparent: true, depthWrite: false, renderOrder: -1) so the actual
 *   sandy shelf, submerged dock posts, and shoreline sand blend seamlessly with zero FX sorting glitches
 * - Distance-aware multi-octave analytic-gradient 3D noise normals (no uniform sine plaid from orbit;
 *   crisp tactile coastal ripples & capillary micro-facets right around the boat up close)
 * - Sunset gameplay biases a virtual low horizon light toward world -Z/+Y for a warm broken peach-gold
 *   glitter path pouring from the horizon toward the camera over rich violet-teal waves
 * - Broken organic lacy white surf washing beaches along the exact signed shoreline
 * - Vertex wave displacement matching boat bobbing
 */
export function createStylizedOcean(data: WorldData): OceanRig {
  // Exact 224x160 match with terrain mesh for razor-clean shorelines & real shallow transparency
  const geo = new THREE.SphereGeometry(GLOBE_RADIUS, 224, 160);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const shoreArr = new Float32Array(pos.count);

  // Precompute SIGNED surface height relative to sea level (negative = depth down to -2.2, 0 = exact waterline, positive = land).
  for (let i = 0; i < pos.count; i++) {
    const dir = { x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) };
    const r = sampleSurfaceRadius(dir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
    shoreArr[i] = r - GLOBE_RADIUS;
  }
  geo.setAttribute('aShore', new THREE.BufferAttribute(shoreArr, 1));

  const uniforms = {
    uTime: { value: 0 },
    uDayFactor: { value: 1 },
    uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
    uGameplay: oceanGameplayUniform,
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.FrontSide,
    vertexShader: /* glsl */ `
      attribute float aShore;
      uniform float uTime;

      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying vec3 vViewDir;
      varying vec3 vLocalDir;
      varying float vShore;
      varying float vWaveH;
      varying vec3 vM0;
      varying vec3 vM1;
      varying vec3 vM2;

      void main() {
        vec3 n = normalize(position);
        float t = uTime;
        // Exact vertex wave displacement matching boat bobbing
        float wave = 0.055 * sin(89.0 * n.x + 64.0 * n.z + 1.7 * t)
                   + 0.032 * sin(113.0 * n.y - 56.0 * n.z + 2.1 * t);

        vec3 displaced = position + n * wave;
        vec4 worldPos = modelMatrix * vec4(displaced, 1.0);

        vLocalDir = n;
        vShore = aShore;
        vWaveH = wave;
        vWorldPos = worldPos.xyz;

        // World-space rotation basis from modelMatrix so perturbed normals track globe spin accurately
        vM0 = normalize((modelMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
        vM1 = normalize((modelMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        vM2 = normalize((modelMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);

        vNormalW = normalize(mat3(modelMatrix) * n);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDayFactor;
      uniform vec3 uSunDir;
      uniform float uGameplay;

      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying vec3 vViewDir;
      varying vec3 vLocalDir;
      varying float vShore;
      varying float vWaveH;
      varying vec3 vM0;
      varying vec3 vM1;
      varying vec3 vM2;

      // Fast pole-free, seam-free 3D hash
      float hash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }

      // Smooth 3D value noise with EXACT analytic gradient (xyz = d/dx,d/dy,d/dz; w = value)
      // Single 8-corner fetch gives organic non-grid wave slopes with zero plaid lattice & zero loops!
      vec4 noised(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        vec3 u = f * f * (3.0 - 2.0 * f);
        vec3 du = 6.0 * f * (1.0 - f);

        float a  = hash31(i + vec3(0.0, 0.0, 0.0));
        float b  = hash31(i + vec3(1.0, 0.0, 0.0));
        float c  = hash31(i + vec3(0.0, 1.0, 0.0));
        float d  = hash31(i + vec3(1.0, 1.0, 0.0));
        float e  = hash31(i + vec3(0.0, 0.0, 1.0));
        float f1 = hash31(i + vec3(1.0, 0.0, 1.0));
        float g  = hash31(i + vec3(0.0, 1.0, 1.0));
        float h  = hash31(i + vec3(1.0, 1.0, 1.0));

        float k0 = a;
        float k1 = b - a;
        float k2 = c - a;
        float k3 = e - a;
        float k4 = a - b - c + d;
        float k5 = a - c - e + g;
        float k6 = a - b - e + f1;
        float k7 = -a + b + c - d + e - f1 - g + h;

        float val = k0 + k1 * u.x + k2 * u.y + k3 * u.z
                  + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x
                  + k7 * u.x * u.y * u.z;

        vec3 grad = du * vec3(
          k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z,
          k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x,
          k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y
        );
        return vec4(grad, val);
      }

      // Cheap scalar 3D value noise for breakup masks & caustics
      float noise3(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(
            mix(hash31(i + vec3(0.0, 0.0, 0.0)), hash31(i + vec3(1.0, 0.0, 0.0)), f.x),
            mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), f.x),
            f.y
          ),
          mix(
            mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), f.x),
            mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), f.x),
            f.y
          ),
          f.z
        );
      }

      // Rotate coordinates across octaves so axis-aligned value noise never reads boxy or plaid
      vec3 rotOct1(vec3 p) {
        return vec3(
          p.x * 0.80 - p.y * 0.48 + p.z * 0.36,
          p.x * 0.48 + p.y * 0.86 - p.z * 0.16,
          -p.x * 0.36 + p.y * 0.16 + p.z * 0.92
        );
      }
      vec3 rotOct2(vec3 p) {
        return vec3(
          p.x * 0.62 + p.y * 0.32 - p.z * 0.72,
          -p.x * 0.32 + p.y * 0.94 + p.z * 0.14,
          p.x * 0.72 + p.y * 0.14 + p.z * 0.68
        );
      }

      void main() {
        float d = clamp(uDayFactor, 0.0, 1.0);
        // Smooth C1 3-way weights: exact 1.0 at midnight (0.0), evening (0.5), and day (1.0)
        float tN = clamp(1.0 - d * 2.0, 0.0, 1.0);
        float tD = clamp((d - 0.5) * 2.0, 0.0, 1.0);
        float wNight = tN * tN * (3.0 - 2.0 * tN);
        float wDay = tD * tD * (3.0 - 2.0 * tD);
        float wSunset = max(0.0, 1.0 - wNight - wDay);

        vec3 nLocal = normalize(vLocalDir);
        vec3 baseNormalW = normalize(vNormalW);
        vec3 viewW = normalize(vViewDir);
        vec3 lightDir = normalize(uSunDir);
        float t = uTime;
        float camDist = length(vWorldPos - cameraPosition);

        // Signed depth in world units: 0.0 = exact waterline, positive = deeper ocean (up to 2.2)
        float depth = max(0.0, -vShore);
        float depthNorm = clamp(depth / 2.2, 0.0, 1.0);

        // Distance fade weights: tactile high-frequency ripples close up, calm silky swells from orbit
        float wClose  = 1.0 - smoothstep(10.0, 44.0, camDist);
        float wMidRng = 1.0 - smoothstep(22.0, 96.0, camDist);
        float wNear   = 1.0 - smoothstep(5.0, 26.0, camDist);

        // ------------------------------------------------------------------
        // 1. Multi-octave organic 3D noise-gradient normals (zero plaid grid!)
        //    Each octave is rotated & counter-drifting for natural wind-driven
        //    coastal water texture at both boat distance (1.7u boat) and orbit.
        // ------------------------------------------------------------------
        vec3 pA = nLocal * 26.0 + vec3(t * 0.14, -t * 0.09, t * 0.11);
        vec4 o1 = noised(pA);

        vec3 pB = rotOct1(nLocal) * 78.0 + vec3(-t * 0.24, t * 0.18, -t * 0.16) + o1.xyz * 0.26;
        vec4 o2 = noised(pB);

        vec3 pC = rotOct2(nLocal) * 210.0 + vec3(t * 0.42, -t * 0.31, t * 0.27) + o2.xyz * 0.20;
        vec4 o3 = noised(pC);

        vec3 pD = rotOct1(rotOct2(nLocal)) * 490.0 + vec3(-t * 0.68, t * 0.52, -t * 0.44) + o3.xyz * 0.14;
        vec4 o4 = noised(pD);

        // Ultra-fine capillary shimmer facets (active close-up around boat/dock, smooth fade before aliasing)
        vec3 pE = rotOct2(nLocal) * 1120.0 + vec3(t * 1.05, t * 0.72, -t * 0.88);
        vec4 o5 = noised(pE);

        // Note: transform rotated gradients loosely back by keeping amplitudes small & isotropic;
        // subtle organic cross-swell from the real vertex wave stays gentle (never a plaid lattice!).
        float vp1 = 89.0 * nLocal.x + 64.0 * nLocal.z + 1.7 * t;
        float vp2 = 113.0 * nLocal.y - 56.0 * nLocal.z + 2.1 * t;
        vec3 gentleSwell = vec3(
          0.055 * 89.0 * cos(vp1),
          0.032 * 113.0 * cos(vp2),
          0.055 * 64.0 * cos(vp1) - 0.032 * 56.0 * cos(vp2)
        ) * (0.0028 * wMidRng);

        float shoreSoften = mix(0.42, 1.0, smoothstep(0.0, 0.16, depth));
        // Mid/orbit normal: silky calm swells with ZERO blotchy low-freq shadows!
        vec3 gOrb = (o1.xyz * 0.026 + o2.xyz * (0.038 * mix(0.42, 1.0, wMidRng))) * shoreSoften + gentleSwell * 0.6;
        // Close-up coastal ripple normal: crisp tactile waves right around the boat
        vec3 gRip = gOrb
                  + o3.xyz * (0.095 * wMidRng * shoreSoften)
                  + o4.xyz * (0.125 * wClose * shoreSoften);
        // Fine glitter normal: catches crisp sunlit/moonlit water sparkles
        vec3 gGlint = gRip + o5.xyz * (0.18 * wNear + 0.055 * wClose);

        // Project gradients strictly onto the sphere tangent plane (zero radial distortion)
        gRip -= nLocal * dot(gRip, nLocal);
        gGlint -= nLocal * dot(gGlint, nLocal);

        vec3 nMidLocal = normalize(nLocal - gRip * 1.15);
        vec3 nGlintLocal = normalize(nLocal - gGlint * 1.30);

        // Transform perturbed local normals into world space via modelMatrix basis
        vec3 nWorld = normalize(vM0 * nMidLocal.x + vM1 * nMidLocal.y + vM2 * nMidLocal.z);
        vec3 nGlintW = normalize(vM0 * nGlintLocal.x + vM1 * nGlintLocal.y + vM2 * nGlintLocal.z);

        // Height proxy for gentle silky crest/trough shading (zero sharp leopard spots!)
        float waveHeight = (o1.w - 0.5) * 0.45 + (o2.w - 0.5) * 0.35 + (o3.w - 0.5) * 0.20 * wMidRng;
        float crestMask = smoothstep(-0.38, 0.38, waveHeight);

        // ------------------------------------------------------------------
        // 2. Bathymetric tint over REAL translucent 224x160 sandy terrain
        //    Mint & cyan shallows -> coastal teal -> deep sapphire ink troughs
        // ------------------------------------------------------------------
        vec3 mintDay = vec3(0.24, 0.88, 0.80);
        vec3 cyanDay = vec3(0.06, 0.66, 0.86);
        vec3 tealDay = vec3(0.025, 0.39, 0.64);
        vec3 inkDay  = vec3(0.015, 0.13, 0.40);

        // Rich serene evening sea: warm dusty-coral shallows -> dusky-rose mid -> smooth twilight indigo-plum deep
        // (zero harsh black/pink cow-spot contrast!)
        vec3 mintSunset = vec3(0.56, 0.34, 0.38);
        vec3 cyanSunset = vec3(0.42, 0.25, 0.38);
        vec3 tealSunset = vec3(0.26, 0.16, 0.32);
        vec3 inkSunset  = vec3(0.13, 0.09, 0.24);

        // Midnight moonlight: serene moon-mint shelf fading to velvety indigo-sapphire (never creepy black blotches!)
        vec3 mintNight = vec3(0.11, 0.40, 0.56);
        vec3 cyanNight = vec3(0.058, 0.24, 0.46);
        vec3 tealNight = vec3(0.030, 0.135, 0.34);
        vec3 inkNight  = vec3(0.016, 0.048, 0.17);

        vec3 mintCol = mintNight * wNight + mintSunset * wSunset + mintDay * wDay;
        vec3 cyanCol = cyanNight * wNight + cyanSunset * wSunset + cyanDay * wDay;
        vec3 tealCol = tealNight * wNight + tealSunset * wSunset + tealDay * wDay;
        vec3 inkCol  = inkNight  * wNight + inkSunset  * wSunset + inkDay  * wDay;

        float sMintCyan = smoothstep(0.02, 0.26, depth);
        float sCyanTeal = smoothstep(0.22, 0.85, depth);
        float sTealInk  = smoothstep(0.75, 1.95, depth);
        vec3 col = mix(mintCol, cyanCol, sMintCyan);
        col = mix(col, tealCol, sCyanTeal);
        col = mix(col, inkCol, sTealInk);

        // Gentle crest-to-trough depth sheen (restrained so water stays silky & never looks mottled/creepy!)
        vec3 troughDark = col * 0.91;
        vec3 crestLift = mix(col * 1.09 + vec3(0.0, 0.03, 0.045), col * 1.11 + vec3(0.07, 0.02, 0.02), wSunset);
        col = mix(troughDark, crestLift, crestMask);

        // ------------------------------------------------------------------
        // 3. Fine drifting soft caustic patches over shallows & inner shelf
        // ------------------------------------------------------------------
        vec3 cWarp = gRip * min(depth, 0.38) * 0.22;
        float cA = noise3(nLocal * 82.0 + cWarp + vec3(t * 0.18, -t * 0.12, t * 0.09));
        float cB = noise3(rotOct1(nLocal) * 118.0 - cWarp * 0.7 + vec3(-t * 0.15, t * 0.16, -t * 0.11) + vec3(3.1, 7.4, 2.2));
        float cC = noise3(rotOct2(nLocal) * 185.0 + vec3(t * 0.22, t * 0.15, -t * 0.19)) * wMidRng;
        float cField = cA * 0.50 + cB * 0.38 + cC * 0.26;
        float causticPatch = smoothstep(0.56, 0.88, cField);
        float causticDepthMask = smoothstep(0.004, 0.055, depth) * (1.0 - smoothstep(0.24, 1.05, depth));
        vec3 causticDay = vec3(0.76, 1.0, 0.94);
        vec3 causticSunset = vec3(1.0, 0.56, 0.42);
        vec3 causticNight = vec3(0.42, 0.76, 0.96);
        vec3 causticCol = causticNight * wNight + causticSunset * wSunset + causticDay * wDay;
        col += causticCol * causticPatch * causticDepthMask * (0.28 * wDay + 0.18 * wSunset + 0.11 * wNight);

        // Subtle organic current wisps during gameplay
        if (uGameplay > 0.001) {
          float flow = noise3(rotOct1(nLocal) * 19.0 + vec3(t * 0.10, -t * 0.07, t * 0.06) + o1.w * 0.6);
          float streak = smoothstep(0.58, 0.90, flow);
          vec3 flowCol = mix(vec3(0.30, 0.72, 0.96), vec3(0.84, 0.98, 1.0), wDay);
          flowCol = mix(flowCol, vec3(0.98, 0.68, 0.56), wSunset);
          col += flowCol * streak * uGameplay * 0.055 * (0.45 + 0.55 * (1.0 - depthNorm));
        }

        // ------------------------------------------------------------------
        // 4. Lighting & sunset virtual horizon light (biased to world -Z, +Y!)
        //    In gameplay, camera looks down -Z; uSunDir is behind camera (+Z),
        //    so biasing reflLightDir toward (-Z, +Y) creates a spectacular
        //    warm broken reflection path from the horizon straight to the boat!
        // ------------------------------------------------------------------
        vec3 sunsetVirtDir = normalize(vec3(0.05, 0.22, -0.97));
        float sunsetPathBias = wSunset * mix(0.20, 1.0, uGameplay);
        vec3 reflLightDir = normalize(mix(lightDir, sunsetVirtDir, sunsetPathBias));

        // Base hemisphere/sun diffuse still uses actual scene lightDir for orbit consistency
        float ndlBase = max(dot(baseNormalW, lightDir), 0.0);
        float ndl = max(dot(nWorld, lightDir), 0.0);
        float ndlVirt = max(dot(nWorld, reflLightDir), 0.0);
        float ndv = max(dot(nWorld, viewW), 0.0);
        float ndvBase = max(dot(baseNormalW, viewW), 0.0);

        float wrapDiff = 0.56 + 0.44 * (dot(nWorld, mix(lightDir, reflLightDir, sunsetPathBias * 0.5)) * 0.5 + 0.5);
        float shadeBase = mix(0.76 + ndlBase * 0.24, 0.82 + ndlBase * 0.22, wDay);
        col *= shadeBase * mix(0.90, 1.07, wrapDiff);

        // Soft subsurface glow through backlit wave crests (gated cleanly so orbit sunset NEVER turns into neon salmon blotches!)
        float backLight = pow(max(dot(viewW, -reflLightDir + nWorld * 0.34), 0.0), 3.6);
        float crestSSS = (0.55 + 0.45 * crestMask) * backLight * mix(0.22, 0.90, wMidRng);
        vec3 sssDay = vec3(0.16, 0.92, 0.88);
        vec3 sssSunset = vec3(0.86, 0.48, 0.38);
        vec3 sssNight = vec3(0.14, 0.44, 0.68);
        vec3 sssCol = sssNight * wNight + sssSunset * wSunset + sssDay * wDay;
        col += sssCol * (crestSSS * (0.12 + wSunset * 0.10) + (1.0 - smoothstep(0.0, 0.45, depth)) * (ndl * 0.08 + ndlVirt * 0.06 * wSunset));

        // Schlick Fresnel sky reflection across choppy world-space normals
        float fres = 0.04 + 0.96 * pow(1.0 - ndv, 3.6);
        float fresLimb = pow(1.0 - ndvBase, 3.1);
        vec3 reflDir = reflect(-viewW, nWorld);
        float skyGrad = clamp(reflDir.y * 0.5 + 0.5, 0.0, 1.0);

        vec3 skyDay = mix(vec3(0.72, 0.94, 1.0), vec3(0.24, 0.68, 0.96), skyGrad);
        // Warm reddish-coral & peach horizon reflecting over deep wine-magenta upper twilight sky
        vec3 skySunset = mix(vec3(1.0, 0.52, 0.36), vec3(0.44, 0.13, 0.28), smoothstep(0.12, 0.78, skyGrad));
        vec3 skyNight = mix(vec3(0.20, 0.38, 0.68), vec3(0.05, 0.09, 0.26), skyGrad);
        vec3 skyRefl = skyNight * wNight + skySunset * wSunset + skyDay * wDay;

        // Subtle opal iridescence in bright daylight along grazing ripples
        float iriPhase = ndv * 7.2 + (gRip.x - gRip.z) * 18.0 + o1.w * 2.0;
        vec3 iriTint = 0.5 + 0.5 * cos(iriPhase + vec3(0.0, 2.094, 4.188));
        skyRefl = mix(skyRefl, mix(vec3(0.66, 0.96, 1.0), iriTint, 0.34), wDay * fres * 0.34);

        // Strong enough at grazing angles to paint warm horizon glow across sunset crests, restrained over overview globe
        float fresStrength = mix(0.42, 0.62, wSunset) * mix(0.78, 1.0, wMidRng);
        col = mix(col, skyRefl, clamp(fres * fresStrength, 0.0, 0.72));

        // Gentle midnight aurora ribbon shimmering on dark moonlit ocean limb
        if (wNight > 0.001) {
          float band = sin(nLocal.x * 6.0 + nLocal.y * 2.2 + sin(nLocal.z * 4.2 + t * 0.22) * 1.4 + t * 0.16);
          float curtain = smoothstep(0.35, 0.96, band) * smoothstep(-0.25, 0.75, nLocal.y + 0.2);
          col += vec3(0.22, 0.92, 0.82) * curtain * wNight * (0.20 + 0.75 * fresLimb) * 0.20 * (0.5 + 0.5 * depthNorm);
        }

        // ------------------------------------------------------------------
        // 5. Crisp broken glitter & warm sunset horizon reflection path
        // ------------------------------------------------------------------
        vec3 halfVec = normalize(reflLightDir + viewW);
        float ndhMid = max(dot(nWorld, halfVec), 0.0);
        float ndhFine = max(dot(nGlintW, halfVec), 0.0);

        // Fine silky shimmer mask (high-frequency so orbit view NEVER shows blotchy leopard patches!)
        float gNoiseA = noise3(rotOct1(nLocal) * mix(260.0, 420.0, wClose) + gGlint * 10.0 + vec3(t * 0.65, -t * 0.48, t * 0.42));
        float gNoiseB = noise3(rotOct2(nLocal) * mix(380.0, 740.0, wNear) - gGlint * 8.0 + vec3(-t * 0.52, t * 0.72, -t * 0.36));
        float glitterMix = gNoiseA * 0.56 + gNoiseB * 0.48;
        float glitterBreak = mix(0.62, smoothstep(0.28, 0.82, glitterMix), mix(0.38, 1.0, wMidRng));
        float glitterSharp = smoothstep(0.66, 0.90, glitterMix);

        // Primary sun/moon/sunset-road specular lobes
        float broadSpec = pow(ndhMid, mix(20.0, 32.0, wDay)) * (0.68 + 0.32 * glitterBreak);
        float glitterCore = pow(ndhFine, mix(58.0, 120.0, wDay)) * (0.25 + 1.35 * glitterBreak) * mix(0.55, 1.0, wMidRng);
        float microSpark = pow(ndhFine, 195.0) * glitterSharp * 2.2;

        // Extra warm broken reflection ribbon strictly ahead of the camera down -Z in sunset gameplay!
        float sunsetPathBoost = 0.0;
        if (wSunset > 0.001 && uGameplay > 0.001) {
          vec3 pathHalf = normalize(sunsetVirtDir + viewW);
          float pNdh = max(dot(nGlintW, pathHalf), 0.0);
          float pBase = max(dot(baseNormalW, pathHalf), 0.0);
          // Broad warm shimmer column hugging the center horizon line, carved by choppy ripples!
          float ribbonMask = pow(pBase, 14.0) * smoothstep(0.28, 0.82, o3.w * 0.6 + o4.w * 0.4 + 0.15);
          float pathSpark = pow(pNdh, 42.0) * (0.25 + 1.75 * glitterBreak)
                          + pow(pNdh, 130.0) * glitterSharp * 2.4;
          sunsetPathBoost = (ribbonMask * 0.42 + pathSpark * 1.15) * wSunset * uGameplay;
        }

        // Secondary daytime sunlit ripple sparkle (so looking away from +Z sun in boat.jpg still dances!)
        float dayRippleSpark = 0.0;
        if (wDay > 0.001) {
          vec3 daySkyKey = normalize(vec3(viewW.x * 0.25 - 0.15, 0.58, -0.78));
          vec3 dayHalf = normalize(daySkyKey + viewW);
          float dNdh = max(dot(nGlintW, dayHalf), 0.0);
          dayRippleSpark = (pow(dNdh, 48.0) * 0.34 * glitterBreak + pow(dNdh, 150.0) * 1.25 * glitterSharp) * wDay * wMidRng;
        }

        // Soften sunset specular contrast on orbit so the globe reads glowing & serene, never mottled
        vec3 specDay = vec3(1.0, 0.99, 0.92);
        vec3 specSunset = mix(vec3(1.0, 0.62, 0.44), vec3(1.0, 0.84, 0.62), clamp(glitterCore + microSpark + sunsetPathBoost, 0.0, 1.0));
        vec3 specNight = vec3(0.76, 0.89, 1.0);
        vec3 specCol = specNight * wNight + specSunset * wSunset + specDay * wDay;

        float keyFace = smoothstep(-0.12, 0.24, dot(baseNormalW, reflLightDir));
        float specEnergy = (broadSpec * mix(0.18, 0.14, wSunset) + glitterCore * mix(0.65, 0.48, wSunset) + microSpark * 0.62) * keyFace
                         + sunsetPathBoost
                         + dayRippleSpark;

        col += specCol * specEnergy;

        // Delicate rim glow hugging the outer atmosphere of the water sphere
        vec3 rimNight = vec3(0.32, 0.68, 1.0);
        vec3 rimSunset = vec3(1.0, 0.36, 0.32);
        vec3 rimDay = vec3(0.62, 0.94, 1.0);
        vec3 rimCol = rimNight * wNight + rimSunset * wSunset + rimDay * wDay;
        col += rimCol * fresLimb * (0.28 * wNight + 0.36 * wSunset + 0.22 * wDay) * smoothstep(0.05, 0.4, depth);

        // ------------------------------------------------------------------
        // 6. Rhythmic coastal beach surf — 3 scalloped rolling white waves
        //    washing cleanly in and out along every sandy shoreline!
        // ------------------------------------------------------------------
        float shoreBreak = noise3(nLocal * 56.0 + vec3(0.0, t * 0.14, -t * 0.09));
        float shoreLace = noise3(rotOct1(nLocal) * mix(105.0, 210.0, wClose) + vec3(t * 0.20, -t * 0.14, shoreBreak * 1.8));
        float swashPhase = sin(t * 1.75 + shoreBreak * 2.8);
        float swashOffset = swashPhase * 0.022;
        float eDepth = max(0.0, depth + (shoreBreak - 0.5) * 0.030 + swashOffset);

        // 1) Crisp frothy waterline kiss surging up onto wet sand
        float waterlineKiss = (1.0 - smoothstep(0.0, 0.028, eDepth)) * smoothstep(0.14, 0.52, shoreBreak * 0.55 + shoreLace * 0.55);
        float innerLace = (1.0 - smoothstep(0.0, 0.064, eDepth)) * smoothstep(0.32, 0.68, shoreLace + (1.0 - eDepth * 14.0) * 0.28) * 0.92;

        // 2) Primary advancing coastal wave crest rolling toward the beach
        float surfEnv1 = (1.0 - smoothstep(0.036, 0.20, eDepth)) * smoothstep(0.008, 0.042, eDepth);
        float surfWave1 = smoothstep(0.42, 0.86, sin(eDepth * 52.0 + t * 2.35 + shoreBreak * 2.4));
        float breaker1 = surfEnv1 * surfWave1 * smoothstep(0.24, 0.66, shoreBreak * 0.52 + shoreLace * 0.56) * 0.95;

        // 3) Secondary outer surf swell trailing cleanly behind breaker 1
        float surfEnv2 = (1.0 - smoothstep(0.11, 0.35, eDepth)) * smoothstep(0.06, 0.13, eDepth);
        float surfWave2 = smoothstep(0.50, 0.92, sin(eDepth * 40.0 + t * 2.05 - shoreBreak * 2.1 + 1.8));
        float breaker2 = surfEnv2 * surfWave2 * smoothstep(0.28, 0.74, shoreLace * 0.62 + shoreBreak * 0.45) * 0.68;

        // Crisp shallow sea-glass tint right behind breaking white wave crests for strong beach readability
        float waveShadow = surfEnv1 * (1.0 - smoothstep(0.10, 0.48, sin(eDepth * 52.0 + t * 2.35 + shoreBreak * 2.4))) * 0.16;
        col *= 1.0 - waveShadow * (1.0 - smoothstep(0.002, 0.030, vShore));

        // Subtle pale aqua foamy wash tint right between the rolling breakers
        float surfWash = (1.0 - smoothstep(0.0, 0.18, eDepth)) * (0.14 + 0.12 * surfWave1);
        vec3 washTint = mix(vec3(0.40, 0.74, 0.90), vec3(0.76, 0.97, 0.98), wDay);
        washTint = mix(washTint, vec3(0.95, 0.66, 0.58), wSunset);
        col = mix(col, washTint, surfWash * (1.0 - smoothstep(0.002, 0.030, vShore)));

        float landMask = 1.0 - smoothstep(0.002, 0.032, vShore);
        float foam = clamp(max(max(waterlineKiss, innerLace), max(breaker1, breaker2)), 0.0, 1.0) * landMask;

        vec3 foamDay = vec3(0.96, 0.995, 1.0);
        vec3 foamSunset = mix(vec3(0.98, 0.60, 0.52), vec3(1.0, 0.82, 0.68), ndlBase);
        vec3 foamNight = vec3(0.60, 0.82, 0.98);
        vec3 foamCol = foamNight * wNight + foamSunset * wSunset + foamDay * wDay;
        foamCol *= 0.72 + 0.30 * ndlBase;

        col = mix(col, foamCol, foam * mix(0.76, 0.96, wDay + wSunset * 0.7));

        // Soft highlight roll-off prevents blown-out flat white glitter peaks
        float peak = max(col.r, max(col.g, col.b));
        col = mix(col, col / (1.0 + max(0.0, peak - 0.90) * 0.40), smoothstep(0.90, 1.90, peak));

        // ------------------------------------------------------------------
        // 7. Real shallow transparency so actual 224x160 sandy shelf, dock posts
        //    and partially submerged boat hull show cleanly underneath!
        // ------------------------------------------------------------------
        float shallowAlpha = smoothstep(0.0, 0.032, depth) * mix(0.26, 0.95, smoothstep(0.02, 0.76, depth));
        float deepAlpha = smoothstep(0.62, 1.40, depth) * 0.05;
        float waterAlpha = clamp(shallowAlpha + deepAlpha, 0.0, 1.0);
        // Keep broken white surf & sunlit/peach glitter vivid right over translucent shallows
        float alpha = clamp(max(waterAlpha, max(foam * 0.94, specEnergy * 0.58)), 0.0, 1.0);
        alpha *= 1.0 - smoothstep(0.002, 0.042, vShore);

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  // Render right after opaque terrain/docks/boat and strictly before transparent FX (wake, wind vortices, smoke)
  mesh.renderOrder = -1;

  // Depth-only horizon occluder just beneath the water surface so far-side transparent FX
  // (volcano smoke, lighthouse beams/bulbs, particles, vortices) NEVER draw in front of the ocean curve!
  // Placed in the transparent pass at renderOrder -2 so opaque terrain, boat hull & dock posts render first untouched.
  const occGeo = new THREE.SphereGeometry(GLOBE_RADIUS - 0.14, 96, 64);
  const occMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    transparent: true,
    opacity: 0,
    side: THREE.FrontSide,
  });
  const occluder = new THREE.Mesh(occGeo, occMat);
  occluder.renderOrder = -2;
  occluder.userData.noShadowCast = true;

  return {
    mesh,
    occluder,
    uniforms,
    dispose() {
      geo.dispose();
      mat.dispose();
      occGeo.dispose();
      occMat.dispose();
    },
  };
}
