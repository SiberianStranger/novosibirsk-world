import * as THREE from 'three'
import { operaLanding, operaLampPlinths, operaPierPlinths, operaTreads } from '../world/street-levels'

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
  lanternGlass?: THREE.Material
  metal: THREE.Material
}

function orientedBox(parts: Parts, material: THREE.Material, center: Point, size: Point, angle: number) {
  parts.add(new THREE.BoxGeometry(...size).rotateY(angle), material, center)
}

function capital(parts: Parts, m: Finishes, x: number, y: number, z: number, w: number, d: number, angle = 0) {
  orientedBox(parts, m.metal, [x, y, z], [w * 1.09, 0.13, d * 1.09], angle)
  orientedBox(parts, m.metal, [x, y + 0.20, z], [w * 1.18, 0.26, d * 1.18], angle)
  orientedBox(parts, m.metal, [x, y + 0.47, z], [w * 1.28, 0.30, d * 1.28], angle)
  const sin = Math.sin(angle), cos = Math.cos(angle)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const u = sx * w * 0.59, v = sz * d * 0.59
    orientedBox(parts, m.metal, [x + u * cos + v * sin, y + 0.67, z - u * sin + v * cos], [0.32, 0.23, 0.32], angle)
  }
  orientedBox(parts, m.metal, [x, y + 0.80, z], [w * 1.38, 0.15, d * 1.38], angle)
  orientedBox(parts, m.metal, [x, y + 0.96, z], [w * 1.45, 0.17, d * 1.45], angle)
}

// Local horizontal coordinates of a facade detail: u runs along the bay, v towards the street.
function face(parts: Parts, x: number, z: number, angle: number) {
  const sin = Math.sin(angle), cos = Math.cos(angle)
  const position = (u: number, y: number, v: number): Point => [x + u * cos + v * sin, y, z - u * sin + v * cos]
  return {
    at: position,
    box(material: THREE.Material, u: number, y: number, v: number, width: number, height: number, depth: number) {
      orientedBox(parts, material, position(u, y, v), [width, height, depth], angle)
    },
    framedWindow(m: Finishes, u: number, y: number, width: number, height: number, cols = 2, rows = 2, v = 0.06) {
      this.box(m.stone, u, y, v + 0.04, width + 0.30, height + 0.28, 0.16)
      this.box(m.stone, u, y - height / 2 - 0.11, v + 0.11, width + 0.44, 0.13, 0.30)
      this.box(m.stone, u, y + height / 2 + 0.14, v + 0.12, width + 0.48, 0.16, 0.32)
      this.box(m.windowFrame, u, y, v + 0.13, width, height, 0.09)
      this.box(m.glazing, u, y, v + 0.18, width - 0.14, height - 0.14, 0.05)
      for (let c = 1; c < cols; c++) {
        this.box(m.windowFrame, u + (c / cols - 0.5) * (width - 0.12), y, v + 0.21, 0.065, height - 0.12, 0.04)
      }
      for (let r = 1; r < rows; r++) {
        this.box(m.windowFrame, u, y + (r / rows - 0.5) * (height - 0.12), v + 0.21, width - 0.12, 0.06, 0.04)
      }
    },
    arch(m: Finishes, u: number, spring: number, v: number, radius: number, glass = m.skyGlass) {
      const window = new THREE.CircleGeometry(radius, 16, 0, Math.PI).rotateY(angle)
      parts.add(window, glass, position(u, spring, v))
      const border = new THREE.RingGeometry(radius, radius + 0.16, 16, 1, 0, Math.PI).rotateY(angle)
      parts.add(border, m.stone, position(u, spring, v + 0.045))
      this.box(m.stone, u, spring - 0.06, v + 0.04, 2 * radius + 0.38, 0.14, 0.22)
      this.box(m.windowFrame, u, spring + radius * 0.5, v + 0.025, 0.085, radius, 0.07)
      for (const side of [-0.48, 0.48]) {
        this.box(m.windowFrame, u + side * radius, spring + radius * 0.42, v + 0.025, 0.065, radius * 0.84, 0.06)
      }
      this.box(m.stone, u, spring + radius + 0.09, v + 0.13, 0.36, 0.34, 0.24)
    },
  }
}

