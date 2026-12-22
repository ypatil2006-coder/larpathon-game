import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const cache = new Map<string, Promise<GLTF>>();

export function loadGlb(path: string): Promise<GLTF> {
  const existing = cache.get(path);
  if (existing) return existing;

  const task = new Promise<GLTF>((resolve, reject) => {
    loader.load(path, resolve, undefined, reject);
  });
  cache.set(path, task);
  return task;
}

export function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.geometry.dispose();
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of materials) {
      mat.dispose();
    }
  });
}
