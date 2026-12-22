import * as THREE from 'three';
import type { VehicleMode } from '../core/storage.ts';

export interface VehicleRig {
  root: THREE.Group;
  setMode(mode: VehicleMode): void;
  update(time: number, speed: number, mode: VehicleMode, boosted: boolean): void;
}

function buildBiplane(): { group: THREE.Group; propeller: THREE.Object3D; scarf: THREE.Object3D } {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#fff3de', roughness: 0.55, flatShading: true });
  const accentMat = new THREE.MeshStandardMaterial({ color: '#ff6f59', roughness: 0.45, flatShading: true });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#7a4f33', roughness: 0.85, flatShading: true });
  const glassMat = new THREE.MeshStandardMaterial({ color: '#9ee8ff', roughness: 0.15, metalness: 0.25 });

  // Fuselage pointing along +Z (forward)
  const fuselage = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.3, 1.05), bodyMat);
  fuselage.position.set(0, 0, -0.05);
  g.add(fuselage);

  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.32, 0.26), accentMat);
  nose.position.set(0, 0, 0.52);
  g.add(nose);

  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.55, 6), bodyMat);
  tail.rotation.x = -Math.PI / 2;
  tail.position.set(0, 0.02, -0.82);
  g.add(tail);

  // Twin wings
  const topWing = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.06, 0.38), bodyMat);
  topWing.position.set(0, 0.28, 0.14);
  g.add(topWing);

  const topStripe = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.065, 0.08), accentMat);
  topStripe.position.set(0, 0.28, 0.24);
  g.add(topStripe);

  const botWing = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.055, 0.34), bodyMat);
  botWing.position.set(0, -0.1, 0.12);
  g.add(botWing);

  // Wing struts
  for (const sx of [-0.52, 0.52]) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.4, 5), woodMat);
    strut.position.set(sx, 0.09, 0.14);
    g.add(strut);
  }

  // Tail fins
  const hTail = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.045, 0.22), accentMat);
  hTail.position.set(0, 0.06, -0.78);
  g.add(hTail);

  const vTail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.32, 0.24), accentMat);
  vTail.position.set(0, 0.2, -0.78);
  g.add(vTail);

  // Cockpit glass + tiny pilot head + scarf
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.14), glassMat);
  windshield.position.set(0, 0.2, -0.04);
  g.add(windshield);

  const pilot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), woodMat);
  pilot.position.set(0, 0.22, -0.2);
  g.add(pilot);

  const scarf = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.03, 0.48),
    new THREE.MeshStandardMaterial({ color: '#5ce1e6', emissive: '#1e8894', emissiveIntensity: 0.45, roughness: 0.7 }),
  );
  scarf.position.set(0.02, 0.22, -0.46);
  g.add(scarf);

  // Spinning propeller
  const propeller = new THREE.Group();
  propeller.position.set(0, 0, 0.67);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.06, 0.03), woodMat);
  propeller.add(blade);
  const hub = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), accentMat);
  propeller.add(hub);
  g.add(propeller);

  // Landing wheels
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#2b2d42', roughness: 0.9 });
  for (const sx of [-0.22, 0.22]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 5), woodMat);
    leg.position.set(sx, -0.22, 0.18);
    g.add(leg);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 8), wheelMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(sx, -0.32, 0.18);
    g.add(wheel);
  }

  return { group: g, propeller, scarf };
}

function buildBoat(): { group: THREE.Group; lanternLight: THREE.Mesh; wake: THREE.Mesh } {
  const g = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color: '#b86f42', roughness: 0.78, flatShading: true });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#f4f8fc', roughness: 0.55, flatShading: true });
  const blueMat = new THREE.MeshStandardMaterial({ color: '#2b8cc4', roughness: 0.5, flatShading: true });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.22, 1.05), hullMat);
  hull.position.set(0, 0.06, -0.04);
  g.add(hull);

  const bow = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.5, 4), hullMat);
  bow.rotation.x = Math.PI / 2;
  bow.rotation.y = Math.PI / 4;
  bow.scale.set(1.2, 1, 0.58);
  bow.position.set(0, 0.06, 0.66);
  g.add(bow);

  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.05, 0.96), trimMat);
  deck.position.set(0, 0.17, -0.04);
  g.add(deck);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 0.38), trimMat);
  cabin.position.set(0, 0.34, -0.14);
  g.add(cabin);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.06, 0.44), blueMat);
  roof.position.set(0, 0.52, -0.14);
  g.add(roof);

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.72, 6), hullMat);
  mast.position.set(0, 0.62, 0.18);
  g.add(mast);

  const lanternLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 8, 6),
    new THREE.MeshBasicMaterial({ color: '#ffe285' }),
  );
  lanternLight.position.set(0, 0.76, 0.32);
  g.add(lanternLight);

  const wake = new THREE.Mesh(
    new THREE.RingGeometry(0.35, 0.68, 12, 1, -Math.PI * 0.7, Math.PI * 1.4),
    new THREE.MeshBasicMaterial({ color: '#e6faff', transparent: true, opacity: 0.42, side: THREE.DoubleSide }),
  );
  wake.rotation.x = -Math.PI / 2;
  wake.position.set(0, -0.04, -0.58);
  g.add(wake);

  return { group: g, lanternLight, wake };
}

