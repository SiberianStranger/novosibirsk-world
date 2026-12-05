import * as T from 'three';

/** A complete aperture on one plane. Frame, reflection and transoms share its mip chain. */
export function aperture(name: string, verticals: number, shop = false) {
  const size = shop ? 256 : 128;
  const pixels = new Uint8Array(size * size * 4), glow = new Uint8Array(pixels.length);
  const frame = [192, 193, 185], glass = [88, 102, 106];
  const transoms = shop ? [.22, .50, .72, .88] : [.66];
  const line = shop ? .012 : .025;
  const rim = shop ? .017 : .028;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + .5) / size, v = (y + .5) / size;
      const border = Math.min(u, 1 - u, v, 1 - v);
      let distance = border - rim;
      for (let i = 1; i <= verticals; i++) distance = Math.min(distance, Math.abs(u - i / (verticals + 1)) - line / 2);
      for (const t of transoms) distance = Math.min(distance, Math.abs(v - t) - line / 2);
      const frameWeight = T.MathUtils.clamp(.5 - distance * size, 0, 1);
      const reflection = shop ? 5.5 * Math.sin(2.1 * u + 3.4 * v) : 2.7 * (v - .5);
      const n = (y * size + x) * 4;
      for (let i = 0; i < 3; i++) pixels[n + i] = Math.round(T.MathUtils.lerp(glass[i] + reflection, frame[i], frameWeight));
      pixels[n + 3] = glow[n + 3] = 255;
      const interior = (1 - frameWeight) * (.54 + .30 * v + .10 * Math.sin(6.5 * u));
      glow[n] = Math.round(255 * interior);
      glow[n + 1] = Math.round(212 * interior);
      glow[n + 2] = Math.round(152 * interior);
    }
  }
  const map = new T.DataTexture(pixels, size, size);
  map.name = name;
  map.colorSpace = T.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.anisotropy = 8;
  map.needsUpdate = true;
  const emissiveMap = new T.DataTexture(glow, size, size);
  emissiveMap.name = name + ' light transmission';
  emissiveMap.colorSpace = T.SRGBColorSpace;
  emissiveMap.generateMipmaps = true;
  emissiveMap.minFilter = T.LinearMipmapLinearFilter;
  emissiveMap.magFilter = T.LinearFilter;
  emissiveMap.needsUpdate = true;
  return new T.MeshStandardMaterial({
    name, map, emissiveMap, emissive: 0xffe6c1, emissiveIntensity: 0, userData: { nightEmission: shop ? .9 : .7 }, roughness: .46, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
}

export function makeGlazing() {
  return {
    regular: [aperture('Window without centre bar', 0), aperture('Paired window lights', 1), aperture('Three window lights', 2)],
    shop: aperture('Business House five-bay glazing', 1, true),
  };
}
