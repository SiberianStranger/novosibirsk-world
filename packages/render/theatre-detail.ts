import * as THREE from 'three'

type Point = [number, number, number]
interface Parts {
  add(geometry: THREE.BufferGeometry, material: THREE.Material, position: Point): void
  box(material: THREE.Material, position: Point, size: Point): void
  ring(material: THREE.Material, position: Point, top: number, bottom: number, height: number, segments?: number): void
}

interface Finishes {
  plaster: THREE.Material
  stone: THREE.Material
  foundation: THREE.Material
  windowFrame: THREE.Material
  glazing: THREE.Material
  roof: THREE.Material
  skyGlass: THREE.Material
  metal: THREE.Material
}

function orientedBox(parts: Parts, material: THREE.Material, center: Point, size: Point, angle: number) {
  parts.add(new THREE.BoxGeometry(...size).rotateY(angle), material, center)
}

// Local horizontal coordinates of a facade detail: u runs along the bay, v towards the street.
function face(parts: Parts, x: number, z: number, angle: number) {
  const sin = Math.sin(angle), cos = Math.cos(angle)
  const position = (u: number, y: number, v: number): Point => [x + u * cos + v * sin, y, z - u * sin + v * cos]
  return {
    box(material: THREE.Material, u: number, y: number, v: number, width: number, height: number, depth: number) {
      orientedBox(parts, material, position(u, y, v), [width, height, depth], angle)
    },
    arch(m: Finishes, u: number, spring: number, v: number, radius: number, glass = m.skyGlass) {
      const window = new THREE.CircleGeometry(radius, 16, 0, Math.PI).rotateY(angle)
      parts.add(window, glass, position(u, spring, v))
      const border = new THREE.RingGeometry(radius, radius + 0.15, 16, 1, 0, Math.PI).rotateY(angle)
      parts.add(border, m.stone, position(u, spring, v + 0.04))
      this.box(m.stone, u, spring - 0.06, v + 0.04, 2 * radius + 0.37, 0.14, 0.21)
      this.box(m.windowFrame, u, spring + radius * 0.5, v + 0.025, 0.09, radius, 0.07)
      this.box(m.stone, u, spring + radius + 0.08, v + 0.12, 0.34, 0.31, 0.21)
    },
  }
}

export function drum(parts: Parts, m: Finishes) {
  const at = (y: number): Point => [-2, y, 0]
  const drumRadius = 37.5
  parts.ring(m.plaster, at(16.8), drumRadius, drumRadius, 3.0, 96)
  parts.ring(m.stone, at(15.52), 38.35, 37.75, 0.42, 96)
  parts.ring(m.stone, at(18.35), 37.86, drumRadius, 0.28, 96)
  parts.ring(m.roof, at(18.56), 37.86, 37.86, 0.14, 96)
  parts.ring(m.plaster, at(20.52), 31.5, 31.5, 3.94, 96)
  parts.ring(m.stone, at(19.12), 31.85, 31.85, 0.29, 96)
  parts.ring(m.stone, at(22.47), 31.9, 31.6, 0.43, 96)
  parts.ring(m.roof, at(22.72), 31.9, 31.9, 0.14, 96)

  // The screenshot shows lunettes on a lower, wider drum and grouped vertical lights above.
  for (let i = 0; i < 44; i++) {
    const angle = i * Math.PI * 2 / 44
    const bay = face(parts, -2 + drumRadius * Math.sin(angle), drumRadius * Math.cos(angle), angle)
    bay.arch(m, 0, 15.98, 0.04, 1.45)
  }
  for (let i = 0; i < 40; i++) {
    const angle = i * Math.PI * 2 / 40
    const bay = face(parts, -2 + 31.5 * Math.sin(angle), 31.5 * Math.cos(angle), angle)
    bay.box(m.windowFrame, 0, 20.71, 0.04, 3.56, 2.42, 0.12)
    for (const u of [-1.12, 0, 1.12]) bay.box(m.skyGlass, u, 20.72, 0.13, 1.00, 2.17, 0.08)
    bay.box(m.stone, 0, 19.49, 0.19, 3.78, 0.14, 0.34)
  }
}

