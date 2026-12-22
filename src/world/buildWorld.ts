import * as THREE from 'three';
import { loadGlb } from '../assets/loader.ts';
import { angularDistance, type Vec3 } from '../core/sphere.ts';
import { GLOBE_RADIUS, RATIOS, SIZES } from './ratios.ts';
import type { CheckpointRoute } from './routes.ts';
import { sampleSurfaceRadius, type WorldData } from './terrain.ts';

export interface BuiltWorld {
  root: THREE.Group;
  data: WorldData;
  windmillBlades: THREE.Object3D[];
  balloons: Array<{ group: THREE.Group; baseDir: THREE.Vector3; baseRadius: number; phase: number }>;
  planetoids: Array<{ mesh: THREE.Object3D; spinSpeed: number }>;
  lighthouseBeam: THREE.Object3D;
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

/** Orients local +Y along `dir` and local +Z toward tangent `forward`. */
function orientWithForward(obj: THREE.Object3D, dir: Vec3, forward: Vec3, radius: number): void {
  const up = toV3(dir).normalize();
  const fwd = toV3(forward).clone().addScaledVector(up, -toV3(forward).dot(up)).normalize();
  const right = new THREE.Vector3().crossVectors(up, fwd).normalize();
  const m = new THREE.Matrix4().makeBasis(right, up, fwd);
  obj.quaternion.setFromRotationMatrix(m);
  obj.position.copy(up).multiplyScalar(radius);
}

function buildTerrainMesh(data: WorldData): THREE.Mesh {
  const geo = new THREE.IcosahedronGeometry(GLOBE_RADIUS, 7);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const cSeaFloor = new THREE.Color('#2c6b7c');
  const cSand = new THREE.Color('#dfd096');
  const cGrassLow = new THREE.Color('#6dbe4d');
  const cGrassHigh = new THREE.Color('#4d9d40');
  const cOlive = new THREE.Color('#708d3c');
  const cRock = new THREE.Color('#7d776f');
  const cVolcano = new THREE.Color('#605049');
  const cCrater = new THREE.Color('#3b312d');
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
    } else if (vAng < RATIOS.volcanoCraterAngle * 1.15) {
      tmp.copy(cCrater);
    } else if (vAng < RATIOS.volcanoRadiusAngle * 0.72 && h > SIZES.hillMaxHeight * 0.65) {
      tmp.copy(cVolcano).lerp(cRock, Math.min(1, (vAng - RATIOS.volcanoCraterAngle) / 0.14));
    } else if (h < SIZES.beachBandHeight) {
      tmp.copy(cSand).lerp(cGrassLow, Math.max(0, h / SIZES.beachBandHeight));
    } else if (h < SIZES.hillMaxHeight * 0.45) {
      tmp.copy(cGrassLow).lerp(cGrassHigh, (h - SIZES.beachBandHeight) / (SIZES.hillMaxHeight * 0.45));
    } else if (h < SIZES.hillMaxHeight * 0.92) {
      tmp.copy(cGrassHigh).lerp(cOlive, (h - SIZES.hillMaxHeight * 0.45) / (SIZES.hillMaxHeight * 0.45));
    } else {
      tmp.copy(cOlive).lerp(cRock, Math.min(1, (h - SIZES.hillMaxHeight * 0.92) / 3.2));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0,
      flatShading: false,
    }),
  );
}

function buildOceanMesh(): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.SphereGeometry(GLOBE_RADIUS, 72, 48),
    new THREE.MeshStandardMaterial({
      color: '#2b8fc9',
      roughness: 0.78,
      metalness: 0.02,
      flatShading: false,
    }),
  );
}

function buildPines(data: WorldData): THREE.Group {
  const group = new THREE.Group();
  const count = data.pines.length;
  if (count === 0) return group;

  const trunkGeo = new THREE.CylinderGeometry(0.1, 0.14, 0.55, 5);
  trunkGeo.translate(0, 0.275, 0);
  const trunks = new THREE.InstancedMesh(
    trunkGeo,
    new THREE.MeshStandardMaterial({ color: '#6e4e35', roughness: 0.92, flatShading: true }),
    count,
  );

  const profile = [
    new THREE.Vector2(0.0, 0.22),
    new THREE.Vector2(0.36, 0.28),
    new THREE.Vector2(0.46, 0.48),
    new THREE.Vector2(0.38, 0.74),
    new THREE.Vector2(0.2, 0.96),
    new THREE.Vector2(0.0, 1.12),
  ];
  const crowns = new THREE.InstancedMesh(
    new THREE.LatheGeometry(profile, 7),
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88, flatShading: true }),
    count,
  );

  const palette = [new THREE.Color('#2f8236'), new THREE.Color('#56a33e'), new THREE.Color('#8cb534')];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const p = data.pines[i];
    orientOnSphere(dummy, p.dir, p.radius, p.yaw, 0.2);
    const s = p.scale;
    dummy.scale.set(s * 0.72, s * 0.72, s * 0.72);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.scale.set(s * 0.96, s * 0.96, s * 0.96);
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