export function drum(parts: Parts, m: Finishes) {
  const at = (y: number): Point => [-2, y, 0]
  const drumRadius = 37.5
  parts.ring(m.plaster, at(16.8), drumRadius, drumRadius, 3.0, 96)
  parts.ring(m.stone, at(15.52), 38.42, 37.75, 0.44, 96)
  parts.ring(m.stone, at(18.22), 37.78, drumRadius, 0.18, 96)
  parts.ring(m.stone, at(18.42), 38.08, 37.76, 0.26, 96)
  parts.ring(m.roof, at(18.60), 38.10, 38.10, 0.12, 96)
  parts.ring(m.plaster, at(20.52), 31.5, 31.5, 3.94, 96)
  parts.ring(m.stone, at(19.12), 31.88, 31.88, 0.30, 96)
  parts.ring(m.stone, at(22.24), 31.76, 31.52, 0.20, 96)
  parts.ring(m.stone, at(22.50), 32.06, 31.68, 0.36, 96)
  parts.ring(m.roof, at(22.73), 32.08, 32.08, 0.13, 96)

  // Classical vase profile for the attic balustrade recorded in the 1980 monument passport.
  const vaseProfile = [
    [0.18, 0], [0.22, 0.08], [0.11, 0.18], [0.27, 0.38], [0.29, 0.52], [0.18, 0.68], [0.23, 0.76], [0.06, 0.86],
  ].map(([r, h]) => new THREE.Vector2(r, h))

  // Lower wider drum: 44 semicircular lunettes with paired pilasters, modillions, and attic balustrade with vases.
  for (let i = 0; i < 44; i++) {
    const angle = i * Math.PI * 2 / 44
    const bay = face(parts, -2 + drumRadius * Math.sin(angle), drumRadius * Math.cos(angle), angle)
    bay.arch(m, 0, 15.98, 0.04, 1.45)
    const halfSpan = drumRadius * Math.PI / 44
    bay.box(m.stone, halfSpan, 16.92, 0.08, 0.56, 2.38, 0.22)
    for (const mOffset of [-0.5, 0.5]) bay.box(m.stone, mOffset * halfSpan, 18.08, 0.24, 0.36, 0.24, 0.46)
    // Open attic balustrade around the lower drum cornice, with pedestals and vases every second axis.
    const bal = face(parts, -2 + 37.65 * Math.sin(angle), 37.65 * Math.cos(angle), angle)
    bal.box(m.stone, 0, 18.74, 0, halfSpan * 1.96, 0.12, 0.26)
    bal.box(m.stone, 0, 19.34, 0, halfSpan * 1.96, 0.11, 0.28)
    for (const b of [-0.62, -0.22, 0.22, 0.62]) {
      bal.box(m.stone, b * halfSpan, 19.04, 0, 0.13, 0.48, 0.14)
    }
    if (i % 2 === 0) {
      bal.box(m.stone, halfSpan, 19.06, 0.02, 0.58, 0.76, 0.48)
      parts.add(new THREE.LatheGeometry(vaseProfile, 8), m.stone, bal.at(halfSpan, 19.44, 0.02))
    }
  }
  // Upper colonnaded drum beneath the 60 m dome: 40 tripartite vertical bays separated by stone piers + dentils.
  for (let i = 0; i < 40; i++) {
    const angle = i * Math.PI * 2 / 40
    const bay = face(parts, -2 + 31.5 * Math.sin(angle), 31.5 * Math.cos(angle), angle)
    const halfSpan = 31.5 * Math.PI / 40
    bay.box(m.windowFrame, 0, 20.71, 0.04, 3.44, 2.42, 0.12)
    for (const u of [-1.08, 0, 1.08]) bay.box(m.skyGlass, u, 20.72, 0.13, 0.96, 2.17, 0.08)
    for (const mullion of [-0.54, 0.54]) bay.box(m.stone, mullion, 20.72, 0.16, 0.16, 2.38, 0.20)
    bay.box(m.stone, halfSpan, 20.74, 0.18, 0.66, 2.94, 0.34)
    bay.box(m.stone, 0, 19.49, 0.19, 3.78, 0.15, 0.34)
    for (const dOffset of [-0.5, 0, 0.5]) bay.box(m.stone, dOffset * halfSpan * 1.3, 22.12, 0.22, 0.30, 0.20, 0.36)
  }
}