export function foyer(parts: Parts, m: Finishes) {
  for (const side of [-1, 1]) {
    const z = side < 0 ? -14.95 : 17.44
    const bay = face(parts, -57.9, z, side < 0 ? Math.PI : 0)
    bay.box(m.foundation, 0, 0.42, 0.16, 43.5, 0.84, 0.55)
    bay.box(m.plaster, 0, 16.69, -0.52, 44.1, 3.40, 1.38)
    bay.box(m.stone, 0, 14.89, 0.51, 44.5, 0.46, 1.65)
    bay.box(m.stone, 0, 15.82, 0.61, 44.5, 0.31, 1.8)
    bay.box(m.stone, 0, 18.38, -0.2, 44.3, 0.34, 1.65)
    bay.box(m.roof, 0, 18.63, -0.19, 44.5, 0.16, 1.67)
    for (let i = 0; i < 30; i++) bay.box(m.stone, (i - 14.5) * 1.46, 15.45, 0.81, 0.66, 0.49, 0.93)

    for (let i = 0; i < 7; i++) {
      const u = (i - 3) * 5.55
      // Broad projecting piers, tall traceried lights, then a balcony rail above dark doors.
      bay.box(m.windowFrame, u, 9.73, 0.11, 3.05, 8.84, 0.18)
      bay.box(m.glazing, u, 9.73, 0.25, 2.73, 8.53, 0.10)
      for (const offset of [-0.55, 0.55]) bay.box(m.windowFrame, u + offset, 9.73, 0.33, 0.10, 8.53, 0.08)
      for (let h = 0; h < 6; h++) {
        const y = 6.08 + h * 1.43
        for (const sign of [-1, 1]) {
          const bar = new THREE.BoxGeometry(0.085, 1.78, 0.08)
            .rotateZ(sign * 0.59).rotateY(side < 0 ? Math.PI : 0)
          parts.add(bar, m.windowFrame, [-57.9 + side * u, y, z + side * 0.37])
        }
      }
      bay.box(m.metal, u, 2.47, 0.12, 3.46, 4.08, 0.18)
      for (const v of [-0.74, 0.74]) bay.box(m.glazing, u + v, 2.48, 0.25, 1.29, 3.62, 0.10)
      bay.box(m.metal, u, 4.84, 0.53, 3.59, 0.54, 0.81)
      bay.box(m.metal, u, 5.80, 0.65, 3.57, 0.11, 0.38)
      for (let k = -3; k <= 3; k++) bay.box(m.metal, u + k * 0.45, 5.42, 0.62, 0.085, 0.71, 0.12)
      bay.arch(m, u, 16.23, 0.29, 1.24)
    }
    for (let i = 0; i <= 7; i++) {
      const u = (i - 3.5) * 5.55
      bay.box(m.foundation, u, 0.55, 0.49, 2.30, 1.10, 1.27)
      bay.box(m.stone, u, 7.38, 0.41, 1.85, 12.62, 1.14)
      for (const edge of [-0.74, 0.74]) bay.box(m.plaster, u + edge, 7.37, 0.99, 0.10, 12.31, 0.11)
      bay.box(m.metal, u, 14.17, 0.53, 2.17, 0.98, 1.33)
      bay.box(m.windowFrame, u, 13.53, 0.49, 1.98, 0.22, 1.25)
    }
  }
}

export function curvedBays(parts: Parts, m: Finishes, points: [number, number][]) {
  for (const [start, end] of [[8, 23], [26, 41]]) {
    for (let i = start; i < end; i++) {
      const [x, z] = points[i], [nextX, nextZ] = points[i + 1]
      const dx = nextX - x, dz = nextZ - z, width = Math.hypot(dx, dz)
      const bay = face(parts, (x + nextX) / 2, (z + nextZ) / 2, Math.atan2(dz, -dx))
      const windowWidth = Math.min(width * 0.60, 3.24)
      bay.box(m.foundation, 0, 0.44, 0.07, width, 0.88, 0.35)
      bay.box(m.stone, -width / 2 + 0.35, 7.45, 0.27, 0.84, 13.05, 0.84)
      bay.box(m.metal, -width / 2 + 0.35, 14.26, 0.32, 1.15, 0.79, 1.03)
      bay.box(m.windowFrame, 0, 3.07, 0.06, windowWidth, 4.65, 0.13)
      for (const k of [-1, 0, 1]) bay.box(m.glazing, k * windowWidth / 3.2, 3.07, 0.16, windowWidth * 0.27, 4.38, 0.11)
      bay.box(m.stone, 0, 6.02, 0.19, width - 0.56, 0.31, 0.60)
      bay.box(m.glazing, 0, 8.26, 0.10, windowWidth * 0.65, 2.70, 0.12)
      bay.box(m.stone, 0, 6.87, 0.18, windowWidth * 0.8, 0.16, 0.54)
      bay.box(m.glazing, 0, 12.48, 0.09, windowWidth, 2.12, 0.14)
      bay.box(m.windowFrame, 0, 12.48, 0.18, 0.11, 2.12, 0.08)
      bay.box(m.stone, 0, 11.36, 0.23, windowWidth + 0.15, 0.17, 0.57)
      bay.box(m.stone, 0, 15.0, 0.33, width + 0.20, 0.36, 1.42)
      for (const offset of [-0.33, 0, 0.33]) bay.box(m.stone, width * offset, 14.73, 0.52, 0.56, 0.42, 0.81)
    }
  }
}

