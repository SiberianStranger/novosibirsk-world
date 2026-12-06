import * as THREE from 'three'
import { makeBronzeFigure } from './bronze-figures'
import { curvedBays, drum, forecourt, foyer, portico, stageWings } from './theatre-detail'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { memorialApron, memorialApronHeight, memorialDais, memorialDaisNosing, memorialPedestals } from '../world/street-levels'

type Point = [number, number, number]

class Sculpture {
  private readonly batches = new Map<THREE.Material, THREE.BufferGeometry[]>()

  add(geometry: THREE.BufferGeometry, material: THREE.Material, [x, y, z]: Point) {
    const batch = this.batches.get(material) ?? []
    geometry.translate(x, y, z)
    batch.push(geometry)
    this.batches.set(material, batch)
  }

  box(material: THREE.Material, center: Point, [x, y, z]: Point) {
    this.add(new THREE.BoxGeometry(x, y, z), material, center)
  }

  ring(material: THREE.Material, center: Point, top: number, bottom: number, height: number, segments = 24) {
    this.add(new THREE.CylinderGeometry(top, bottom, height, segments), material, center)
  }

  finish(name: string) {
    const result = new THREE.Group()
    result.name = name
    for (const [material, batch] of this.batches) {
      const geometry = mergeGeometries(batch)
      batch.forEach(part => part.dispose())
      if (!geometry) throw new Error('Cannot merge landmark geometry for ' + material.name)
      const mesh = new THREE.Mesh(geometry, material)
      mesh.name = material.name
      mesh.castShadow = true
      mesh.receiveShadow = true
      result.add(mesh)
    }
    return result
  }
}

function surface(name: string, color: number, roughness: number, metalness = 0) {
  return new THREE.MeshStandardMaterial({ name, color, roughness, metalness })
}

function operaRoof() {
  const radius = 30, rise = 14.35, rings = 16, segments = 72
  const profile: THREE.Vector2[] = [], distance = [0]
  for (let j = 0; j <= rings; j++) {
    const phi = j * Math.PI / (2 * rings)
    profile.push(new THREE.Vector2(j === rings ? 0 : radius * Math.cos(phi), rise * Math.sin(phi)))
    if (j) distance.push(distance[j - 1] + profile[j].distanceTo(profile[j - 1]))
  }
  const total = distance[rings]
  const geometry = new THREE.LatheGeometry(profile, segments)
  const uv = geometry.getAttribute('uv')
  for (let i = 0; i <= segments; i++) {
    const angle = 2 * Math.PI * i / segments
    for (let j = 0; j <= rings; j++) {
      // A disk unwrap removes the polar seam. Distance along each meridian sets the course height.
      const d = 0.495 * (1 - distance[j] / total)
      uv.setXY(i * (rings + 1) + j, 0.5 + d * Math.sin(angle), 0.5 + d * Math.cos(angle))
    }
  }
  // The lathe emits a collapsed triangle in each last quad at the crown.
  const indices = geometry.getIndex()!
  const live: number[] = []
  for (let i = 0; i < segments; i++) {
    const start = i * rings * 6
    for (let k = 0; k < rings * 6 - 3; k++) live.push(indices.getX(start + k))
  }
  geometry.setIndex(live)

  const courses = 25, size = 512
  const tilesPerRow: number[] = []
  for (let row = 0; row <= courses; row++) {
    const target = total * (1 - Math.min(1, (row + 0.5) / courses))
    let j = 1
    while (j < rings && distance[j] < target) j++
    const t = (target - distance[j - 1]) / (distance[j] - distance[j - 1])
    const r = THREE.MathUtils.lerp(profile[j - 1].x, profile[j].x, t)
    tilesPerRow.push(Math.max(4, 2 * Math.round(Math.PI * r / 1.65)))
  }
  const pixels = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5, dy = (y + 0.5) / size - 0.5
      const meridian = Math.min(courses - 0.001, Math.hypot(dx, dy) / 0.495 * courses)
      const turn = Math.atan2(dx, dy) / (2 * Math.PI) + 0.5
      let row = Math.floor(meridian)
      // The pointed end of a sheet in the preceding course overlaps the next course.
      if (row > 0) {
        const prior = turn * tilesPerRow[row - 1] + ((row - 1) % 2) * 0.5
        const tip = 0.68 * (1 - Math.abs(2 * (prior - Math.floor(prior)) - 1))
        if (meridian - row < tip) row--
      }
      const tile = turn * tilesPerRow[row] + (row % 2) * 0.5
      const u = tile - Math.floor(tile), v = meridian - row
      const shoulder = Math.abs(2 * u - 1)
      const lip = 1 + 0.68 * (1 - shoulder) - v
      const joint = Math.min(lip * 0.76, 0.5 * (1 - shoulder))
      const fold = Math.min(1, Math.max(0, joint / 0.105))
      const section = Math.floor(tile) % tilesPerRow[row]
      const variation = 5 * Math.sin(section * 7.91 + row * 5.22)
      const radius = Math.hypot(dx, dy)
      const hub = Math.min(Math.abs(radius - .064), Math.abs(radius - .091)) < .0026
      const serviceSeam = dx > .068 && Math.abs(dy) < .0020
      const zinc = Math.round(153 + 11 * (1 - shoulder) + 12 * Math.min(1, v) + variation -
        34 * (1 - fold) - (hub ? 28 : 0) - (serviceSeam ? 29 : 0))
      const p = 4 * (y * size + x)
      pixels[p] = zinc; pixels[p + 1] = zinc + 5; pixels[p + 2] = zinc + 9; pixels[p + 3] = 255
    }
  }
  const scales = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat)
  scales.name = 'NOVAT folded zinc scales'
  scales.colorSpace = THREE.SRGBColorSpace
  scales.generateMipmaps = true
  scales.minFilter = THREE.LinearMipmapLinearFilter
  scales.magFilter = THREE.LinearFilter
  scales.anisotropy = 4
  scales.needsUpdate = true
  const material = surface('Folded zinc-grey dome cladding', 0xffffff, 0.61, 0.32)
  material.map = scales
  material.bumpMap = scales
  material.bumpScale = 0.07
  return { geometry, material }
}