export function foyer(parts: Parts, m: Finishes) {
  for (const side of [-1, 1]) {
    const z = side < 0 ? -14.95 : 17.44
    const yaw = side < 0 ? Math.PI : 0
    const bay = face(parts, -57.9, z, yaw)
    bay.box(m.foundation, 0, 0.45, 0.18, 43.8, 0.90, 0.62)
    bay.box(m.plaster, 0, 16.69, -0.52, 44.1, 3.40, 1.38)
    bay.box(m.stone, 0, 14.89, 0.51, 44.5, 0.46, 1.65)
    bay.box(m.stone, 0, 15.82, 0.61, 44.5, 0.31, 1.82)
    bay.box(m.stone, 0, 18.38, -0.2, 44.3, 0.34, 1.65)
    bay.box(m.roof, 0, 18.63, -0.19, 44.5, 0.16, 1.67)
    for (let i = 0; i < 30; i++) bay.box(m.stone, (i - 14.5) * 1.46, 15.45, 0.82, 0.64, 0.48, 0.95)

    for (let i = 0; i < 7; i++) {
      const u = (i - 3) * 5.55
      // Broad projecting piers, tall traceried lights, then a balcony rail above dark doors.
      bay.box(m.windowFrame, u, 9.73, 0.11, 3.05, 8.84, 0.18)
      bay.box(m.glazing, u, 9.73, 0.25, 2.73, 8.53, 0.10)
      for (const offset of [-0.55, 0.55]) bay.box(m.windowFrame, u + offset, 9.73, 0.33, 0.10, 8.53, 0.08)
      for (let h = 0; h < 6; h++) {
        const y = 6.08 + h * 1.43
        bay.box(m.windowFrame, u, y - 0.715, 0.33, 2.73, 0.065, 0.07)
        for (const sign of [-1, 1]) {
          const bar = new THREE.BoxGeometry(0.08, 1.76, 0.075)
            .rotateZ(sign * 0.59).rotateY(yaw)
          parts.add(bar, m.windowFrame, [-57.9 + side * u, y, z + side * 0.37])
        }
      }
      bay.box(m.metal, u, 2.47, 0.12, 3.46, 4.08, 0.18)
      for (const v of [-0.74, 0.74]) bay.box(m.glazing, u + v, 2.48, 0.25, 1.29, 3.62, 0.10)
      bay.box(m.metal, u, 4.84, 0.53, 3.62, 0.54, 0.84)
      bay.box(m.metal, u, 5.82, 0.65, 3.60, 0.12, 0.40)
      bay.box(m.metal, u, 5.18, 0.65, 3.60, 0.10, 0.36)
      for (let k = -3; k <= 3; k++) bay.box(m.metal, u + k * 0.46, 5.50, 0.63, 0.09, 0.54, 0.13)
      bay.arch(m, u, 16.23, 0.29, 1.24)
    }
    for (let i = 0; i <= 7; i++) {
      const u = (i - 3.5) * 5.55
      bay.box(m.foundation, u, 0.55, 0.49, 2.34, 1.10, 1.30)
      bay.box(m.foundation, u, 1.18, 0.47, 2.12, 0.18, 1.18)
      bay.box(m.stone, u, 7.42, 0.41, 1.85, 12.32, 1.14)
      for (const edge of [-0.74, 0.74]) bay.box(m.plaster, u + edge, 7.42, 0.99, 0.10, 12.16, 0.11)
      const capPos = bay.at(u, 13.62, 0.46)
      capital(parts, m, capPos[0], capPos[1], capPos[2], 1.72, 1.12, yaw)
      bay.box(m.stone, u, 17.08, -0.02, 0.86, 2.30, 0.46)
    }
    // East transition bay before the curved auditorium gallery (visible in 2022 oblique views).
    const trU = side < 0 ? -20.85 : 20.85
    bay.box(m.metal, trU, 2.05, 0.08, 1.76, 3.20, 0.16)
    bay.framedWindow(m, trU, 6.45, 1.56, 2.28, 2, 2, 0.04)
    bay.framedWindow(m, trU, 10.95, 1.56, 2.18, 2, 2, 0.04)
  }
}

