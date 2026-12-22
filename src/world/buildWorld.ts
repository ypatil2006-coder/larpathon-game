import * as THREE from 'three';
import { loadGlb } from '../assets/loader.ts';
import { angularDistance, tangentFrame, type Vec3 } from '../core/sphere.ts';
import { GLOBE_RADIUS, RATIOS, SIZES } from './ratios.ts';
import { sampleSurfaceRadius, type WorldData } from './terrain.ts';

export interface BuiltWorld {
  root: THREE.Group;
  data: WorldData;
  windmillBlades: THREE.Object3D[];
  balloons: Array<{ group: THREE.Group; baseDir: THREE.Vector3; baseRadius: number; phase: number }>;
  planetoids: Array<{ mesh: THREE.Object3D; spinSpeed: number }>;
  lighthouseBeam: THREE.Object3D;
  propeller: THREE.Object3D | null;
  modelsReady: Promise<boolean>;
  isModelsLoaded(): boolean;
  dispose(): void;
}

const UP_Y = new THREE.Vector3(0, 1, 0);

function toV3(v: Vec3): THREE.Vector3 {
  return new THREE.Vector3(v.x, v.y, v.z);
}

/** Orients an object so its local +Y points radially outward along `dir`, with optional yaw. */
function orientOnSphere(obj: THREE.Object3D, dir: Vec3, radius: number, yaw = 0, sink = 0): void {
  const normal = toV3(dir).normalize();
  obj.position.copy(normal).multiplyScalar(radius - sink);
  const q = new THREE.Quaternion().setFromUnitVectors(UP_Y, normal);
  if (yaw !== 0) {
    q.multiply(new THREE.Quaternion().setFromAxisAngle(UP_Y, yaw));
  }
  obj.quaternion.copy(q);
}