/** Public exterior. Local metres, with the square in the -X direction. */
export function makeOpera(sheetMap?: THREE.Texture): THREE.Group {
  const parts = new Sculpture()
  const plaster = surface('Warm mineral plaster', 0xcebea2, 0.87)
  const stone = surface('Light architectural stone', 0xe1d4bc, 0.76)
  const foundation = surface('Grey granite', 0x7c7770, 0.85)
  const windowFrame = surface('Weathered window framing', 0x72604b, 0.68, 0.15)
  const glazing = surface('Recessed cool glazing', 0x35454a, 0.24, 0.18)
  glazing.emissive.setHex(0xffc994)
  glazing.emissiveIntensity = 0
  glazing.userData.nightEmission = 0.28
  const roof = surface('Weathered grey roof', 0x677071, 0.8, 0.28)

  const metal = surface('Charcoal capitals and cast iron', 0x363a3b, 0.72, 0.22)
  const skyGlass = surface('Sky-lit drum panes and lamp glass', 0x87969c, 0.37, 0.14)
  const lanternGlass = surface('Theatre forecourt lantern globes', 0xe8dfc8, 0.34, 0.08)
  lanternGlass.emissive.setHex(0xffcc84)
  lanternGlass.emissiveIntensity = 0
  lanternGlass.userData.nightEmission = 1.65
  const finishes = { plaster, stone, foundation, windowFrame, glazing, roof, metal, skyGlass, lanternGlass }

  // Local footprint follows the open-map exterior silhouette. The west porch remains open.
  const footprint: [number, number][] = [
    [61.6, 29],
    [58.3, 29.4],
    [46.6, 29.6],
    [48.6, 69.1],
    [42, 69.2],
    [28.5, 69.3],
    [26.4, 69.3],
    [22.7, 69.3],
    [21.4, 29.8],
    [17.8, 32.6],
    [13.9, 35],
    [9.7, 36.8],
    [5.3, 38.1],
    [0.8, 38.8],
    [-3.8, 39],
    [-8.3, 38.6],
    [-12.8, 37.6],
    [-17.1, 36],
    [-21.2, 34],
    [-25, 31.4],
    [-28.4, 28.4],
    [-31.5, 24.9],
    [-34, 21.2],
    [-36.1, 17.1],
    [-79.6, 17.4],
    [-79.6, -14.9],
    [-35.6, -14.8],
    [-33.9, -19.5],
    [-31.4, -23.3],
    [-28.4, -27.4],
    [-25.5, -30.2],
    [-22, -33.2],
    [-18, -35.5],
    [-14.2, -37.5],
    [-9.8, -39.1],
    [-4.9, -39.8],
    [0.6, -39.8],
    [5.3, -39.3],
    [9.4, -38.4],
    [13.5, -36.6],
    [17.4, -34.4],
    [20.7, -32.5],
    [20.4, -69.3],
    [22.6, -69.3],
    [45.1, -69],
    [46, -32.8],
    [58.4, -32.4],
    [61.5, -32.2],
    [64.7, -31.5],
    [67.8, -30.5],
    [70.7, -29.2],
    [73.6, -27.6],
    [76.2, -25.7],
    [78.6, -23.5],
    [80.8, -21.1],
    [82.7, -18.4],
    [84.3, -15.6],
    [85.7, -12.7],
    [86.7, -9.6],
    [87.3, -6.4],
    [87.7, -3.2],
    [87.7, 0],
    [87.4, 3.3],
    [86.7, 6.4],
    [85.7, 9.5],
    [84.4, 12.5],
    [82.7, 15.3],
    [80.8, 17.9],
    [78.7, 20.3],
    [76.2, 22.5],
    [73.6, 24.4],
    [70.8, 26],
    [67.8, 27.4],
    [64.7, 28.4],
  ]
  const outline = new THREE.Shape(footprint.map(([x, z]) => new THREE.Vector2(x, -z)))
  const wall = new THREE.ExtrudeGeometry(outline, { depth: 15, bevelEnabled: false })
  wall.rotateX(-Math.PI / 2)
  // ExtrudeGeometry is unindexed. Normalise indexing for the shared plaster batch.
  wall.setIndex(Array.from({ length: wall.getAttribute('position').count }, (_, i) => i))
  parts.add(wall, plaster, [0, 0, 0])

  const roofline = new THREE.ExtrudeGeometry(outline, { depth: 0.65, bevelEnabled: false })
  roofline.rotateX(-Math.PI / 2)
  roofline.setIndex(Array.from({ length: roofline.getAttribute('position').count }, (_, i) => i))
  parts.add(roofline, stone, [0, 14.7, 0])

  // All low roofs sample the same metric sheet pattern in theatre-local X/Z.
  // Satellite references show oxidized copper-brown standing-seam sheets over the west foyer pitches.
  const sheets = surface('Silver sheet roofs and oxidized lower pitches', sheetMap ? 0xffffff : 0xa8a6a0, .78, .22)
  const copperSheets = surface('Oxidized copper-brown foyer sheet roof', sheetMap ? 0xc8a490 : 0x7c6254, .76, .26)
  if (sheetMap) {
    sheets.map = sheetMap
    copperSheets.map = sheetMap
  }
  const mastMetal = surface('Oxide-red crown flagpole mast', 0x7a342c, 0.56, 0.34)
  function top(geo: THREE.BufferGeometry, x: number, y: number, z: number, mat: THREE.Material = sheets) {
    const pos = geo.getAttribute('position'), uv = geo.getAttribute('uv')
    for (let i=0;i<pos.count;i++) uv.setXY(i,(pos.getX(i)+x+90)/180,1-(pos.getZ(i)+z+72)/144)
    parts.add(geo,mat,[x,y,z])
  }
  const rectangle = (w:number,d:number) => new THREE.PlaneGeometry(w,d).rotateX(-Math.PI/2)
  top(new THREE.ShapeGeometry(outline).rotateX(-Math.PI/2),0,15.363,0)
  top(new THREE.RingGeometry(31.6,37.83,96).rotateX(-Math.PI/2),-2,18.645,0)
  top(new THREE.RingGeometry(29.96,31.85,96).rotateX(-Math.PI/2),-2,22.805,0)
  for(const dir of [-1,1]){
    const pitch=rectangle(42.6,16.18)
    const pos=pitch.getAttribute('position')
    for(let i=0;i<pos.count;i++)pos.setY(i,.43-dir*pos.getZ(i)*.051)
    pitch.computeVertexNormals()
    top(pitch,-57.8,18.56,1.24+dir*8.03,copperSheets)
  }
  top(rectangle(7.93,54.7),-83.60,18.58,1.24)
  top(rectangle(5.90,20.7),-82.92,19.65,1.10)
  top(rectangle(31.5,35.0),43,40.93,-1.2)
  for(const z of [-5.6,-1.2,3.2]) {
    parts.ring(roof,[42.4,41.56,z],1.47,1.77,1.14,12)
    parts.ring(stone,[42.4,42.19,z],1.28,1.54,.16,12)
  }

  drum(parts, finishes)
  const dome = operaRoof()
  parts.add(dome.geometry, dome.material, [-2, 22.75, 0])
  // Dome crown oculus cap and central spire mast (passport-page-8 & 2022 panorama 04).
  parts.ring(roof, [-2, 36.98, 0], 4.05, 4.35, 0.26, 36)
  parts.ring(stone, [-2, 37.20, 0], 3.72, 4.12, 0.20, 36)
  parts.ring(roof, [-2, 37.38, 0], 2.15, 3.68, 0.22, 36)
  parts.ring(mastMetal, [-2, 39.85, 0], 0.032, 0.085, 4.85, 8)
  parts.ring(mastMetal, [-2, 42.34, 0], 0.01, 0.12, 0.22, 8)

  parts.box(plaster, [43, 20.45, -1.2], [43, 10.3, 52])
  parts.box(stone, [43, 25.32, -1.2], [43.9, 0.34, 52.9])
  parts.box(roof, [43, 25.75, -1.2], [44.2, 0.72, 53.2])
  // The fly tower rises behind the shell. Its broad, thin west parapet and side slit friezes are visible around the square.
  parts.box(plaster, [43, 33.30, -1.2], [31.0, 14.5, 34.5])
  parts.box(stone, [43, 39.58, -1.2], [31.52, 0.24, 35.02])
  parts.box(roof, [43, 40.73, -1.2], [31.6, 0.38, 35.1])
  parts.box(stone, [43, 40.96, -1.2], [31.92, 0.22, 35.42])
  parts.box(plaster, [27.9, 33.24, -1.2], [2.3, 15.52, 56.8])
  parts.box(stone, [27.9, 40.99, -1.2], [2.62, 0.42, 57.28])
  parts.box(stone, [26.67, 39.62, -1.2], [0.29, 0.24, 56.72])
  for (let i = 0; i < 32; i++) parts.box(windowFrame, [26.72, 40.22, -1.2 + (i - 15.5) * 1.73], [0.20, 0.85, 0.22])
  // Recessed vertical crown slits along the north, south, and east faces of the 41 m stage house.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 17; i++) {
      parts.box(windowFrame, [43 + (i - 8) * 1.72, 40.16, -1.2 + side * 17.32], [0.22, 0.82, 0.18])
    }
  }
  for (let i = 0; i < 19; i++) {
    parts.box(windowFrame, [58.56, 40.16, -1.2 + (i - 9) * 1.74], [0.18, 0.82, 0.22])
  }

  stageWings(parts, finishes)
  foyer(parts, finishes)
  curvedBays(parts, finishes, footprint)
  portico(parts, finishes)
  forecourt(parts, finishes)

  // Pilasters, granite plinths, and service windows along the curved eastern stage apse.
  for (const i of [47, 50, 53, 56, 59, 62, 65, 68, 71, 73]) {
    const [x, z] = footprint[i]
    const [prevX, prevZ] = footprint[i - 1]
    const [nextX, nextZ] = footprint[(i + 1) % footprint.length]
    const span = Math.hypot(nextX - prevX, nextZ - prevZ)
    const nx = (nextZ - prevZ) / span
    const nz = (prevX - nextX) / span
    const azimuth = Math.atan2(-nz, nx)
    parts.add(new THREE.BoxGeometry(0.84, 1.04, 1.08).rotateY(azimuth), foundation, [x + nx * 0.14, 0.52, z + nz * 0.14])
    parts.add(new THREE.BoxGeometry(0.64, 12.6, 0.88).rotateY(azimuth), stone, [x + nx * 0.11, 7.35, z + nz * 0.11])
    if (i < 73) {
      const [bx, bz] = footprint[i + 1]
      const mx = (x + bx) / 2, mz = (z + bz) / 2
      for (const wy of [4.2, 9.6]) {
        parts.add(new THREE.BoxGeometry(0.18, 2.35, 1.56).rotateY(azimuth), windowFrame, [mx + nx * 0.06, wy, mz + nz * 0.06])
        parts.add(new THREE.BoxGeometry(0.10, 2.08, 1.32).rotateY(azimuth), glazing, [mx + nx * 0.11, wy, mz + nz * 0.11])
      }
    }
  }
  return parts.finish('NOVAT opera house')
}

