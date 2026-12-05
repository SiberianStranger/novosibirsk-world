import { createRequire } from 'node:module';
import { stat as fileStat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const [tooling, input, output, report, settingsJSON] = process.argv.slice(2);
if (!settingsJSON) throw new Error('Expected tooling, input, output, report and settings JSON');
const settings = JSON.parse(settingsJSON);
const load = createRequire(resolve(tooling, 'package.json'));
const { NodeIO } = load('@gltf-transform/core');
const { ALL_EXTENSIONS } = load('@gltf-transform/extensions');
const { getBounds, listTextureSlots, simplifyPrimitive, weldPrimitive } = load('@gltf-transform/functions');
const { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } = load('meshoptimizer');
const sharp = load('sharp');
sharp.cache(false);
sharp.concurrency(1);
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
try {
  const draco = load('draco3dgltf');
  io.registerDependencies({
    'draco3d.decoder': await draco.createDecoderModule(),
    'draco3d.encoder': await draco.createEncoderModule(),
  });
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
}

function primitiveStats(primitive) {
  const vertices = primitive.getAttribute('POSITION')?.getCount() ?? 0;
  const indexCount = primitive.getIndices()?.getCount() ?? vertices;
  const mode = primitive.getMode();
  const triangles = mode === 4 ? Math.floor(indexCount / 3) :
    mode === 5 || mode === 6 ? Math.max(0, indexCount - 2) : 0;
  return { vertices, triangles };
}

function metrics(document) {
  const root = document.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  const values = {
    triangles: 0, vertices: 0, primitives: 0,
    textures: root.listTextures().length, materials: root.listMaterials().length,
    nodes: root.listNodes().length, scenes: root.listScenes().length,
    skins: root.listSkins().length, animations: root.listAnimations().length,
  };
  values.bounds = getBounds(scene);
  for (const mesh of root.listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const { vertices, triangles } = primitiveStats(primitive);
      values.vertices += vertices;
      values.triangles += triangles;
      values.primitives += 1;
    }
  }
  return values;
}

function dimensions(bounds) {
  return bounds.max.map((max, i) => max - bounds.min[i]);
}

function setPivot(document, bounds, scale) {
  const offset = bounds.min.map((min, i) => -(i === 1 ? min : (min + bounds.max[i]) * 0.5) * scale);
  const anchors = new Map();
  for (const scene of document.getRoot().listScenes()) {
    for (const child of scene.listChildren()) {
      scene.removeChild(child);
      if (!anchors.has(child)) {
        const anchor = document.createNode('Ground pivot').setTranslation(offset).setScale([scale, scale, scale]);
        anchors.set(child, anchor.addChild(child));
      }
      scene.addChild(anchors.get(child));
    }
  }
  return offset;
}

function textureBudget(slots, target) {
  if (slots.includes('baseColorTexture') || slots.includes('emissiveTexture')) return target;
  if (slots.includes('normalTexture') || slots.includes('clearcoatNormalTexture')) return Math.min(target, 1024);
  return Math.min(target, 512);
}

async function resizeTextures(document, textureSize) {
  const records = [];
  for (const texture of document.getRoot().listTextures()) {
    const data = texture.getImage();
    if (!data?.byteLength) continue;
    const mime = texture.getMimeType();
    const slots = listTextureSlots(texture);
    const limit = textureBudget(slots, textureSize);
    const name = texture.getName() || texture.getURI() || `image-${records.length + 1}`;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(mime)) {
      records.push({ name, slots, bytes: data.byteLength, mime, status: 'preserved-compressed' });
      continue;
    }
    const source = sharp(data, { limitInputPixels: 100_000_000, sequentialRead: true });
    const { width, height, hasAlpha } = await source.metadata();
    const original = { width, height, bytes: data.byteLength };
    if (width <= limit && height <= limit) {
      records.push({ name, slots, original, result: original, mime, status: 'preserved-size' });
      continue;
    }
    let image = source.resize({ width: limit, height: limit, fit: 'inside', withoutEnlargement: true });
    if (mime === 'image/png') image = image.png({ compressionLevel: 7 });
    if (mime === 'image/jpeg') image = image.jpeg({ quality: 84, chromaSubsampling: '4:4:4' });
    if (mime === 'image/webp') image = image.webp({ quality: 85, alphaQuality: 100 });
    const { data: resized, info } = await image.toBuffer({ resolveWithObject: true });
    texture.setImage(new Uint8Array(resized.buffer, resized.byteOffset, resized.byteLength));
    records.push({ name, slots, original, result: { width: info.width, height: info.height, bytes: resized.byteLength },
      mime, hasAlpha, status: 'resized' });
  }
  return records;
}

