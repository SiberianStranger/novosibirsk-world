import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type V3 = [number, number, number];

export class DetailBatch {
  private readonly batch = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(material: THREE.Material, geometry: THREE.BufferGeometry, [x, y, z]: V3, rotation = 0) {
    if (!geometry.index) {
      geometry.setIndex(Array.from({ length: geometry.getAttribute('position').count }, (_, i) => i));
    }
    geometry.rotateY(rotation).translate(x, y, z);
    const collection = this.batch.get(material) ?? [];
    collection.push(geometry);
    this.batch.set(material, collection);
  }
  box(material: THREE.Material, center: V3, size: V3, rotation = 0) {
    this.add(material, new THREE.BoxGeometry(...size), center, rotation);
  }
  finish(id: string) {
    const group = new THREE.Group();
    group.name = id;
    for (const [material, parts] of this.batch) {
      const geometry = mergeGeometries(parts);
      parts.forEach(part => part.dispose());
      if (!geometry) throw new Error('Invalid district mesh ' + id);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }
}