function buildBushes(data: WorldData): THREE.InstancedMesh {
  const geo = new THREE.IcosahedronGeometry(0.6, 1);
  const inst = new THREE.InstancedMesh(
    geo,
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92, flatShading: true }),
    data.bushes.length,
  );
  const palette = [new THREE.Color('#4d943b'), new THREE.Color('#6fb042'), new THREE.Color('#80a63b')];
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

function buildRocks(data: WorldData): THREE.InstancedMesh {
  const inst = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ color: '#848078', roughness: 0.95, flatShading: true }),
    data.rocks.length,
  );
  const dummy = new THREE.Object3D();
  for (let i = 0; i < data.rocks.length; i++) {
    const r = data.rocks[i];
    orientOnSphere(dummy, r.dir, r.radius, r.yaw, r.scale * 0.56);
    dummy.scale.set(r.scale * 1.15, r.scale * 0.65, r.scale * 0.95);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  return inst;
}

function buildCourtyard(data: WorldData): THREE.Group {
  const g = new THREE.Group();
  const s = SIZES.courtyardSize;
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#b8b4aa', roughness: 0.92, flatShading: true });
  const poolMat = new THREE.MeshStandardMaterial({ color: '#45b7d1', roughness: 0.25 });
  const pad = new THREE.Mesh(new THREE.BoxGeometry(s, 0.9, s * 0.8), stoneMat);
  pad.position.y = 0.05;
  const pool = new THREE.Mesh(new THREE.BoxGeometry(s * 0.72, 0.16, s * 0.54), poolMat);
  pool.position.y = 0.45;
  g.add(pad, pool);
  const rad = sampleSurfaceRadius(data.courtyardDir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
  orientOnSphere(g, data.courtyardDir, rad, 0.7, 0.2);
  return g;
}

function buildDocks(data: WorldData): THREE.Group {
  const group = new THREE.Group();
  const plankMat = new THREE.MeshStandardMaterial({ color: '#8d623b', roughness: 0.88, flatShading: true });
  const postMat = new THREE.MeshStandardMaterial({ color: '#5c3c24', roughness: 0.9, flatShading: true });
  const lanternMat = new THREE.MeshBasicMaterial({ color: '#ffe394' });

  for (const v of data.villages) {
    const d = new THREE.Group();
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.16, 2.8), plankMat);
    deck.position.y = 0.22;
    d.add(deck);
    for (const px of [-0.4, 0.4]) {
      for (const pz of [-1.0, 0.0, 1.0]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.2, 6), postMat);
        post.position.set(px, -0.2, pz);
        d.add(post);
      }
    }
    const postLantern = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), lanternMat);
    postLantern.position.set(0.4, 0.55, 1.0);
    d.add(postLantern);

    orientWithForward(d, v.dockDir, v.dockForward, GLOBE_RADIUS + 0.05);
    group.add(d);
  }
  return group;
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
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(r * 0.96, r * 0.14, 6, 12),
      new THREE.MeshStandardMaterial({ color: c2, roughness: 0.72, flatShading: true }),
    );
    band.rotation.x = Math.PI / 2;
    band.position.y = r * 1.42;
    const basket = new THREE.Mesh(new THREE.BoxGeometry(r * 0.45, r * 0.38, r * 0.45), basketMat);
    g.add(top, band, basket);

    const baseRadius = GLOBE_RADIUS + b.altitude;
    orientOnSphere(g, b.dir, baseRadius);
    results.push({ group: g, baseDir: toV3(b.dir).normalize(), baseRadius, phase: b.phase });
  }
  return results;
}

