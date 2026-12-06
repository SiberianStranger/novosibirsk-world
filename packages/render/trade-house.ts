import { photoLighting } from './photo-window-lighting';
import * as THREE from 'three';
import type { Building } from '../world/area';
import { DetailBatch } from './district-batch';

type XY = [number, number];
const paint = (color: number, roughness = 0.86) => new THREE.MeshStandardMaterial({ color, roughness });

function silhouette(points: XY[], depth: number) {
  const outline = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(outline, { depth, bevelEnabled: false, curveSegments: 8 });
}

function dome(radius: number, height: number) {
  const profile = [[1, 0], [1.03, .07], [1.01, .22], [.93, .42], [.75, .62], [.51, .80], [.22, .95], [.035, 1]];
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r * radius, y * height)), 16);
}

function photoMaterial(loader: THREE.TextureLoader, file: string) {
  const map = loader.load((import.meta.env?.BASE_URL ?? './') + 'scenery/' + file);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return photoLighting(new THREE.MeshStandardMaterial({ map, roughness: 0.94 }),file);
}

/** Local +X runs towards the north end, +Z towards Krasny Prospekt. */
export function makeTradeHouse(building: Building, loader: THREE.TextureLoader) {
  // P1 and streamed P2 enumerate the same closed outline from different vertices.
  const ring = building.rings[0];
  const edges = ring.slice(1).map(([x, z], i) => new THREE.Vector2(x - ring[i][0], z - ring[i][1]));
  const axis = edges.reduce((a, b) => a.lengthSq() > b.lengthSq() ? a : b).normalize();
  if (axis.y > 0) axis.negate();
  const east = new THREE.Vector2(-axis.y, axis.x);
  const projected = (v: THREE.Vector2) => ring.map(([x, z]) => x * v.x + z * v.y);
  const along = projected(axis), across = projected(east);
  const length = Math.max(...along) - Math.min(...along), width = Math.max(...across) - Math.min(...across);
  const origin = axis.clone().multiplyScalar(Math.min(...along) + length / 2)
    .addScaledVector(east, Math.min(...across) + width / 2);
  const half = length / 2, face = width / 2;
  const masonry = paint(0xa45239), cream = paint(0xdfcfb5), granite = paint(0x89847c);
  const roof = paint(0x85a894, .65), flashing = paint(0x577767, .66);
  const frame = paint(0x77896f), glass = paint(0x354241, .44), timber = paint(0x594438);
  const elevation = photoMaterial(loader, 'trade-house-facade.webp'), metro = photoMaterial(loader, 'trade-house-metro.webp');
  const body = new DetailBatch(), detail = new DetailBatch();

  // Coordinates in the quarter-size frontal reference; the texture crops the original at 4Г—.
  const scale = length / (1107 - 20);
  const xOf = (x: number) => (x - 20) * scale - half;
  const heightOf = (row: number) => (387 - row) * scale;
  const belt = heightOf(348), eave = heightOf(294), ridge = eave + 3.65;
  const wallFront = face - 1.38, back = -face + .32;
  body.box(cream, [0, belt / 2, (wallFront + back) / 2], [length, belt, wallFront - back]);
  body.box(masonry, [0, (belt + eave) / 2, (wallFront + back) / 2], [length, eave - belt, wallFront - back]);
  body.box(granite, [0, .17, (wallFront + back) / 2], [length + .08, .34, wallFront - back + .10]);

  // Gabled wings with transverse roofs at both stair halls and the raised assembly room.
  const mainRoof = silhouette([[-wallFront - .22, eave], [-.1, ridge], [-back + .22, eave]], length);
  body.add(roof, mainRoof.rotateY(Math.PI / 2), [-half, 0, 0]);
  function crossRoof(center: number, span: number, shoulder: number, top: number, front: number) {
    const section: XY[] = [[-span / 2, eave - .25], [span / 2, eave - .25],
      [span / 2, shoulder], [0, top], [-span / 2, shoulder]];
    body.add(masonry, silhouette(section, front - back), [center, 0, back]);
    const covering: XY[] = [[-span / 2 - .16, shoulder], [0, top], [span / 2 + .16, shoulder],
      [span / 2 + .16, shoulder + .18], [0, top + .18], [-span / 2 - .16, shoulder + .18]];
    body.add(roof, silhouette(covering, front - back + .12), [center, 0, back - .06]);
  }
  crossRoof(xOf(559), 23.2, 13.2, 16.1, face - .95);
  for (const center of [xOf(234), xOf(890)]) crossRoof(center, 9, 10.5, 13.4, face - .65);

  // The photographic surfaces follow the projecting bays, including the arched attic profiles.
  function facade(crest: XY[], depth: number, bottomRow = 383) {
    const lo = crest[0][0], hi = crest[crest.length - 1][0];
    const pixels: XY[] = [[lo, bottomRow], [hi, bottomRow], ...[...crest].reverse()];
    const points: XY[] = pixels.map(([x, y]) => [xOf(x), heightOf(y)]);
    const z = wallFront + depth;
    if (depth > .03) {
      body.add(cream, silhouette(points, depth), [0, 0, wallFront + .005]);
      if (bottomRow === 383) body.box(cream, [(xOf(lo) + xOf(hi)) / 2, belt / 2, (wallFront + z) / 2],
        [(hi - lo) * scale, belt, depth]);
    }
    const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
    const geo = new THREE.ShapeGeometry(shape);
    const vertices = geo.getAttribute('position'), uv = geo.getAttribute('uv');
    for (let i = 0; i < vertices.count; i++) {
      const column = (vertices.getX(i) + half) / scale + 20, row = 387 - vertices.getY(i) / scale;
      uv.setXY(i, (column - 13) / 1103, (384 - row) / 159);
    }
    body.add(elevation, geo, [0, 0, z + .018]);
    detail.box(bottomRow === 383 ? granite : cream, [(xOf(lo) + xOf(hi)) / 2, heightOf(bottomRow) - .13, z + .035],
      [(hi - lo) * scale, .23, .21]);
  }
  facade([[20, 294], [184, 294]], .02);
  facade([[184, 263], [201, 263], [207, 258], [216, 254], [226, 251], [238, 251],
    [250, 254], [258, 258], [265, 263], [283, 263]], .79);
  facade([[283, 294], [440, 294]], .02);
  facade([[440, 250], [473, 250], [473, 234], [507, 234], [507, 245], [520, 245], [534, 238],
    [548, 233], [560, 231], [573, 233], [587, 238], [599, 245], [610, 245], [610, 234],
    [644, 234], [644, 250], [680, 250]], 1.35);
  facade([[680, 294], [837, 294]], .02);
  facade([[837, 263], [855, 263], [861, 258], [871, 254], [883, 251], [895, 251],
    [907, 254], [916, 258], [922, 263], [942, 263]], .79);
  facade([[942, 294], [1107, 294]], .02);
  for (const [left, right] of [[475, 506], [611, 643]]) {
    facade([[left, 247], [right, 247]], 1.94, 338);
    for (const p of [left + 3, right - 3]) {
      const corbel: XY[] = [[-.55, 0], [.55, 0], [.29, -.50], [.08, -.82], [-.17, -.82], [-.30, -.45]];
      detail.add(cream, silhouette(corbel, .54), [xOf(p), heightOf(338) - .14, face - .12]);
    }
  }
  for (const [left, right] of [[23, 182], [285, 438], [682, 835], [944, 1104]]) {
    const start = xOf(left), stop = xOf(right), z = wallFront + .1;
    for (const y of [eave + .18, eave + .76]) {
      detail.box(flashing, [(start + stop) / 2, y, z], [stop - start, .065, .07]);
    }
    const pickets = Math.round((stop - start) / .76);
    for (let i = 0; i <= pickets; i++) {
      detail.box(flashing, [start + i * (stop - start) / pickets, eave + .47, z], [.055, .6, .055]);
    }
  }

  for (const [px, y] of [[492, 234], [627, 234]]) {
    const x = xOf(px), z = face - 1.83, platform = heightOf(y);
    body.box(cream, [x, platform - .47, z], [3.55, .95, 3.55]);
    body.add(roof, dome(1.83, 4.95), [x, platform, z]);
    body.add(flashing, new THREE.ConeGeometry(.12, .34, 8), [x, platform + 5.09, z]);
  }
  for (const px of [195, 275, 846, 929]) {
    const x = xOf(px), z = face - 1.19;
    body.box(cream, [x, heightOf(262) + .35, z], [1.72, .7, 1.72]);
    body.add(roof, new THREE.CylinderGeometry(.40, .83, 2.4, 4).rotateY(Math.PI / 4), [x, heightOf(262) + 1.88, z]);
  }

  // Fire lookout rises above the park end of the central transverse roof.
  const lookoutX = xOf(559), lookoutZ = back + 2.2;
  body.add(cream, new THREE.CylinderGeometry(1.13, 1.38, 1.32, 8), [lookoutX, 16.83, lookoutZ]);
  body.add(glass, new THREE.CylinderGeometry(.83, .83, 1.24, 8), [lookoutX, 17.99, lookoutZ]);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    detail.box(cream, [lookoutX + Math.sin(a) * .89, 18, lookoutZ + Math.cos(a) * .89], [.13, 1.24, .13]);
  }
  body.add(roof, dome(1.06, 2.03), [lookoutX, 18.58, lookoutZ]);
  body.add(flashing, new THREE.CylinderGeometry(.035, .055, 2.35, 6), [lookoutX, 21.75, lookoutZ]);
  detail.box(flashing, [lookoutX, 22.20, lookoutZ], [.77, .075, .075]);

  // Ground-floor shopfronts. The station entry occupies the northernmost avenue bay.
  const shop = (x: number, z: number, w: number, dir: number, door: boolean) => {
    detail.box(door ? timber : glass, [x, 1.89, z], [w, 3.36, .08]);
    detail.box(frame, [x, 3.05, z + dir * .046], [w, .095, .055]);
    detail.box(frame, [x, 1.65, z + dir * .046], [.09, 2.65, .055]);
    detail.box(granite, [x, .205, z + dir * .06], [w + .21, .16, .21]);
  };
  const entryWidth = (1098 - 1027) * scale;
  detail.add(metro, new THREE.PlaneGeometry(entryWidth, belt + .56),
    [xOf(1062.5), (belt + .56) / 2, wallFront + .067]);
  for (const px of [234, 890]) {
    const x = xOf(px);
    const canopy = new THREE.BoxGeometry(5.4, .17, 1.58).rotateX(-.11);
    detail.add(flashing, canopy, [x, 3.83, face - .12]);
    for (const side of [-1, 1]) detail.box(timber, [x + side * 2.19, 3.48, face - .04], [.12, .68, .13]);
  }

  // The folded metal roof has visible standing seams running down each pitch.
  const seam = paint(0x779886, .66);
  function seamStrip(x: number, z0: number, z1: number) {
    const rise = ridge - eave, run = Math.abs(z1 - z0);
    const slope = new THREE.BoxGeometry(.045, .047, Math.hypot(run, rise)).rotateX(Math.atan(rise / (z1 - z0)));
    detail.add(seam, slope, [x, (ridge + eave) / 2 + .058, (z0 + z1) / 2]);
  }
  for (let x = -half + .7; x < half; x += 1.12) {
    if (Math.abs(x - xOf(559)) < 11.86 || Math.abs(x - xOf(234)) < 4.74 || Math.abs(x - xOf(890)) < 4.74) continue;
    seamStrip(x, .1, wallFront + .22);
    seamStrip(x, .1, back - .22);
  }

  // Park elevation, reconstructed from the 2022 views of the rear entrance and gallery.
  const mint = paint(0x9aaf9e), paleGlass = paint(0x9eaead, .42), iron = paint(0x424942);
  const rearCenter = xOf(559);
  function rearPanel(material: THREE.Material, x: number, y: number, projection: number, w: number, h: number) {
    detail.box(material, [x, y, back - projection], [w, h, .075]);
  }
  function roundedTop(x: number, bottom: number, spring: number, radius: number, material: THREE.Material, projection: number) {
    const section: XY[] = [[-radius, bottom], [radius, bottom], [radius, spring]];
    for (let i = 1; i <= 16; i++) {
      const a = Math.PI * i / 16;
      section.push([radius * Math.cos(a), spring + radius * Math.sin(a)]);
    }
    body.add(material, silhouette(section, .17), [x, 0, back - projection - .17]);
  }
  const centralCrest: XY[] = [[-12.1, eave], [12.1, eave], [12.1, 13.3], [6.8, 13.3],
    [6.8, 14.1], [4.3, 14.1], [2.6, 14.9], [1.65, 15.55], [1.65, 16.7],
    [-1.65, 16.7], [-1.65, 15.55], [-2.6, 14.9], [-4.3, 14.1], [-6.8, 14.1],
    [-6.8, 13.3], [-12.1, 13.3]];
  body.add(cream, silhouette(centralCrest, .35), [rearCenter, 0, back - .32]);
  for (const side of [-1, 1]) {
    const inset: XY[] = [[side * 2.25, 13.70], [side * 6.08, 13.70], [side * 2.25, 15.12]];
    body.add(masonry, silhouette(inset, .07), [rearCenter, 0, back - .43]);
  }
  roundedTop(rearCenter, 4.22, 9.36, 3.24, cream, .34);
  roundedTop(rearCenter, 4.60, 9.36, 2.63, mint, .51);
  roundedTop(rearCenter, 4.79, 9.36, 2.42, paleGlass, .69);
  for (const u of [-1.28, 0, 1.28]) {
    const top = 9.36 + Math.sqrt(2.42 ** 2 - u ** 2);
    rearPanel(mint, rearCenter + u, (top + 4.79) / 2, .92, .13, top - 4.79);
  }
  for (const y of [5.18, 8.73]) rearPanel(mint, rearCenter, y, .93, 4.81, .15);
  rearPanel(timber, rearCenter, 2.42, .21, 4.42, 3.68);
  for (let i = -1; i <= 1; i++) rearPanel(paleGlass, rearCenter + i * 1.34, 2.37, .27, 1.21, 3.14);
  for (const side of [-1, 1]) {
    const x = rearCenter + side * 6.45;
    for (const offset of [-2.33, 0, 2.33]) shop(x + offset, back - .10, 1.48, -1, offset === 0);
    body.box(cream, [x, 8.73, back - .35], [2.8, 7.75, .88]);
    rearPanel(mint, x, 8.16, .87, 1.05, 3.99);
    rearPanel(paleGlass, x, 8.17, .93, .86, 3.72);
    rearPanel(mint, x, 8.17, .99, .075, 3.72);
    rearPanel(cream, x, 11.34, .87, 1.28, 1.11);
    rearPanel(paleGlass, x, 11.34, .95, .90, .79);
    body.box(cream, [x, 5.15, back - .54], [3.32, .32, 1.16]);
    for (const offset of [-.93, .93]) {
      const bracket: XY[] = [[-.37, 0], [.37, 0], [.19, -.67], [0, -.83], [-.17, -.63]];
      detail.add(cream, silhouette(bracket, .65), [x + offset, 5.00, back - .80]);
    }
    for (const offset of [-2.41, 2.41]) {
      rearPanel(mint, x + offset, 8.28, .12, 1.11, 3.80);
      rearPanel(paleGlass, x + offset, 8.29, .20, .91, 3.54);
      rearPanel(mint, x + offset, 11.26, .12, 1.13, .96);
      rearPanel(paleGlass, x + offset, 11.26, .20, .88, .73);
    }
    for (const u of [-.25, .25]) rearPanel(glass, rearCenter + side * .35 + u * .24, 15.53, .45, .11, .91);
  }
  for (const x of [xOf(234), xOf(890)]) {
    roundedTop(x, eave - .28, eave + .27, 3.45, cream, .13);
    roundedTop(x, eave + .21, eave + .28, 2.61, mint, .32);
    roundedTop(x, eave + .27, eave + .32, 2.43, glass, .51);
    for (const u of [-1.30, 0, 1.30]) rearPanel(mint, x + u, eave + 1.24, .77, .14, 1.87);
    for (const u of [-3.73, 3.73]) body.box(cream, [x + u, (eave + .35) / 2, back - .13], [.82, eave + .35, .46]);
    detail.box(roof, [x, 3.56, back - .70], [3.37, .15, 1.58]);
  }
  for (let i = 0; i < 31; i++) {
    const x = (i - 15) * (length - 5.5) / 30;
    if (Math.abs(x - rearCenter) < 11.8) continue;
    shop(x, back - .06, 1.72, -1, i % 4 === 1);
    detail.box(cream, [x, 7.0, back - .04], [1.68, 3.65, .13]);
    detail.box(paleGlass, [x, 7.03, back - .13], [1.46, 3.32, .09]);
    detail.box(mint, [x, 7.04, back - .20], [.09, 3.33, .09]);
    detail.box(mint, [x, 7.88, back - .20], [1.48, .1, .09]);
    detail.box(mint, [x, 5.27, back - .20], [1.91, .14, .32]);
    if (i % 3 === 0) detail.box(cream, [x - 1.27, 7.04, back - .06], [.66, 5.53, .22]);
  }
  for (const y of [belt, eave - .27]) {
    for (const side of [-1, 1]) {
      const span = half - 12;
      detail.box(cream, [side * (half - span / 2), y, back - .08], [span, .28, .28]);
    }
  }
  const rustication = paint(0xb9afa0);
  for (let y = 1.02; y < belt - .10; y += .51) {
    // Recess lines terminate against the timber and window openings in front.
    detail.box(rustication, [0, y, back - .015], [length, .035, .035]);
    for (const side of [-1, 1]) {
      detail.box(rustication, [side * (half + .015), y, (wallFront + back) / 2],
        [.035, .035, wallFront - back]);
    }
  }
  for (let step = 0; step < 4; step++) {
    const depth = 1.36 + (3 - step) * .32;
    body.box(granite, [0, .075 + step * .14, back - depth / 2], [length - .36, .15, depth]);
  }
  // The south stair pavilion has a green covered, iron-grilled entrance enclosure.
  const gallery = xOf(234), enclosureZ = back - 2.22;
  detail.box(cream, [gallery, .76, enclosureZ], [4.38, .83, 1.72]);
  detail.box(roof, [gallery, 2.43, enclosureZ], [4.62, .22, 1.93]);
  for (const u of [-2.06, 2.06]) {
    detail.box(cream, [gallery + u, 1.45, enclosureZ], [.34, 2.48, 1.93]);
    detail.box(cream, [gallery + u, 2.73, enclosureZ], [.45, .16, 2.00]);
  }
  for (let i = -9; i <= 9; i++) detail.box(iron, [gallery + i * .201, 1.76, enclosureZ - .78], [.047, 1.25, .06]);
  for (const y of [1.38, 1.87, 2.17]) detail.box(iron, [gallery, y, enclosureZ - .78], [3.88, .052, .067]);
  detail.box(roof, [gallery, 3.37, back - 1.03], [3.2, .16, 1.68]);

  // Both short ends have a relief cartouche on either side of a decorated attic opening.
  for (const side of [-1, 1]) {
    const x = side * half;
    const gable: XY[] = [[-wallFront, eave], [-back, eave], [-back, eave + .3], [2.9, ridge + .05],
      [2.65, ridge + 1.95], [1.8, ridge + 2.05], [1.5, ridge + 2.5], [-1.5, ridge + 2.5],
      [-1.8, ridge + 2.05], [-2.65, ridge + 1.95], [-2.9, ridge + .05], [-wallFront, eave + .3]];
    body.add(cream, silhouette(gable, .28).rotateY(Math.PI / 2), [x - .14, 0, 0]);
    const brickGable: XY[] = [[-wallFront + .82, eave + .20], [-back - .82, eave + .20],
      [2.75, ridge - .33], [-2.75, ridge - .33]];
    body.add(masonry, silhouette(brickGable, .07).rotateY(Math.PI / 2), [x + side * .18, 0, 0]);
    const attic: XY[] = [[-1.48, ridge - .55], [1.48, ridge - .55], [1.48, ridge + .25], [1.21, ridge + .94],
      [.67, ridge + 1.47], [0, ridge + 1.65], [-.67, ridge + 1.47], [-1.21, ridge + .94], [-1.48, ridge + .25]];
    detail.add(glass, silhouette(attic, .07).rotateY(Math.PI / 2), [x + side * .19, 0, 0]);
    for (let i = -5; i <= 5; i++) {
      const z = i * .25, top = ridge + .23 + Math.sqrt(1.38 ** 2 - z ** 2);
      detail.box(mint, [x + side * .29, (top + ridge - .52) / 2, z], [.065, top - ridge + .52, .045]);
    }
    for (const dy of [-.25, .04, .33, .62, .91, 1.20]) {
      const span = 2 * Math.sqrt(1.38 ** 2 - Math.max(0, dy - .23) ** 2);
      detail.box(mint, [x + side * .30, ridge + dy, 0], [.065, .045, span]);
    }
    detail.box(cream, [x + side * .12, 5.27, 0], [.28, .78, 3.21]);
    for (const z of [-1.2, 1.2]) {
      detail.box(cream, [x + side * .11, 7.40, z], [.27, 3.70, .84]);
      detail.box(glass, [x + side * .27, 7.40, z], [.07, 3.39, .55]);
    }
    for (const z of [-6.85, 6.85]) {
      const plaque: XY[] = [[-1.35, 8.74], [1.35, 8.74], [1.35, 6.11], [.91, 5.85], [0, 5.66], [-.91, 5.85], [-1.35, 6.11]];
      detail.add(cream, silhouette(plaque, .16).rotateY(Math.PI / 2), [x + side * .10, 0, z]);
      detail.box(cream, [x + side * .1, 5.39, z * 1.49], [.29, 8.75, .85]);
    }
    for (const y of [belt, eave - .17]) detail.box(cream, [x, y, (wallFront + back) / 2], [.49, .34, wallFront - back]);
    detail.add(cream, new THREE.SphereGeometry(.46, 10, 8), [x, ridge + 3.01, 0]);
    for (const z of [-2.44,2.44]) detail.add(cream, new THREE.ConeGeometry(.43,.52,4), [x, ridge + 2.24, z], Math.PI / 4);
    if (side === -1) for (const z of [-7.65, 7.65]) {
      detail.box(cream, [x + side * .30, .89, z], [.87, 1.66, 3.35]);
      detail.box(glass, [x + side * .77, .94, z], [.09, 1.13, 2.88]);
      detail.box(roof, [x + side * .34, 1.82, z], [.94, .12, 3.49]);
    }
  }
  const mass = body.finish(building.id + ':mass'), nearby = detail.finish(building.id + ':detail');
  for (const group of [mass, nearby]) {
    group.rotation.y = Math.atan2(-axis.y, axis.x);
    group.position.set(origin.x, building.baseHeight, origin.y);
  }
  return { mass, detail: nearby };
}