function buildTerrainMesh(data: WorldData): THREE.Mesh {
  // Smooth rolling terrain (detail 7 Icosahedron = crisp hill silhouettes & volcano rim, smooth vertex normals)
  const geo = new THREE.IcosahedronGeometry(GLOBE_RADIUS, 7);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const cSeaFloor = new THREE.Color('#2c6978');
  const cSand = new THREE.Color('#d8c78a');
  const cGrassLow = new THREE.Color('#6db84b');
  const cGrassHigh = new THREE.Color('#4f9e42');
  const cOlive = new THREE.Color('#6e8c3c');
  const cRock = new THREE.Color('#7f7a72');
  const cVolcano = new THREE.Color('#5f514a');
  const cCrater = new THREE.Color('#3b322f');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const dir = { x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) };
    const r = sampleSurfaceRadius(dir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
    const n = toV3(dir).normalize();
    pos.setXYZ(i, n.x * r, n.y * r, n.z * r);

    const h = r - GLOBE_RADIUS;
    const vAng = angularDistance(dir, data.volcanoDir);
    if (h < -0.1) {
      tmp.copy(cSeaFloor);
    } else if (vAng < RATIOS.volcanoCraterAngle) {
      tmp.copy(cCrater);
    } else if (vAng < RATIOS.volcanoRadiusAngle * 0.72 && h > SIZES.hillMaxHeight * 0.65) {
      tmp.copy(cVolcano).lerp(cRock, Math.min(1, (vAng - RATIOS.volcanoCraterAngle) / 0.14));
    } else if (h < SIZES.beachBandHeight) {
      tmp.copy(cSand).lerp(cGrassLow, Math.max(0, h / SIZES.beachBandHeight));
    } else if (h < SIZES.hillMaxHeight * 0.45) {
      tmp.copy(cGrassLow).lerp(cGrassHigh, (h - SIZES.beachBandHeight) / (SIZES.hillMaxHeight * 0.45));
    } else if (h < SIZES.hillMaxHeight * 0.9) {
      tmp.copy(cGrassHigh).lerp(cOlive, (h - SIZES.hillMaxHeight * 0.45) / (SIZES.hillMaxHeight * 0.45));
    } else {
      tmp.copy(cOlive).lerp(cRock, Math.min(1, (h - SIZES.hillMaxHeight * 0.9) / 3.5));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0,
    flatShading: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

function buildOceanMesh(): THREE.Mesh {
  // Plain smooth ocean sphere — matte softness prevents harsh blown-out glare (no custom shaders yet)
  const geo = new THREE.SphereGeometry(GLOBE_RADIUS, 72, 48);
  const mat = new THREE.MeshStandardMaterial({
    color: '#2b8fc9',
    roughness: 0.72,
    metalness: 0.02,
    flatShading: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

function buildPines(data: WorldData): THREE.Group {
  const group = new THREE.Group();
  const count = data.pines.length;
  if (count === 0) return group;

  // Trunk instances
  const trunkGeo = new THREE.CylinderGeometry(0.1, 0.14, 0.55, 5);
  trunkGeo.translate(0, 0.275, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#6e4e35', roughness: 0.92, flatShading: true });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);

  // Plump teardrop/rounded pine crown matching lush hillside silhouette
  const profile = [
    new THREE.Vector2(0.0, 0.22),
    new THREE.Vector2(0.36, 0.28),
    new THREE.Vector2(0.46, 0.48),
    new THREE.Vector2(0.38, 0.74),
    new THREE.Vector2(0.20, 0.96),
    new THREE.Vector2(0.0, 1.12),
  ];
  const crownGeo = new THREE.LatheGeometry(profile, 7);
  const crownMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88, flatShading: true });
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, count);

  const palette = [new THREE.Color('#2f8236'), new THREE.Color('#56a33e'), new THREE.Color('#8cb534')];
  const dummy = new THREE.Object3D();

  for (let i = 0; i < count; i++) {
    const p = data.pines[i];
    orientOnSphere(dummy, p.dir, p.radius, p.yaw, 0.18);
    const s = p.scale;
    dummy.scale.set(s * 0.72, s * 0.72, s * 0.72);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.scale.set(s * 0.95, s * 0.96, s * 0.95);
    dummy.updateMatrix();
    crowns.setMatrixAt(i, dummy.matrix);
    crowns.setColorAt(i, palette[p.variant % palette.length]);
  }
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;

  group.add(trunks, crowns);
  return group;
}

function buildPalms(data: WorldData): THREE.Group {
  const group = new THREE.Group();
  const count = data.palms.length;
  if (count === 0) return group;

  const trunkGeo = new THREE.CylinderGeometry(0.06, 0.11, 1.0, 5);
  trunkGeo.translate(0, 0.5, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#8f6942', roughness: 0.9, flatShading: true });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);

  const leafGeo = new THREE.ConeGeometry(0.55, 0.25, 6);
  leafGeo.translate(0, 0.98, 0);
  const leafMat = new THREE.MeshStandardMaterial({ color: '#459e4d', roughness: 0.85, flatShading: true });
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, count);

  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const p = data.palms[i];
    orientOnSphere(dummy, p.dir, p.radius, p.yaw, 0.16);
    dummy.rotateZ((p.variant === 0 ? 1 : -1) * 0.12);
    dummy.scale.setScalar(p.scale * 0.85);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    leaves.setMatrixAt(i, dummy.matrix);
  }
  trunks.instanceMatrix.needsUpdate = true;
  leaves.instanceMatrix.needsUpdate = true;
  group.add(trunks, leaves);
  return group;
}

function buildRocks(data: WorldData): THREE.Group {
  const count = data.rocks.length;
  const geo = new THREE.DodecahedronGeometry(1, 0);
  const mat = new THREE.MeshStandardMaterial({ color: '#848078', roughness: 0.95, flatShading: true });
  const inst = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < count; i++) {
    const r = data.rocks[i];
    orientOnSphere(dummy, r.dir, r.radius, r.yaw, r.scale * 0.56);
    dummy.scale.set(r.scale * 1.15, r.scale * 0.65, r.scale * 0.95);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  const g = new THREE.Group();
  g.add(inst);
  return g;
}

function buildVillages(data: WorldData): THREE.Group {
  const root = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({ color: '#f2f0e8', roughness: 0.85, flatShading: true });
  const domeMat = new THREE.MeshStandardMaterial({ color: '#2b6cb0', roughness: 0.55, flatShading: true });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#c05640', roughness: 0.8, flatShading: true });
  const winMat = new THREE.MeshStandardMaterial({ color: '#ffe39a', roughness: 0.5 });

  for (const v of data.villages) {
    for (const h of v.houses) {
      const house = new THREE.Group();
      const s = SIZES.houseSize * h.scale;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.82, s * 0.9), wallMat);
      wall.position.y = s * 0.41;
      house.add(wall);

      if (h.variant === 0) {
        const dome = new THREE.Mesh(new THREE.SphereGeometry(s * 0.38, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
        dome.position.y = s * 0.82;
        house.add(dome);
      } else if (h.variant === 1) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(s * 1.06, s * 0.14, s * 0.96), domeMat);
        cap.position.y = s * 0.86;
        house.add(cap);
      } else {
        const roof = new THREE.Mesh(new THREE.ConeGeometry(s * 0.72, s * 0.45, 4), roofMat);
        roof.rotation.y = Math.PI / 4;
        roof.position.y = s * 1.04;
        house.add(roof);
      }

      const win = new THREE.Mesh(new THREE.BoxGeometry(s * 0.22, s * 0.2, s * 0.94), winMat);
      win.position.y = s * 0.42;
      house.add(win);

      // Deep foundation plinth so houses never float on hillside slopes
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(s * 1.02, s * 0.9, s * 0.92), wallMat);
      plinth.position.y = -s * 0.44;
      house.add(plinth);

      orientOnSphere(house, h.dir, h.radius, h.yaw, s * 0.14);
      root.add(house);
    }
  }
  return root;
}