export function curvedBays(parts: Parts, m: Finishes, points: [number, number][]) {
  for (const [start, end] of [[8, 23], [26, 41]]) {
    for (let i = start; i < end; i++) {
      const [x, z] = points[i], [nextX, nextZ] = points[i + 1]
      const dx = nextX - x, dz = nextZ - z, width = Math.hypot(dx, dz)
      const angle = Math.atan2(dz, -dx)
      const bay = face(parts, (x + nextX) / 2, (z + nextZ) / 2, angle)
      const windowWidth = Math.min(width * 0.58, 3.16)
      bay.box(m.foundation, 0, 0.46, 0.09, width + 0.06, 0.92, 0.42)
      const colU = -width / 2 + 0.35
      bay.box(m.foundation, colU, 0.58, 0.34, 1.38, 1.16, 1.16)
      bay.box(m.stone, colU, 7.36, 0.28, 0.96, 12.42, 0.96)
      for (const f of [-0.36, 0.36]) bay.box(m.plaster, colU + f, 7.36, 0.77, 0.08, 12.1, 0.08)
      const capAt = bay.at(colU, 13.62, 0.30)
      capital(parts, m, capAt[0], capAt[1], capAt[2], 0.94, 0.94, angle)

      // Ground gallery tripartite glazed doors/lights.
      bay.box(m.windowFrame, 0, 3.07, 0.06, windowWidth, 4.65, 0.13)
      for (const k of [-1, 0, 1]) bay.box(m.glazing, k * windowWidth / 3.2, 3.07, 0.16, windowWidth * 0.27, 4.38, 0.11)
      bay.box(m.windowFrame, 0, 4.18, 0.21, windowWidth - 0.10, 0.08, 0.06)
      bay.box(m.stone, 0, 5.96, 0.20, width + 0.08, 0.32, 0.62)

      // Second-floor window in molded stone architrave.
      bay.framedWindow(m, 0, 8.28, windowWidth * 0.66, 2.58, 2, 2, 0.05)
      bay.box(m.stone, 0, 10.88, 0.20, width + 0.08, 0.24, 0.56)

      // Third-floor recessed loggia with light classical balustrade (passport-page-5 & 2022 frame 04).
      bay.box(m.glazing, 0, 12.56, 0.05, windowWidth, 2.24, 0.10)
      bay.box(m.windowFrame, 0, 12.56, 0.11, 0.10, 2.24, 0.06)
      bay.box(m.stone, 0, 11.34, 0.26, windowWidth + 0.34, 0.16, 0.62)
      bay.box(m.stone, 0, 12.10, 0.42, windowWidth + 0.24, 0.10, 0.20)
      for (let b = -2; b <= 2; b++) {
        bay.box(m.stone, b * (windowWidth * 0.21), 11.72, 0.42, 0.11, 0.62, 0.12)
      }

      // Main entablature with modillions.
      bay.box(m.stone, 0, 14.68, 0.24, width + 0.16, 0.28, 0.92)
      bay.box(m.stone, 0, 15.10, 0.36, width + 0.24, 0.38, 1.48)
      for (const offset of [-0.33, 0, 0.33]) bay.box(m.stone, width * offset, 14.82, 0.56, 0.54, 0.38, 0.84)
    }
  }
}