function buildCarpet(): { group: THREE.Group; carpetMesh: THREE.Mesh; tassels: THREE.Object3D[] } {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: '#7e57c2',
    emissive: '#3f206f',
    emissiveIntensity: 0.45,
    roughness: 0.65,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  const carpetMesh = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.06, 1.32), mat);
  g.add(carpetMesh);

  const border = new THREE.Mesh(
    new THREE.BoxGeometry(0.98, 0.04, 1.38),
    new THREE.MeshStandardMaterial({ color: '#ffd166', emissive: '#a17410', emissiveIntensity: 0.35, roughness: 0.5 }),
  );
  border.position.y = -0.01;
  g.add(border);

  const diamond = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.18, 0),
    new THREE.MeshStandardMaterial({ color: '#80f2ff', emissive: '#2cb3d4', emissiveIntensity: 0.75, roughness: 0.2 }),
  );
  diamond.scale.set(1.2, 0.35, 1.6);
  diamond.position.y = 0.06;
  g.add(diamond);

  const rider = new THREE.Mesh(
    new THREE.ConeGeometry(0.16, 0.42, 6),
    new THREE.MeshStandardMaterial({ color: '#fff3de', roughness: 0.7, flatShading: true }),
  );
  rider.position.set(0, 0.25, -0.04);
  g.add(rider);

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 8, 6),
    new THREE.MeshStandardMaterial({ color: '#f2c19c', roughness: 0.7 }),
  );
  head.position.set(0, 0.52, -0.04);
  g.add(head);

  const tasselMat = new THREE.MeshBasicMaterial({ color: '#ffd166' });
  const tassels: THREE.Object3D[] = [];
  for (const [tx, tz] of [
    [-0.48, -0.7],
    [0.48, -0.7],
    [-0.48, 0.7],
    [0.48, 0.7],
  ]) {
    const t = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.18, 5), tasselMat);
    t.rotation.x = -Math.PI / 2;
    t.position.set(tx, -0.02, tz);
    g.add(t);
    tassels.push(t);
  }

  return { group: g, carpetMesh, tassels };
}

export function createVehicleRig(): VehicleRig {
  const root = new THREE.Group();
  const biplane = buildBiplane();
  const boat = buildBoat();
  const carpet = buildCarpet();

  root.add(biplane.group);
  root.add(boat.group);
  root.add(carpet.group);

  const setMode = (mode: VehicleMode) => {
    biplane.group.visible = mode === 'biplane';
    boat.group.visible = mode === 'boat';
    carpet.group.visible = mode === 'carpet';
  };
  setMode('biplane');

  return {
    root,
    setMode,
    update(time, speed, mode, boosted) {
      if (mode === 'biplane') {
        biplane.propeller.rotation.z += (boosted ? 42 : 24 + speed * 25) * 0.016;
        biplane.scarf.rotation.y = Math.sin(time * 16) * 0.22;
        biplane.scarf.rotation.x = Math.cos(time * 12) * 0.1;
        biplane.group.position.y = Math.sin(time * 3.8) * 0.06;
      } else if (mode === 'boat') {
        boat.group.rotation.z = Math.sin(time * 2.5) * 0.07;
        boat.group.rotation.x = Math.cos(time * 1.9) * 0.04;
        const s = 0.85 + Math.sin(time * 5.0) * 0.18 + speed * 0.8;
        boat.wake.scale.set(s, s, 1);
      } else {
        carpet.group.position.y = Math.sin(time * 2.8) * 0.12;
        carpet.group.rotation.x = Math.sin(time * 2.2) * 0.06;
        carpet.tassels.forEach((t, i) => {
          t.rotation.z = Math.sin(time * 9 + i) * 0.25;
        });
      }
    },
  };
}