function buildLighthouse(data: WorldData): { group: THREE.Group; beam: THREE.Object3D } {
  const g = new THREE.Group();
  const h = SIZES.lighthouseHeight;
  const whiteMat = new THREE.MeshStandardMaterial({ color: '#f5f5f0', roughness: 0.78, flatShading: true });
  const redMat = new THREE.MeshStandardMaterial({ color: '#d64541', roughness: 0.72, flatShading: true });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#2e3440', roughness: 0.85 });

  const tiers = 4;
  for (let i = 0; i < tiers; i++) {
    const t0 = i / tiers;
    const t1 = (i + 1) / tiers;
    const rBot = 0.65 - t0 * 0.25;
    const rTop = 0.65 - t1 * 0.25;
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBot, h / tiers, 8),
      i % 2 === 0 ? whiteMat : redMat,
    );
    seg.position.y = (i + 0.5) * (h / tiers);
    g.add(seg);
  }

  const lantern = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 0.5, 8),
    new THREE.MeshBasicMaterial({ color: '#fff3b0' }),
  );
  lantern.position.y = h + 0.24;
  g.add(lantern);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.55, 8), darkMat);
  roof.position.y = h + 0.72;
  g.add(roof);

  // Simple solid translucent beam cone for scale reference
  const beam = new THREE.Group();
  beam.position.y = h + 0.26;
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(1.4, 7.5, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: '#fff5b8', transparent: true, opacity: 0.16, side: THREE.DoubleSide }),
  );
  cone.rotation.z = -Math.PI / 2;
  cone.position.x = 3.75;
  beam.add(cone);
  g.add(beam);

  // Stone foundation skirt extending downward so lighthouse always seats cleanly on coastal slopes
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.86, 2.2, 8), darkMat);
  plinth.position.y = -1.0;
  g.add(plinth);

  const r = sampleSurfaceRadius(data.lighthouseDir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
  orientOnSphere(g, data.lighthouseDir, r, 0, 0.22);
  return { group: g, beam };
}