export function stageWings(parts: Parts, m: Finishes) {
  // 4-storey 39 x 23 m north & south stage/administrative wings (passport sections II & III).
  for (const side of [-1, 1]) {
    const westX = side < 0 ? 20.45 : 22.05
    const eastX = side < 0 ? 45.55 : 47.60
    const outerZ = side < 0 ? -69.18 : 69.22
    const midZ = side * 50.8
    const midX = (westX + eastX) / 2

    // West wing elevation facing the square/park approach: 7 bays, ground pilaster loggia + 3 upper rows.
    const west = face(parts, westX, midZ, -Math.PI / 2)
    west.box(m.foundation, 0, 0.46, 0.10, 36.2, 0.92, 0.44)
    west.box(m.stone, 0, 5.08, 0.18, 36.4, 0.26, 0.52)
    west.box(m.stone, 0, 15.05, 0.28, 36.8, 0.38, 1.24)
    for (let i = 0; i < 24; i++) west.box(m.stone, (i - 11.5) * 1.48, 14.74, 0.46, 0.48, 0.36, 0.72)
    for (let i = 0; i <= 7; i++) {
      const u = (i - 3.5) * 4.95
      west.box(m.foundation, u, 0.56, 0.24, 1.08, 1.12, 0.72)
      west.box(m.stone, u, 7.65, 0.20, 0.86, 13.10, 0.64)
      if (i < 7) {
        const wu = u + 2.475
        west.framedWindow(m, wu, 2.85, 2.04, 3.25, 2, 3, 0.04)
        west.framedWindow(m, wu, 6.75, 1.88, 2.38, 2, 2, 0.04)
        west.framedWindow(m, wu, 9.95, 1.88, 2.26, 2, 2, 0.04)
        west.framedWindow(m, wu, 12.95, 1.88, 1.96, 2, 2, 0.04)
      }
    }

    // Outer north/south end walls facing Ordzhonikidze and Deputatskaya (25 m wide, 5 bays x 4 storeys).
    const end = face(parts, midX, outerZ, side < 0 ? Math.PI : 0)
    end.box(m.foundation, 0, 0.46, 0.12, 25.2, 0.92, 0.48)
    end.box(m.stone, 0, 5.08, 0.18, 25.4, 0.26, 0.52)
    end.box(m.stone, 0, 15.05, 0.28, 25.8, 0.38, 1.24)
    for (let i = 0; i < 17; i++) end.box(m.stone, (i - 8) * 1.46, 14.74, 0.46, 0.48, 0.36, 0.72)
    for (let i = 0; i <= 5; i++) {
      const u = (i - 2.5) * 4.65
      end.box(m.stone, u, 7.65, 0.18, 0.84, 13.10, 0.58)
      if (i < 5) {
        const wu = u + 2.325
        if (i === 2) {
          // Central stage/staff portal with granite steps and cantilevered stone canopy.
          end.box(m.foundation, wu, 0.26, 0.58, 3.30, 0.52, 1.16)
          end.box(m.metal, wu, 2.38, 0.10, 2.36, 3.68, 0.18)
          for (const d of [-0.52, 0.52]) end.box(m.glazing, wu + d, 2.40, 0.18, 0.86, 3.12, 0.08)
          end.box(m.stone, wu, 4.46, 0.68, 3.56, 0.26, 1.38)
        } else {
          end.framedWindow(m, wu, 2.85, 1.92, 3.10, 2, 2, 0.04)
        }
        end.framedWindow(m, wu, 6.75, 1.84, 2.34, 2, 2, 0.04)
        end.framedWindow(m, wu, 9.95, 1.84, 2.22, 2, 2, 0.04)
        end.framedWindow(m, wu, 12.95, 1.84, 1.94, 2, 2, 0.04)
      }
    }

    // East wing elevation facing the tram loop / rear park: 7 bays x 4 storeys.
    const east = face(parts, eastX, midZ, Math.PI / 2)
    east.box(m.foundation, 0, 0.46, 0.10, 36.2, 0.92, 0.44)
    east.box(m.stone, 0, 5.08, 0.16, 36.4, 0.24, 0.48)
    east.box(m.stone, 0, 15.05, 0.26, 36.8, 0.36, 1.16)
    for (let i = 0; i < 7; i++) {
      const wu = (i - 3) * 4.95
      east.framedWindow(m, wu, 2.85, 1.92, 3.10, 2, 2, 0.04)
      east.framedWindow(m, wu, 6.75, 1.84, 2.34, 2, 2, 0.04)
      east.framedWindow(m, wu, 9.95, 1.84, 2.22, 2, 2, 0.04)
      east.framedWindow(m, wu, 12.95, 1.84, 1.94, 2, 2, 0.04)
    }
  }
}

