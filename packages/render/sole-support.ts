import { Vector3, type Object3D, type SkinnedMesh } from 'three';

// The rest-pose soles occupy only a small fraction of the skinned mesh.
export function soleSamples(mesh: SkinnedMesh) {
  const cells = new Map<string, { index: number; y: number }>();
  const vector = new Vector3();
  const positions = mesh.geometry.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    mesh.getVertexPosition(i, vector).applyMatrix4(mesh.matrixWorld);
    if (vector.y > 0.046) continue;
    const key = `${Math.floor(vector.x / 0.028)},${Math.floor(vector.z / 0.028)}`;
    if (vector.y < (cells.get(key)?.y ?? Infinity)) cells.set(key, { index: i, y: vector.y });
  }
  return [...cells.values()].map(sample => sample.index);
}

export function fitSolesToTerrain(root: Object3D, mesh: SkinnedMesh, indices: readonly number[],
    ground: (x: number, z: number) => number, support: number) {
  root.updateMatrixWorld(true);
  const vertex = new Vector3();
  let lift = 0;
  for (const index of indices) {
    mesh.getVertexPosition(index, vertex).applyMatrix4(mesh.matrixWorld);
    const height = ground(vertex.x, vertex.z);
    if (height <= support + 0.4) lift = Math.max(lift, height + 0.006 - vertex.y);
  }
  root.position.y += lift;
}