/** Six original bronze figures and their granite terrace, facing -X. */
export function makeMonument(): THREE.Group {
  const parts = new Sculpture()
  const granite = surface('Polished grey granite', 0x747175, 0.35)
  const edges = surface('Grey granite nosing', 0x858287, 0.48)
  const joints = surface('Dark granite joints', 0x4f4e52, 0.62)
  const bronze = surface('Oxidized dark bronze', 0x665d49, 0.58, 0.53)
  bronze.vertexColors = true

  // Low granite apron following the offset outline of the public memorial platform.
  const apronShape = new THREE.Shape(memorialApron.map(([x, z]) => new THREE.Vector2(x, -z)))
  const pavement = new THREE.ExtrudeGeometry(apronShape, { depth: memorialApronHeight, bevelEnabled: false })
  pavement.rotateX(-Math.PI / 2)
  pavement.setIndex(Array.from({ length: pavement.getAttribute('position').count }, (_, i) => i))
  parts.add(pavement, granite, [0, 0, 0])
  parts.box(granite, [memorialDais.x, memorialDais.height / 2, memorialDais.z],
    [memorialDais.width, memorialDais.height, memorialDais.depth])
  parts.box(edges, [memorialDaisNosing.x, (memorialDaisNosing.height + memorialDais.height) / 2, memorialDaisNosing.z],
    [memorialDaisNosing.width, memorialDaisNosing.height - memorialDais.height, memorialDaisNosing.depth])
  for (const z of [-17.4, -12.8, -6.4, 6.4, 12.8, 17.4]) {
    parts.box(joints, [-4.44, 0.24, z], [0.025, 0.28, 0.035])
  }
  parts.box(granite, [0.35, 2.1, 0], [5.95, 3.1, 8.45])
  // Stepped granite plinth base & ashlar block joints on the central pedestal vertical faces.
  parts.box(edges, [0.35, 0.98, 0], [6.18, 0.22, 8.68])
  for (const y of [1.65, 2.38, 3.10]) {
    parts.box(joints, [-2.63, y, 0], [0.03, 0.028, 8.42])
    parts.box(joints, [3.33, y, 0], [0.03, 0.028, 8.42])
  }
  const [center, south, north] = memorialPedestals
  parts.box(edges, [center.x, center.height - 0.17, center.z], [center.width, 0.34, center.depth])
  parts.box(granite, [0.37, 3.84, 0], [5.65, 0.62, 7.86])
  parts.box(edges, [0.34, 4.19, 0], [5.9, 0.18, 8.06])
  parts.add(makeBronzeFigure('lenin', 6.5), bronze, [0.2, 4.28, 0])

  for (const group of [
    { cap: south, figures: [['worker', -4.1, 5.3], ['soldier', 0, 5.85], ['peasant', 3.8, 5.15]] },
    { cap: north, figures: [['torch', -2.7, 5.55], ['wheat', 2.65, 5.2]] },
  ] as const) {
    const { x, z, width, depth, height } = group.cap
    parts.box(granite, [0.47, 1.08, z], [5.4, 1.06, depth - 0.16])
    parts.box(edges, [x, height - 0.08, z], [width, 0.16, depth])
    for (const [i, [role, offset, height]] of group.figures.entries()) {
      parts.add(makeBronzeFigure(role, height), bronze, [i % 2 ? 0.65 : 0, group.cap.height, z + offset])
    }
  }
  return parts.finish('Lenin Square monument')
}