function reduceGeometry(document, goal, error) {
  const before = metrics(document);
  const ratio = Math.min(1, goal / before.triangles);
  if (before.skins || before.animations || ratio >= 0.85) return;
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const { triangles } = primitiveStats(primitive);
      if (triangles < 120 || primitive.listTargets().length || primitive.getMode() !== 4) continue;
      const cap = Math.min(triangles, Math.max(96, Math.ceil(triangles * ratio)));
      if (cap >= triangles) continue;
      weldPrimitive(primitive);
      simplifyPrimitive(primitive, { simplifier: MeshoptSimplifier, ratio: cap / triangles, error, lockBorder: true });
    }
  }
}

const document = await io.read(input);
const source = metrics(document);
const originalSize = dimensions(source.bounds);
if (!source.triangles || !originalSize.every(Number.isFinite) || Math.max(...originalSize) <= 0) {
  throw new Error('Model has no finite triangle geometry');
}
const scale = settings.scale ?? 1;
const offset = setPivot(document, source.bounds, scale);
const textures = await resizeTextures(document, settings.textureSize);
const normalized = metrics(document);
const outputVariants = [];

async function writeGLB(filename) {
  const { json, resources } = await io.writeJSON(document, { format: 'GLB' });
  const modelJSON = Buffer.from(JSON.stringify(json), 'utf8');
  const bytes = Object.values(resources)[0] ?? new Uint8Array();
  const jsonPadding = Buffer.alloc((4 - modelJSON.length % 4) % 4, 0x20);
  const dataPadding = Buffer.alloc((4 - bytes.byteLength % 4) % 4);
  const header = Buffer.alloc(20);
  header.write('glTF', 0, 'ascii');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + modelJSON.length + jsonPadding.length + bytes.byteLength + dataPadding.length, 8);
  header.writeUInt32LE(modelJSON.length + jsonPadding.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(bytes.byteLength + dataPadding.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);
  await writeFile(filename, [header, modelJSON, jsonPadding, binHeader, bytes, dataPadding]);
}

async function save(id, filename, stats, original) {
  await writeGLB(filename);
  const written = await fileStat(filename);
  outputVariants.push({ id, path: filename, bytes: written.size, format: 'glb',
    ...stats, units: 'm', axis: 'Y-up', scaleVerification: settings.scaleVerification ?? 'source-unit-convention',
    original, textureMetrics: textures });
}

if (!settings.skipFullWrite) {
  await save('normalized', output, normalized, { ...source, bytes: (await fileStat(input)).size });
}
const allowLOD = !settings.sourceLODs && !settings.skipGeometry
  && !document.getRoot().listNodes().some(node => /(?:^|[._ -])lod[._ -]*[123](?:$|[._ -])/i.test(node.getName()));
if (allowLOD && settings.lodOutput && normalized.triangles > settings.triangleBudget * 1.2) {
  reduceGeometry(document, settings.triangleBudget, settings.error);
  const optimized = metrics(document);
  const boundsRatio = dimensions(optimized.bounds).map((size, i) => {
    const expected = originalSize[i] * scale;
    return expected > Math.max(...originalSize) * scale * 1e-5 ? Math.abs(size - expected) / expected : 0;
  });
  if (optimized.triangles < normalized.triangles * 0.9 && Math.max(...boundsRatio) < 0.015) {
    await save('optimized', settings.lodOutput, optimized, normalized);
    if (settings.farOutput) {
      reduceGeometry(document, settings.farBudget, settings.error * 1.7);
      const far = metrics(document);
      const maxDimension = Math.max(...dimensions(normalized.bounds));
      const maxDelta = Math.max(...['min', 'max'].flatMap(axis =>
        far.bounds[axis].map((value, i) => Math.abs(value - normalized.bounds[axis][i]))));
      if (far.triangles < optimized.triangles * 0.8 && maxDelta < maxDimension * 0.018) {
        await save('lod-far', settings.farOutput, far, optimized);
      }
    }
  }
}
await writeFile(report, JSON.stringify({ source, scale, offset, settings, variants: outputVariants }, null, 2) + '\n');