function buildPlanetoids(data: WorldData): BuiltWorld['planetoids'] {
  const results: BuiltWorld['planetoids'] = [];
  const waterMat = new THREE.MeshStandardMaterial({ color: '#3b9cd9', roughness: 0.65, flatShading: true });
  const landMat = new THREE.MeshStandardMaterial({ color: '#61b84e', roughness: 0.9, flatShading: true });
  const geoCore = new THREE.IcosahedronGeometry(1, 2);
  const geoCap = new THREE.IcosahedronGeometry(0.74, 1);
  for (const p of data.planetoids) {
    const holder = new THREE.Group();
    const core = new THREE.Mesh(geoCore, waterMat);
    core.scale.setScalar(p.radius);
    const cap = new THREE.Mesh(geoCap, landMat);
    cap.scale.setScalar(p.radius);
    cap.position.set(p.radius * 0.26, p.radius * 0.36, 0);
    const cap2 = new THREE.Mesh(geoCap, landMat);
    cap2.scale.setScalar(p.radius * 0.72);
    cap2.position.set(-p.radius * 0.3, -p.radius * 0.25, p.radius * 0.24);
    holder.add(core, cap, cap2);
    orientOnSphere(holder, p.dir, GLOBE_RADIUS + p.altitude);
    results.push({ mesh: holder, spinSpeed: p.spinSpeed });
  }
  return results;
}