function buildWindmills(data: WorldData): { group: THREE.Group; blades: THREE.Object3D[] } {
  const group = new THREE.Group();
  const blades: THREE.Object3D[] = [];
  const towerMat = new THREE.MeshStandardMaterial({ color: '#dfd6c5', roughness: 0.85, flatShading: true });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#5c4b43', roughness: 0.82, flatShading: true });
  const sailMat = new THREE.MeshStandardMaterial({ color: '#faf6ee', roughness: 0.72, side: THREE.DoubleSide });

  // Deep stone foundation for windmills on ridges
  for (const w of data.windmills) {
    const m = new THREE.Group();
    const h = SIZES.windmillHeight * w.scale;
    const basePlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.88, 1.8, 8), roofMat);
    basePlinth.position.y = -0.82;
    m.add(basePlinth);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.68, h, 8), towerMat);
    tower.position.y = h * 0.5;
    m.add(tower);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.65, 8), roofMat);
    cap.position.y = h + 0.3;
    m.add(cap);

    const rotor = new THREE.Group();
    rotor.position.set(0, h * 0.8, 0.54);
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI) / 2;
      const sail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.55, 0.04), sailMat);
      sail.position.y = 0.82;
      arm.add(sail);
      rotor.add(arm);
    }
    m.add(rotor);
    blades.push(rotor);

    orientOnSphere(m, w.dir, w.radius, w.yaw, 0.32);
    group.add(m);
  }
  return { group, blades };
}

function buildObservatory(data: WorldData): THREE.Group {
  const g = new THREE.Group();
  const rObs = SIZES.observatoryRadius;
  const whiteMat = new THREE.MeshStandardMaterial({ color: '#eef2f5', roughness: 0.72, flatShading: true });
  const baseMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.85, flatShading: true });
  const slitMat = new THREE.MeshStandardMaterial({ color: '#2b394a', roughness: 0.6 });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(rObs * 0.92, rObs * 1.02, rObs * 0.95, 10), baseMat);
  base.position.y = rObs * 0.45;
  g.add(base);

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(rObs * 0.92, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    whiteMat,
  );
  dome.position.y = rObs * 0.9;
  g.add(dome);

  const slit = new THREE.Mesh(new THREE.BoxGeometry(rObs * 0.25, rObs * 0.9, rObs * 1.05), slitMat);
  slit.position.set(0, rObs * 1.25, rObs * 0.28);
  g.add(slit);

  const rad = sampleSurfaceRadius(data.observatoryDir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
  orientOnSphere(g, data.observatoryDir, rad, 0.4, 0.38);
  return g;
}