export function portico(parts: Parts, m: Finishes) {
  const axis = 1.1
  for (const { x, z, width, depth, height } of [...operaTreads, operaLanding]) {
    parts.box(m.foundation, [x, height / 2, z], [width, height, depth])
  }
  // Outer granite stair cheek blocks outside the 74 m tread run.
  for (const side of [-1, 1]) {
    parts.box(m.foundation, [-85.45, 0.56, axis + side * 37.38], [4.35, 1.12, 0.76])
    parts.box(m.stone, [-85.45, 1.18, axis + side * 37.38], [4.52, 0.14, 0.88])
  }

  // Coffered portico ceiling soffit: 12 transverse beams + front/return soffit beams.
  for (let i = 0; i < 12; i++) {
    const z = axis + (i - 5.5) * 4.73
    parts.box(m.stone, [-82.25, 15.52, z], [5.42, 0.24, 0.72])
  }
  parts.box(m.stone, [-84.95, 15.52, axis], [1.78, 0.24, 53.8])
  parts.box(m.stone, [-80.15, 15.52, axis], [1.10, 0.24, 53.8])

  // Stepped classical entablature, dentil band, modillions, and overhanging corona.
  parts.box(m.stone, [-83.65, 15.60, axis], [8.08, 0.24, 55.0])
  parts.box(m.stone, [-83.65, 15.80, axis], [8.22, 0.20, 55.16])
  parts.box(m.plaster, [-83.65, 16.58, axis], [7.86, 1.84, 54.42])
  parts.box(m.stone, [-83.65, 17.44, axis], [8.16, 0.14, 55.12])
  parts.box(m.stone, [-83.65, 17.72, axis], [8.34, 0.36, 55.34])
  parts.box(m.stone, [-83.65, 17.95, axis], [8.50, 0.14, 55.50])

  for (let i = 0; i < 38; i++) {
    parts.box(m.stone, [-87.48, 17.20, axis + (i - 18.5) * 1.42], [0.54, 0.52, 0.70])
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      parts.box(m.stone, [-86.95 + 1.32 * i, 17.20, axis + side * 27.14], [0.70, 0.52, 0.74])
    }
  }

  // Stepped portico attic: two flanking pylons + raised central attic body + open stone balustrade over piers.
  parts.box(m.plaster, [-83.49, 18.22, axis], [7.54, 0.42, 54.24])
  parts.box(m.roof, [-83.60, 18.48, axis], [7.94, 0.14, 54.76])
  // Central raised attic connecting the two pylons (passport-page-8 & 2022 front panorama 07).
  parts.box(m.plaster, [-82.92, 18.74, axis], [5.56, 1.22, 20.4])
  parts.box(m.stone, [-82.92, 19.42, axis], [5.88, 0.20, 20.72])
  parts.box(m.roof, [-82.92, 19.57, axis], [5.94, 0.12, 20.80])
  for (const offset of [-12.8, 12.8]) {
    parts.box(m.stone, [-83.55, 18.82, axis + offset], [6.74, 1.48, 5.20])
    parts.box(m.plaster, [-86.94, 18.78, axis + offset], [0.10, 0.86, 3.64])
    parts.box(m.stone, [-83.55, 19.62, axis + offset], [7.02, 0.20, 5.52])
    parts.box(m.roof, [-83.55, 19.78, axis + offset], [7.08, 0.14, 5.58])
  }
  // Open stone balustrade along the portico front and side returns, with pedestals over all 12 piers.
  for (let i = 0; i < 12; i++) {
    const z = axis + (i - 5.5) * 4.73
    const onPylon = Math.abs(z - (axis - 12.8)) < 2.75 || Math.abs(z - (axis + 12.8)) < 2.75
    if (!onPylon) parts.box(m.stone, [-87.12, 18.48, z], [0.64, 0.82, 0.74])
    if (i < 11) {
      const midZ = z + 2.365
      const spanBlocked = Math.abs(midZ - (axis - 12.8)) < 2.45 || Math.abs(midZ - (axis + 12.8)) < 2.45
      if (!spanBlocked) {
        parts.box(m.stone, [-87.12, 18.18, midZ], [0.34, 0.12, 4.02])
        parts.box(m.stone, [-87.12, 18.80, midZ], [0.38, 0.12, 4.06])
        for (let b = -2; b <= 2; b++) {
          parts.box(m.stone, [-87.12, 18.49, midZ + b * 0.72], [0.16, 0.50, 0.16])
        }
      }
    }
  }
  for (const side of [-1, 1]) {
    const rz = axis + side * 26.86
    parts.box(m.stone, [-83.45, 18.18, rz], [6.90, 0.12, 0.34])
    parts.box(m.stone, [-83.45, 18.80, rz], [6.94, 0.12, 0.38])
    for (let b = 0; b < 7; b++) parts.box(m.stone, [-86.25 + b * 0.92, 18.49, rz], [0.16, 0.50, 0.16])
  }

  function pier(x: number, z: number, index: number) {
    parts.box(m.foundation, [x, 1.25, z], [2.19, 0.70, 2.25])
    parts.box(m.foundation, [x, 1.70, z], [2.07, 0.20, 2.11])
    parts.box(m.stone, [x, 1.88, z], [1.80, 0.16, 1.88])
    parts.box(m.stone, [x, 8.16, z], [1.63, 12.40, 1.72])
    // Vertical corner pilaster fillets on all four faces of each pier.
    for (const sx of [-0.825, 0.825]) {
      for (const offset of [-0.71, 0.71]) parts.box(m.plaster, [x + sx, 8.16, z + offset], [0.08, 12.24, 0.095])
    }
    for (const sz of [-0.87, 0.87]) {
      for (const offset of [-0.67, 0.67]) parts.box(m.plaster, [x + offset, 8.16, z + sz], [0.095, 12.24, 0.08])
    }
    capital(parts, m, x, 14.42, z, 1.63, 1.72)
    // Bronze playbill frames on the 6 central front-rank piers (visible in 2022 panorama 07).
    if (index >= 3 && index <= 8) {
      parts.box(m.metal, [x - 0.84, 2.74, z], [0.07, 1.36, 0.88])
      parts.box(m.windowFrame, [x - 0.865, 2.74, z], [0.04, 1.14, 0.68])
    }
  }
  operaPierPlinths.forEach(({ x, z }, index) => pier(x, z, index))

  // Vestibule front wall (x = -79.6): 5 rectangular portals + upper foyer windows in center,
  // flanked by 2 tall semicircular-arched niches (passport-page-5 & panorama 07) and outer service bays.
  const front = face(parts, -79.6, axis, -Math.PI / 2)
  for (let k = 0; k < 10; k++) {
    front.box(m.stone, (k - 4.5) * 4.73, 7.85, 0.10, 0.96, 13.70, 0.24)
  }
  for (let i = -2; i <= 2; i++) {
    const u = i * 4.73
    // Rectangular portal with stone architrave, cornice hood, and tripartite bronze-glazed doors.
    front.box(m.stone, u, 3.22, 0.12, 3.54, 4.68, 0.26)
    front.box(m.stone, u, 5.68, 0.26, 3.86, 0.28, 0.54)
    front.box(m.metal, u, 3.16, 0.19, 3.12, 4.44, 0.18)
    for (const column of [-1, 0, 1]) front.box(m.glazing, u + column * 0.96, 3.12, 0.26, 0.82, 4.08, 0.10)
    front.box(m.metal, u, 4.18, 0.30, 3.04, 0.09, 0.08)
    // Upper grand-vestibule window above each portal.
    front.framedWindow(m, u, 9.95, 2.76, 6.40, 3, 4, 0.06)
    if (i === 0) {
      // Sculpted circular crest medallion centered above main portal B6 (PastVu 1843842 & passport).
      parts.add(new THREE.CylinderGeometry(0.68, 0.68, 0.14, 16).rotateZ(Math.PI / 2), m.stone, [-79.28, 6.38, axis])
      parts.add(new THREE.CylinderGeometry(0.50, 0.50, 0.17, 16).rotateZ(Math.PI / 2), m.metal, [-79.25, 6.38, axis])
    }
  }
  // Three tall vertical theatre repertoire banners suspended between piers in bays B4, B6, B8 (2016–2021 refs).
  for (const bi of [-2, 0, 2]) {
    const bz = axis + bi * 4.73
    parts.box(m.metal, [-84.95, 13.88, bz], [0.09, 0.09, 2.24])
    parts.box(m.metal, [-84.95, 6.82, bz], [0.09, 0.09, 2.24])
    parts.box(m.windowFrame, [-84.95, 10.35, bz], [0.05, 6.96, 1.96])
    parts.box(m.stone, [-84.95, 10.35, bz], [0.065, 6.46, 1.68])
  }
  for (const side of [-1, 1]) {
    // Semicircular-arched outer niches between piers 3-4 and 9-10 (passport-page-5 & panorama 07).
    const nu = side * 3 * 4.73
    front.box(m.stone, nu, 3.55, 0.08, 3.28, 5.20, 0.18)
    front.box(m.metal, nu, 3.55, 0.14, 2.72, 5.10, 0.12)
    front.box(m.stone, nu, 6.12, 0.18, 3.44, 0.18, 0.34)
    front.arch(m, nu, 6.18, 0.15, 1.36, m.metal)
    front.framedWindow(m, nu, 10.85, 2.12, 3.40, 2, 2, 0.06)

    // Outermost vestibule bay: secondary doorway + two stacked mezzanine windows (passport-page-8).
    const ou = side * 4 * 4.73
    front.box(m.metal, ou, 2.28, 0.12, 1.84, 2.76, 0.16)
    front.framedWindow(m, ou, 6.15, 1.54, 2.16, 2, 2, 0.05)
    front.framedWindow(m, ou, 10.45, 1.54, 2.16, 2, 2, 0.05)
  }
}

function lantern(parts: Parts, m: Finishes, x: number, z: number) {
  const globeGlass = m.lanternGlass ?? m.skyGlass
  const stem: Point = [x, 0.80, z]
  const pole = (y: number, top: number, bottom: number, height: number) =>
    parts.ring(m.metal, [x, stem[1] + y, z], top, bottom, height, 10)
  parts.box(m.foundation, [x, 0.95, z], [1.42, 0.85, 1.47])
  parts.box(m.stone, [x, 1.41, z], [1.26, 0.10, 1.30])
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
    parts.ring(globeGlass, [cx, base + 0.33, cz], 0.28, 0.18, 0.43, 4)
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
  for (const { x, z } of operaLampPlinths) lantern(parts, m, x, z)
}