export function portico(parts: Parts, m: Finishes) {
  const axis = 1.1, frontX = -84.95
  // Reuse the level's original stair run and landing height.
  for (let i = 0; i < 5; i++) {
    const y = (i + 1) * 0.157
    parts.box(m.foundation, [-87.34 + i * 0.45, y / 2, axis], [0.45, y, 74])
  }
  parts.box(m.foundation, [-82.5, 0.45, axis], [5.75, 0.9, 74])
  parts.box(m.plaster, [-83.65, 16.55, axis], [7.86, 1.92, 54.42])
  parts.box(m.stone, [-83.65, 15.60, axis], [8.08, 0.36, 55])
  parts.box(m.stone, [-83.65, 17.72, axis], [8.08, 0.43, 55])
  parts.box(m.plaster, [-83.49, 18.30, axis], [7.58, 0.76, 54.3])
  parts.box(m.roof, [-83.60, 18.78, axis], [7.94, 0.21, 54.76])
  for (const offset of [-12.8, 12.8]) {
    parts.box(m.stone, [-83.55, 19.17, axis + offset], [6.7, 0.75, 5.1])
    parts.box(m.roof, [-83.55, 19.61, axis + offset], [6.9, 0.18, 5.43])
  }
  for (let i = 0; i < 38; i++) {
    parts.box(m.stone, [-87.43, 17.18, axis + (i - 18.5) * 1.42], [0.49, 0.56, 0.73])
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) parts.box(m.stone, [-86.66 + 1.43 * i, 17.18, axis + side * 27.08], [0.73, 0.56, 0.75])
  }

  function pier(x: number, z: number) {
    parts.box(m.foundation, [x, 1.25, z], [2.19, 0.70, 2.25])
    parts.box(m.foundation, [x, 1.70, z], [2.07, 0.20, 2.11])
    parts.box(m.stone, [x, 8.10, z], [1.63, 12.67, 1.72])
    for (const offset of [-0.71, 0.71]) parts.box(m.plaster, [x - 0.83, 8.10, z + offset], [0.08, 12.52, 0.095])
    parts.box(m.stone, [x, 14.46, z], [1.93, 0.20, 1.99])
    parts.box(m.windowFrame, [x, 14.65, z], [1.87, 0.21, 1.97])
    parts.box(m.metal, [x, 15.00, z], [2.04, 0.55, 2.13])
    parts.box(m.metal, [x, 15.38, z], [2.30, 0.24, 2.39])
  }
  for (let i = 0; i < 12; i++) pier(frontX, axis + (i - 5.5) * 4.73)
  for (const offset of [-5.5, -4.5, 4.5, 5.5]) pier(-81.32, axis + offset * 4.73)

  const front = face(parts, -79.6, axis, -Math.PI / 2)
  for (let i = -2; i <= 2; i++) {
    const u = i * 5.75
    front.box(m.metal, u, 3.24, 0.11, 3.71, 4.75, 0.23)
    for (const column of [-1, 0, 1]) front.box(m.glazing, u + column * 1.13, 3.20, 0.25, 0.99, 4.35, 0.13)
    front.arch(m, u, 5.66, 0.15, 1.86, m.glazing)
  }
}

function lantern(parts: Parts, m: Finishes, x: number, z: number) {
  const stem: Point = [x, 0.80, z]
  const pole = (y: number, top: number, bottom: number, height: number) =>
    parts.ring(m.metal, [x, stem[1] + y, z], top, bottom, height, 10)
  parts.box(m.foundation, [x, 0.95, z], [1.42, 0.85, 1.47])
  pole(0.73, 0.37, 0.43, 0.35)
  pole(1.12, 0.22, 0.34, 0.46)
  pole(3.02, 0.105, 0.15, 3.40)
  pole(4.70, 0.19, 0.21, 0.18)
  for (let k = 0; k < 5; k++) {
    const h = k === 4 ? 5.37 : 5.10
    const angle = k * Math.PI / 2 + Math.PI / 4
    const dx = k === 4 ? 0 : Math.cos(angle), dz = k === 4 ? 0 : Math.sin(angle)
    const to = (r: number, y: number) => new THREE.Vector3(dx * r, y, dz * r)
    const arm = new THREE.CatmullRomCurve3([to(0, 4.50), to(0.29, 4.77), to(0.64, 4.85), to(0.80, h)])
    if (k < 4) parts.add(new THREE.TubeGeometry(arm, 7, 0.072, 6, false), m.metal, stem)
    else pole(5.02, 0.085, 0.10, 0.72)
    const cx = x + 0.80 * dx, cz = z + 0.80 * dz, base = stem[1] + h
    parts.ring(m.metal, [cx, base + 0.07, cz], 0.20, 0.11, 0.15, 4)
    parts.ring(m.skyGlass, [cx, base + 0.33, cz], 0.28, 0.18, 0.43, 4)
    for (let edge = 0; edge < 4; edge++) {
      const yaw = edge * Math.PI / 2
      const frame = new THREE.CylinderGeometry(0.025, 0.025, 0.47, 4)
        .rotateX(0.23).rotateY(yaw)
      parts.add(frame, m.metal, [cx + 0.23 * Math.sin(yaw), base + 0.33, cz + 0.23 * Math.cos(yaw)])
    }
    parts.ring(m.metal, [cx, base + 0.59, cz], 0.11, 0.33, 0.15, 4)
    parts.ring(m.metal, [cx, base + 0.71, cz], 0.012, 0.08, 0.14, 6)
  }
}

export function forecourt(parts: Parts, m: Finishes) {
  for (const offset of [-24.1, 24.1]) lantern(parts, m, -86.10, 1.1 + offset)

}