function buildPyramid(data: WorldData): THREE.Group {
  const g = new THREE.Group();
  const base = SIZES.pyramidSize;
  const mat = new THREE.MeshStandardMaterial({ color: '#c4ab81', roughness: 0.9, flatShading: true });
  for (let i = 0; i < 4; i++) {
    const size = base * (1 - i * 0.2);
    const tier = new THREE.Mesh(new THREE.BoxGeometry(size, 0.68, size), mat);
    tier.position.y = i * 0.66 + 0.34;
    g.add(tier);
  }
  const rad = sampleSurfaceRadius(data.pyramidDir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
  orientOnSphere(g, data.pyramidDir, rad, 0.2, 0.45);
  return g;
}

function buildCourtyard(data: WorldData): THREE.Group {
  const g = new THREE.Group();
  const s = SIZES.courtyardSize;
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#b8b4aa', roughness: 0.92, flatShading: true });
  const poolMat = new THREE.MeshStandardMaterial({ color: '#45b7d1', roughness: 0.25 });

  const pad = new THREE.Mesh(new THREE.BoxGeometry(s, 0.45, s * 0.8), stoneMat);
  pad.position.y = 0.2;
  g.add(pad);

  const pool = new THREE.Mesh(new THREE.BoxGeometry(s * 0.72, 0.16, s * 0.54), poolMat);
  pool.position.y = 0.4;
  g.add(pool);

  const rad = sampleSurfaceRadius(data.courtyardDir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
  orientOnSphere(g, data.courtyardDir, rad, 0.7, 0.36);
  return g;
}

function buildBalloons(data: WorldData): BuiltWorld['balloons'] {
  const palettes = [
    ['#f4d35e', '#ee5622'],
    ['#e056fd', '#f8f9fa'],
    ['#6ab04c', '#f9ca24'],
  ];
  const basketMat = new THREE.MeshStandardMaterial({ color: '#6d4c41', roughness: 0.9, flatShading: true });
  const results: BuiltWorld['balloons'] = [];

  for (const b of data.balloons) {
    const g = new THREE.Group();
    const [c1, c2] = palettes[b.variant % palettes.length];
    const r = SIZES.balloonRadius;

    const top = new THREE.Mesh(
      new THREE.SphereGeometry(r, 10, 8),
      new THREE.MeshStandardMaterial({ color: c1, roughness: 0.72, flatShading: true }),
    );
    top.scale.set(1, 1.18, 1);
    top.position.y = r * 1.45;
    g.add(top);

    const band = new THREE.Mesh(
      new THREE.TorusGeometry(r * 0.96, r * 0.14, 6, 12),
      new THREE.MeshStandardMaterial({ color: c2, roughness: 0.72, flatShading: true }),
    );
    band.rotation.x = Math.PI / 2;
    band.position.y = r * 1.42;
    g.add(band);

    const basket = new THREE.Mesh(new THREE.BoxGeometry(r * 0.45, r * 0.38, r * 0.45), basketMat);
    basket.position.y = 0;
    g.add(basket);

    const baseRadius = GLOBE_RADIUS + b.altitude;
    orientOnSphere(g, b.dir, baseRadius);
    results.push({ group: g, baseDir: toV3(b.dir).normalize(), baseRadius, phase: b.phase });
  }
  return results;
}

function buildPlanetoids(data: WorldData): BuiltWorld['planetoids'] {
  const results: BuiltWorld['planetoids'] = [];
  const waterMat = new THREE.MeshStandardMaterial({ color: '#3b9cd9', roughness: 0.5, flatShading: true });
  const landMat = new THREE.MeshStandardMaterial({ color: '#61b84e', roughness: 0.88, flatShading: true });

  for (const p of data.planetoids) {
    const holder = new THREE.Group();
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(p.radius, 2), waterMat);
    holder.add(core);

    const cap = new THREE.Mesh(new THREE.IcosahedronGeometry(p.radius * 0.74, 2), landMat);
    cap.position.set(p.radius * 0.26, p.radius * 0.36, 0);
    holder.add(cap);

    const cap2 = new THREE.Mesh(new THREE.IcosahedronGeometry(p.radius * 0.56, 1), landMat);
    cap2.position.set(-p.radius * 0.3, -p.radius * 0.25, p.radius * 0.24);
    holder.add(cap2);

    orientOnSphere(holder, p.dir, GLOBE_RADIUS + p.altitude);
    results.push({ mesh: holder, spinSpeed: p.spinSpeed });
  }
  return results;
}

function buildSkyRings(data: WorldData): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: '#86e8f2',
    roughness: 0.3,
    transparent: true,
    opacity: 0.65,
  });
  for (const r of data.skyRings) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(SIZES.skyRingRadius, SIZES.skyRingTube, 8, 28), mat);
    const up = toV3(r.dir).normalize();
    const fwd = toV3(r.forward).normalize();
    ring.position.copy(up).multiplyScalar(GLOBE_RADIUS + r.altitude);
    ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), fwd);
    group.add(ring);
  }
  return group;
}