function buildRouteGroup(route: CheckpointRoute): THREE.Group {
  const g = new THREE.Group();

  // 1. Guiding sky rings (tight chain in front of biplane)
  const ringMat = new THREE.MeshStandardMaterial({
    color: '#7ef0fa',
    roughness: 0.28,
    transparent: true,
    opacity: 0.78,
  });
  const ringGeo = new THREE.TorusGeometry(SIZES.skyRingRadius * 0.85, SIZES.skyRingTube * 1.1, 8, 28);
  for (const r of route.rings) {
    const m = new THREE.Mesh(ringGeo, ringMat);
    orientWithForward(m, r.dir, r.forward, GLOBE_RADIUS + r.altitude);
    g.add(m);
  }

  // 2. Guiding cove lanterns (warm floating paper lanterns for boat)
  const lanternMat = new THREE.MeshStandardMaterial({
    color: '#ffd166',
    emissive: '#ffaa22',
    emissiveIntensity: 0.65,
    roughness: 0.4,
  });
  const lGeo = new THREE.CylinderGeometry(0.45, 0.38, 0.72, 8);
  const lRimGeo = new THREE.TorusGeometry(0.95, 0.06, 6, 20);
  const lRimMat = new THREE.MeshBasicMaterial({ color: '#fff3c4', transparent: true, opacity: 0.55 });
  for (const l of route.lanterns) {
    const holder = new THREE.Group();
    holder.add(new THREE.Mesh(lGeo, lanternMat));
    const ring = new THREE.Mesh(lRimGeo, lRimMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.32;
    holder.add(ring);
    orientOnSphere(holder, l.dir, GLOBE_RADIUS + l.altitude);
    g.add(holder);
  }

  // 3. Guiding starlight wisps (violet diamonds for carpet)
  const wispMat = new THREE.MeshStandardMaterial({
    color: '#d4a6ff',
    emissive: '#9b59d0',
    emissiveIntensity: 0.55,
    roughness: 0.25,
  });
  const wGeo = new THREE.OctahedronGeometry(0.72, 0);
  for (const w of route.wisps) {
    const m = new THREE.Mesh(wGeo, wispMat);
    m.scale.set(0.85, 1.35, 0.85);
    orientOnSphere(m, w.dir, GLOBE_RADIUS + w.altitude);
    g.add(m);
  }

  // Subtle connecting guide line dots between consecutive rings so the user spots the path immediately
  const dotMat = new THREE.MeshBasicMaterial({ color: '#dcfbff', transparent: true, opacity: 0.7 });
  const dotGeo = new THREE.SphereGeometry(0.18, 6, 6);
  for (const chain of [route.rings, route.lanterns, route.wisps]) {
    for (let i = 1; i < chain.length; i++) {
      const a = chain[i - 1];
      const b = chain[i];
      for (let s = 1; s <= 2; s++) {
        const t = s / 3;
        const dir = toV3(a.dir).lerp(toV3(b.dir), t).normalize();
        const alt = a.altitude + (b.altitude - a.altitude) * t;
        const dot = new THREE.Mesh(dotGeo, dotMat);
        dot.position.copy(dir).multiplyScalar(GLOBE_RADIUS + alt);
        g.add(dot);
      }
    }
  }

  return g;
}

export function buildWorldMeshes(data: WorldData, initialRoute: CheckpointRoute): BuiltWorld {
  const root = new THREE.Group();
  const terrain = buildTerrainMesh(data);
  const ocean = buildOceanMesh();
  const pines = buildPines(data);
  const bushes = buildBushes(data);
  const rocks = buildRocks(data);
  const courtyard = buildCourtyard(data);
  const docks = buildDocks(data);
  const balloons = buildBalloons(data);
  const planetoids = buildPlanetoids(data);

  // Volcano smoke puffs
  const volcanoPuffs = new THREE.Group();
  const puffMat = new THREE.MeshStandardMaterial({ color: '#f7d86c', roughness: 0.78, flatShading: true });
  const vBase = sampleSurfaceRadius(data.volcanoDir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
  for (let i = 0; i < 6; i++) {
    const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45 + (i % 3) * 0.28, 1), puffMat);
    puff.position.set((i % 2 === 0 ? 1 : -1) * (0.2 + i * 0.12), i * 1.15 + 0.6, ((i % 3) - 1) * 0.28);
    volcanoPuffs.add(puff);
  }
  orientOnSphere(volcanoPuffs, data.volcanoDir, vBase + 0.4);

  // Rotating lighthouse beam placeholder (sits atop Blender lighthouse.glb)
  const lighthouseBeam = new THREE.Group();
  const beamHolder = new THREE.Group();
  const beamCone = new THREE.Mesh(
    new THREE.ConeGeometry(1.4, 7.5, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: '#fff5b8', transparent: true, opacity: 0.18, side: THREE.DoubleSide }),
  );
  beamCone.rotation.z = -Math.PI / 2;
  beamCone.position.x = 3.75;
  lighthouseBeam.add(beamCone);
  lighthouseBeam.position.y = 4.55;
  beamHolder.add(lighthouseBeam);
  const lhRad = sampleSurfaceRadius(data.lighthouseDir, data.noiseOffsets, data.seaLevelThreshold, data.volcanoDir);
  orientOnSphere(beamHolder, data.lighthouseDir, lhRad, 0, 0.15);

  const glbAnchor = new THREE.Group();
  const routeHolder = new THREE.Group();
  routeHolder.add(buildRouteGroup(initialRoute));

  root.add(terrain, ocean, pines, bushes, rocks, courtyard, docks, volcanoPuffs, beamHolder, glbAnchor, routeHolder);
  for (const b of balloons) root.add(b.group);
  for (const p of planetoids) root.add(p.mesh);

  const windmillBlades: THREE.Object3D[] = [];
  let propeller: THREE.Object3D | null = null;
  let loaded = false;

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

      const boatObj = boat.scene.clone(true);
      orientWithForward(boatObj, data.boatDir, data.boatForward, GLOBE_RADIUS + SIZES.boatAltitude);
      glbAnchor.add(boatObj);

      const carpetObj = carpet.scene.clone(true);
      orientWithForward(carpetObj, data.carpetDir, data.carpetForward, GLOBE_RADIUS + SIZES.carpetAltitude);
      glbAnchor.add(carpetObj);

      // Lighthouse
      const lhObj = lighthouse.scene.clone(true);
      orientOnSphere(lhObj, data.lighthouseDir, lhRad, 0, 0.15);
      glbAnchor.add(lhObj);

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

      // Coastal village cottages (Blender beveled white/blue-dome + terracotta roofs)
      for (const v of data.villages) {
        for (const h of v.houses) {
          const model = (h.variant === 0 ? houseDome : houseCottage).scene.clone(true);
          model.scale.setScalar(h.scale);
          orientOnSphere(model, h.dir, h.radius, h.yaw, 0.1);
          glbAnchor.add(model);
        }
      }

      // Coastal Blender palms
      for (const p of data.palms) {
        const pm = palm.scene.clone(true);
        pm.scale.setScalar(p.scale);
        orientOnSphere(pm, p.dir, p.radius, p.yaw, 0.16);
        glbAnchor.add(pm);
      }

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
    windmillBlades,
    balloons,
    planetoids,
    lighthouseBeam,
    get propeller() {
      return propeller;
    },
    setRoute(route: CheckpointRoute) {
      while (routeHolder.children.length > 0) {
        routeHolder.remove(routeHolder.children[0]);
      }
      routeHolder.add(buildRouteGroup(route));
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
