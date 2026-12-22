import * as THREE from 'three';
import type { InputSnapshot } from '../core/input.ts';

export function createWorldScene(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#146a88');
  scene.fog = new THREE.FogExp2('#1c7d9b', 0.032);

  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 120);
  camera.position.set(0, 4.4, 9.2);
  camera.lookAt(0, 0.4, 0);

  // Clean 3-point sunlit lighting
  const hemi = new THREE.HemisphereLight('#d6f6ff', '#2b5848', 1.15);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight('#fff4d4', 2.0);
  sun.position.set(8, 12, 7);
  scene.add(sun);

  const rim = new THREE.DirectionalLight('#7be3ff', 0.65);
  rim.position.set(-7, 4, -8);
  scene.add(rim);

  // Placeholder tiny globe (to be replaced with authored terrain + Blender GLB props)
  const globeGroup = new THREE.Group();
  const ocean = new THREE.Mesh(
    new THREE.IcosahedronGeometry(3.0, 4),
    new THREE.MeshStandardMaterial({
      color: '#2095d8',
      roughness: 0.32,
      metalness: 0.05,
      flatShading: true,
    }),
  );
  globeGroup.add(ocean);

  const islandMat = new THREE.MeshStandardMaterial({
    color: '#6ec45e',
    roughness: 0.88,
    metalness: 0,
    flatShading: true,
  });
  const capPositions: Array<[number, number, number, number]> = [
    [0, 2.7, 0.8, 1.05],
    [2.1, 1.2, 1.4, 0.82],
    [-2.0, 0.9, -1.6, 0.9],
    [0.5, -2.5, 1.3, 0.85],
    [-1.4, -1.8, 1.8, 0.72],
  ];
  for (const [x, y, z, r] of capPositions) {
    const island = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), islandMat);
    island.position.set(x, y, z);
    island.scale.set(1.25, 0.65, 1.15);
    island.lookAt(0, 0, 0);
    globeGroup.add(island);
  }
  scene.add(globeGroup);

  const resize = () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / Math.max(height, 1);
    camera.updateProjectionMatrix();
  };
  resize();

  return {
    scene,
    camera,
    renderer,
    resize,
    update(dt: number, input: InputSnapshot, elapsed: number) {
      globeGroup.rotation.y += (0.2 + input.turn * 1.4) * dt;
      globeGroup.rotation.x += input.forward * 1.1 * dt;
      globeGroup.position.y = Math.sin(elapsed * 1.4) * 0.09;
      renderer.render(scene, camera);
    },
    dispose() {
      renderer.dispose();
    },
  };
}