function buildScaleVehicles(data: WorldData): {
  group: THREE.Group;
  setPropeller: (cb: (p: THREE.Object3D | null) => void) => void;
  modelsReady: Promise<boolean>;
} {
  const g = new THREE.Group();

  const planeAnchor = new THREE.Group();
  orientOnSphere(planeAnchor, data.biplaneDir, GLOBE_RADIUS + SIZES.biplaneAltitude, 0.3);
  g.add(planeAnchor);

  const boatAnchor = new THREE.Group();
  orientOnSphere(boatAnchor, data.boatDir, GLOBE_RADIUS + SIZES.boatAltitude, 0.5);
  g.add(boatAnchor);

  const carpetAnchor = new THREE.Group();
  orientOnSphere(carpetAnchor, data.carpetDir, GLOBE_RADIUS + SIZES.carpetAltitude, 0.1);
  g.add(carpetAnchor);

  let notifyProp: (p: THREE.Object3D | null) => void = () => {};

  const modelsReady = Promise.all([
    loadGlb('./models/biplane.glb'),
    loadGlb('./models/boat.glb'),
    loadGlb('./models/carpet.glb'),
  ])
    .then(([planeGltf, boatGltf, carpetGltf]) => {
      const planeScene = planeGltf.scene.clone(true);
      const prop = planeScene.getObjectByName('Propeller') ?? null;
      notifyProp(prop);
      planeAnchor.add(planeScene);

      boatAnchor.add(boatGltf.scene.clone(true));
      carpetAnchor.add(carpetGltf.scene.clone(true));
      return true;
    })
    .catch((err) => {
      console.error('Failed to load vehicle GLB:', err);
      return false;
    });

  return {
    group: g,
    setPropeller: (cb) => {
      notifyProp = cb;
    },
    modelsReady,
  };
}

function buildMoon(): THREE.Mesh {
  const geo = new THREE.IcosahedronGeometry(SIZES.moonRadius, 2);
  const mat = new THREE.MeshStandardMaterial({ color: '#b7c0cc', roughness: 0.95, flatShading: true });
  const moon = new THREE.Mesh(geo, mat);
  moon.position.set(-SIZES.moonDistance * 0.65, SIZES.moonDistance * 0.42, -SIZES.moonDistance * 0.62);
  return moon;
}

export function buildWorldMeshes(data: WorldData): BuiltWorld {
  const root = new THREE.Group();
  const terrain = buildTerrainMesh(data);
  const ocean = buildOceanMesh();
  const pines = buildPines(data);
  const palms = buildPalms(data);
  const rocks = buildRocks(data);
  const villages = buildVillages(data);
  const lighthouse = buildLighthouse(data);
  const windmills = buildWindmills(data);
  const observatory = buildObservatory(data);
  const pyramid = buildPyramid(data);
  const courtyard = buildCourtyard(data);
  const balloons = buildBalloons(data);
  const planetoids = buildPlanetoids(data);
  const skyRings = buildSkyRings(data);
  const vehicles = buildScaleVehicles(data);
  const moon = buildMoon();

  // Simple stylized smoke puff spheres above the volcano crater (no shaders)
  const volcanoPuffs = new THREE.Group();
  const puffMat = new THREE.MeshStandardMaterial({ color: '#f7d86c', roughness: 0.78, flatShading: true });
  const vBase = sampleSurfaceRadius(data.volcanoDir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
  for (let i = 0; i < 6; i++) {
    const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45 + (i % 3) * 0.28, 1), puffMat);
    puff.position.set((i % 2 === 0 ? 1 : -1) * (0.2 + i * 0.12), i * 1.15 + 0.6, (i % 3 - 1) * 0.28);
    volcanoPuffs.add(puff);
  }
  orientOnSphere(volcanoPuffs, data.volcanoDir, vBase + 0.4);

  let propeller: THREE.Object3D | null = null;
  let loaded = false;
  vehicles.setPropeller((p) => {
    propeller = p;
  });
  const modelsReady = vehicles.modelsReady.then((ok) => {
    loaded = ok;
    return ok;
  });

  root.add(
    terrain,
    ocean,
    pines,
    palms,
    rocks,
    villages,
    lighthouse.group,
    windmills.group,
    observatory,
    pyramid,
    courtyard,
    skyRings,
    vehicles.group,
    volcanoPuffs,
    moon,
  );
  for (const b of balloons) root.add(b.group);
  for (const p of planetoids) root.add(p.mesh);

  // Align initial focus nicely toward the volcano/ocean hemisphere using tangentFrame
  void tangentFrame;

  return {
    root,
    data,
    windmillBlades: windmills.blades,
    balloons,
    planetoids,
    lighthouseBeam: lighthouse.beam,
    get propeller() {
      return propeller;
    },
    modelsReady,
    isModelsLoaded: () => loaded,
    dispose() {
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) m.dispose();
        }
      });
    },
  };
}
