import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const [tooling, first, second, output] = process.argv.slice(2);
const require = createRequire(resolve(tooling, 'package.json'));
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { getBounds } = require('@gltf-transform/functions');
const { MeshoptDecoder } = require('meshoptimizer');
const draco = require('draco3dgltf');
const sharp = require('sharp');
sharp.cache(false);
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder,
  'draco3d.decoder': await draco.createDecoderModule(),
});
const width = 300;
const height = 200;
const views = [[0.6, 0.28], [2.34, 0.24], [-1.57, 0.06]];
const rail = new Float32Array(3);

function edge(x, y, a, b, c, d) {
  return (x - a) * (d - b) - (y - b) * (c - a);
}

function frame(document, [azimuth, elevation]) {
  const root = document.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  const bounds = getBounds(scene);
  const span = bounds.max.map((v, i) => v - bounds.min[i]);
  const center = bounds.max.map((v, i) => (v + bounds.min[i]) * 0.5);
  const sin = Math.sin(azimuth);
  const cos = Math.cos(azimuth);
  const tilt = Math.sin(elevation);
  const up = Math.cos(elevation);
  const scale = Math.min(
    (width - 16) / Math.max(1e-5, Math.abs(cos) * span[0] + Math.abs(sin) * span[2]),
    (height - 16) / Math.max(1e-5, up * span[1] + tilt * (Math.abs(sin) * span[0] + Math.abs(cos) * span[2])),
  );
  const pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < pixels.length; i += 3) {
    pixels[i] = 229;
    pixels[i + 1] = 235;
    pixels[i + 2] = 241;
  }
  const depth = new Float32Array(width * height).fill(-Infinity);
  const walk = node => {
    const matrix = node.getWorldMatrix();
    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      if (primitive.getMode() !== 4) continue;
      const position = primitive.getAttribute('POSITION');
      const vertices = new Float32Array(position.getCount() * 3);
      const index = primitive.getIndices()?.getArray();
      const count = index?.length ?? position.getCount();
      const albedo = primitive.getMaterial()?.getBaseColorFactor() ?? [0.58, 0.66, 0.76, 1];
      if (albedo[3] < 0.25) continue;
      const color = albedo.slice(0, 3).map(c => Math.min(226, Math.max(48, 255 * c ** 0.45)));
      for (let v = 0; v < position.getCount(); v += 1) {
        position.getElement(v, rail);
        const [a, b, c] = rail;
        const x = matrix[0] * a + matrix[4] * b + matrix[8] * c + matrix[12] - center[0];
        const y = matrix[1] * a + matrix[5] * b + matrix[9] * c + matrix[13] - center[1];
        const z = matrix[2] * a + matrix[6] * b + matrix[10] * c + matrix[14] - center[2];
        const forward = x * sin + z * cos;
        vertices[3 * v] = width / 2 + scale * (x * cos - z * sin);
        vertices[3 * v + 1] = height / 2 - scale * (y * up - forward * tilt);
        vertices[3 * v + 2] = y * tilt + forward * up;
      }
      for (let t = 0; t < count; t += 3) {
        const p = 3 * (index ? index[t] : t);
        const q = 3 * (index ? index[t + 1] : t + 1);
        const r = 3 * (index ? index[t + 2] : t + 2);
        const x0 = vertices[p], y0 = vertices[p + 1], z0 = vertices[p + 2];
        const x1 = vertices[q], y1 = vertices[q + 1], z1 = vertices[q + 2];
        const x2 = vertices[r], y2 = vertices[r + 1], z2 = vertices[r + 2];
        const area = edge(x2, y2, x0, y0, x1, y1);
        if (Math.abs(area) < 0.02) continue;
        const dx1 = x1 - x0, dy1 = y1 - y0, dz1 = (z1 - z0) * scale;
        const dx2 = x2 - x0, dy2 = y2 - y0, dz2 = (z2 - z0) * scale;
        const nx = dy1 * dz2 - dz1 * dy2;
        const ny = dz1 * dx2 - dx1 * dz2;
        const nz = dx1 * dy2 - dy1 * dx2;
        const length = Math.hypot(nx, ny, nz);
        const light = 0.45 + 0.45 * Math.abs((0.28 * nx - 0.50 * ny + 0.82 * nz) / length);
        for (let y = Math.max(0, Math.floor(Math.min(y0, y1, y2))); y < Math.min(height, Math.ceil(Math.max(y0, y1, y2))); y += 1) {
          for (let x = Math.max(0, Math.floor(Math.min(x0, x1, x2))); x < Math.min(width, Math.ceil(Math.max(x0, x1, x2))); x += 1) {
            const a = edge(x + 0.5, y + 0.5, x1, y1, x2, y2) / area;
            const b = edge(x + 0.5, y + 0.5, x2, y2, x0, y0) / area;
            const c = 1 - a - b;
            if (a < 0 || b < 0 || c < 0) continue;
            const k = x + width * y;
            const z = a * z0 + b * z1 + c * z2;
            if (z <= depth[k]) continue;
            depth[k] = z;
            pixels[3 * k] = light * color[0];
            pixels[3 * k + 1] = light * color[1];
            pixels[3 * k + 2] = light * color[2];
          }
        }
      }
    }
    node.listChildren().forEach(walk);
  };
  scene.listChildren().forEach(walk);
  return { pixels, depth };
}

async function render(path) {
  const document = await io.read(path);
  return views.map(view => frame(document, view));
}

const left = await render(first);
const right = second === first ? left : await render(second);
const images = [];
const silhouette = [];
for (let row = 0; row < views.length; row += 1) {
  let intersection = 0;
  let union = 0;
  for (let cell = 0; cell < width * height; cell += 1) {
    const before = Number.isFinite(left[row].depth[cell]);
    const after = Number.isFinite(right[row].depth[cell]);
    union += before || after;
    intersection += before && after;
  }
  silhouette.push(union ? intersection / union : null);
  images.push({ input: left[row].pixels, raw: { width, height, channels: 3 }, left: 0, top: row * height });
  images.push({ input: right[row].pixels, raw: { width, height, channels: 3 }, left: width + 6, top: row * height });
}
await sharp({ create: { width: 2 * width + 6, height: height * views.length, channels: 3, background: '#111827' } })
  .composite(images).png().toFile(output);
console.log(JSON.stringify({ output, silhouettesIoU: silhouette }));
