// Bounds only select candidates. The original ring and segment tests decide placement.
export function nearbyFeatures<T>(items: Iterable<T>, bounds: (item: T) => { minX: number; maxX: number; minZ: number; maxZ: number }) {
  const size = 64;
  const cells = new Map<string, T[]>();
  for (const item of items) {
    const b = bounds(item);
    for (let x = Math.floor(b.minX / size); x <= Math.floor(b.maxX / size); x++) {
      for (let z = Math.floor(b.minZ / size); z <= Math.floor(b.maxZ / size); z++) {
        const key = `${x},${z}`;
        const cell = cells.get(key);
        if (cell) cell.push(item);
        else cells.set(key, [item]);
      }
    }
  }
  return (x: number, z: number): readonly T[] => cells.get(`${Math.floor(x / size)},${Math.floor(z / size)}`) ?? [];
}

