import * as THREE from 'three';
import { ed4mGangway, type RailStockSpec } from '../world/rail-stock';

export interface ShellBatch {
  box(mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number): void;
  addGeometry(mat: THREE.Material, geometry: THREE.BufferGeometry): void;
  finish(): THREE.Group;
}

export function buildReferenceRailVehicle(spec: RailStockSpec, batch: () => ShellBatch) {
  const body = batch(), fittings = batch(), glazing = batch(), distant = batch();
  const cabin = batch(), doors = batch(), steps = batch(), axle = batch(), bogie = batch(), coupling = batch();
  const paint = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: .64 });
  const red = paint(0xbb1523), silver = paint(0xa7aeb4), roof = paint(0x62686d), dark = paint(0x303940);
  const black = paint(0x192328), metal = paint(0x778187), orange = paint(0xef4f18);
  const tint = paint(0x354b59), cream = paint(0xd7dbd1), cloth = paint(0x355d83);
  const pane = new THREE.MeshStandardMaterial({ color: 0x9ec3d2, opacity: .28, transparent: true, depthWrite: false });
  const cabinLight = new THREE.MeshStandardMaterial({ color: 0xe8e8da, emissive: 0xffecd3, emissiveIntensity: .64 });
  const whiteLamp = new THREE.MeshStandardMaterial({ color: 0xfff0d6, emissive: 0xffedca, emissiveIntensity: .58 });
  const marker = new THREE.MeshStandardMaterial({ color: 0xc02935, emissive: 0x87081b, emissiveIntensity: .51 });
  const floor = spec.interior?.floorY ?? 1.49;
  const loco = spec.id === 'ep2k';
  const head = spec.id === 'ed4m-head';
  const m = spec.id === 'ed4m-motor';
  const width = spec.bodyWidthM, half = width / 2, end = spec.bodyLengthM / 2;
  const top = loco ? 4.12 : 3.86;
  const crown = loco ? 4.55 : 4.253;
  const round = (target: ShellBatch, mat: THREE.Material, x: number, y: number, z: number,
    radius: number, length: number, axis: 'x' | 'y' | 'z', segments = 12, outerCap?: number) => {
    const mesh = new THREE.CylinderGeometry(radius, radius, length, segments, 1, outerCap === 0);
    // The wheel web overlaps the tyre. Keep its outward cap only. After the
    // Z rotation the cylinder's positive Y cap points along negative X.
    if (outerCap) {
      const indices = mesh.index!.array;
      const side = mesh.groups[0]!, cap = mesh.groups[outerCap < 0 ? 1 : 2]!;
      mesh.setIndex([...indices.slice(side.start, side.start + side.count), ...indices.slice(cap.start, cap.start + cap.count)]);
      mesh.clearGroups();
    }
    if (axis === 'x') mesh.rotateZ(Math.PI / 2);
    if (axis === 'z') mesh.rotateX(Math.PI / 2);
    mesh.translate(x, y, z);
    target.addGeometry(mat, mesh);
  };
  const bar = (target: ShellBatch, mat: THREE.Material, a: THREE.Vector3, b: THREE.Vector3, width: number) => {
    const direction = b.clone().sub(a);
    const mesh = new THREE.BoxGeometry(width, width, direction.length());
    mesh.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction.normalize()));
    const p = a.clone().lerp(b, .5);
    mesh.translate(p.x, p.y, p.z);
    target.addGeometry(mat, mesh);
  };
  const canopy = new THREE.Shape();
  canopy.moveTo(-half, top);
  canopy.quadraticCurveTo(-half * .9, crown, -half * .48, crown);
  canopy.lineTo(half * .48, crown);
  canopy.quadraticCurveTo(half * .9, crown, half, top);
  canopy.closePath();
  const arch = new THREE.ExtrudeGeometry(canopy, { depth: end * 2, bevelEnabled: false, curveSegments: 8 });
  arch.translate(0, 0, -end);
  body.addGeometry(roof, arch);
  const entries = (spec.interior?.doors ?? []).filter((d) => d.side === 1).sort((a, b) => a.z - b.z);
  const slots = entries.map((d) => ({ z: d.z, w: d.width, entry: true }));
  if (loco) {
    for (const z of [-end + 1.64, end - 1.64]) slots.push({ z, w: 1.05, entry: false });
  } else {
    for (let i = 0; i < (head ? 7 : 9); i++) slots.push({ z: -7.18 + i * 1.79, w: 1.39, entry: false });
    if (head) slots.push({ z: end - 2.02, w: 1.23, entry: false });
  }
  slots.sort((a, b) => a.z - b.z);
  for (const side of [-1, 1]) {
    const wall = (a: number, b: number, y0: number, y1: number, mat: THREE.Material) => {
      if (b - a > .002 && y1 - y0 > .002) body.box(mat, side * (half - .035), (y0 + y1) / 2, (a + b) / 2, .07, y1 - y0, b - a);
    };
    const uninterrupted = (a: number, b: number) => {
      wall(a, b, 1.10, 1.54, dark);
      wall(a, b, 1.54, top, Math.abs((a+b)/2) > end - 3.15 ? red : silver);
    };
    let last = -end;
    const low = loco ? 2.92 : 2.32, high = loco ? 3.74 : 3.37;
    for (const slot of slots) {
      const a = slot.z - slot.w / 2, b = slot.z + slot.w / 2;
      uninterrupted(last, a);
      if (slot.entry) {
        wall(a, b, entries[0]!.headY, top, red);
        for (const z of [a - .025, b + .025]) body.box(black, side * half, (floor + 3.41) / 2, z, .045, 3.41 - floor, .038);
      } else {
        wall(a, b, 1.10, 1.54, dark);
        wall(a, b, 1.54, low, Math.abs(slot.z) > end - 3.2 ? red : silver);
        wall(a, b, high, top, roof);
        glazing.box(pane, side * (half - .027), (low+high)/2, slot.z, .017, high-low, slot.w);
        distant.box(tint, side * (half - .027), (low+high)/2, slot.z, .018, high-low, slot.w);
        for (const y of [low, high]) body.box(black, side * half, y, slot.z, .041, .068, slot.w + .052);
        for (const z of [a, b]) body.box(black, side * half, (low+high)/2, z, .041, high-low, .043);
        if (!loco) body.box(metal, side * (half + .009), high - .24, slot.z, .026, .027, slot.w - .03);
      }
      last = b;
    }
    uninterrupted(last, end);
    if (!loco) {
      let a = -end + .12;
      for (const d of [...entries, { z: end, width: .14 }]) {
        const b = d.z - d.width / 2;
        for (const y of [1.75, 1.89, 2.03]) if (b > a)
          fittings.box(metal, side * half, y, (a+b)/2, .025, .022, b-a);
        a = d.z + d.width/2;
      }
    } else {
      for (const z of [-5.8, -4.0, -2.2, 2.2, 4.0, 5.8]) {
        body.box(roof, side * half, 3.49, z, .046, .64, 1.25);
        for (let n=0;n<8;n++) fittings.box(dark, side * (half + .026), 3.22 + n * .073, z, .018, .021, 1.16);
      }
    }
  }
  for (const sign of [-1, 1]) {
    const z = sign * end;
    if (loco || (head && sign === 1)) {
      // Local archive C02/C03 (ED4M) and F31/F37/F46 (EP2K). Coordinates
      // on the front plane use half body widths horizontally and metres vertically.
      const panel = (mat: THREE.Material, depth: number, points: [number, number][]) => {
        const face = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x * half, y)));
        const mesh = new THREE.ShapeGeometry(face);
        if (sign < 0) mesh.rotateY(Math.PI);
        mesh.translate(0, 0, z + depth * sign);
        body.addGeometry(mat, mesh);
      };
      const band = (mat: THREE.Material, y: number, h: number, w: number, d: number) =>
        body.box(mat, 0, y, z + sign * d, width * w, h, .035);
      // Fill all the way to the side walls and bridge the roof cap setback.
      body.box(red, 0, (1.10 + top) / 2, z - sign * .055, width, top - 1.10, .11);
      // Lens faces sit on opaque backing. A single outward disk avoids
      // drawing the hidden rear cap and barrel at either end of the engine.
      const lens = (target: ShellBatch, mat: THREE.Material, x: number, y: number, d: number, r: number) => {
        const disk = new THREE.CircleGeometry(r, 12);
        if (sign < 0) disk.rotateY(Math.PI);
        disk.translate(x, y, z + d * sign);
        target.addGeometry(mat, disk);
      };
      const lampY = loco ? 1.52 : 1.88;
      const highLamp = loco ? 4.04 : 3.86;
      if (loco) {
        panel(roof, .012, [[-1,3.75],[1,3.75],[1,top],[.78,4.34],[.48,4.5],[-.48,4.5],[-.78,4.34],[-1,top]]);
        band(black, 3.28, .99, .79, .035);
        band(tint, 3.28, .82, .73, .057);
        body.box(dark, 0, 3.28, z + sign * .083, .032, .82, .017);
        band(black, highLamp, .49, .18, .046);
        band(metal, 1.82, .25, 1, .026);
        band(dark, 1.405, .59, 1, .026);
        band(red, .86, .49, .94, .022);
      } else {
        band(roof, 3.75, .27, 1, .018);
        band(orange, lampY, .45, .99, .035);
        band(dark, 1.38, .55, 1, .025);
        panel(black, .061, [[-.18,4.02],[.18,4.02],[.14,3.88],[0,3.66],[-.14,3.88]]);
      }
      for (const side of [-1, 1]) {
        if (!loco) {
          const paneBorder = (mat: THREE.Material, d: number, inset: number) =>
            panel(mat, d, [[side*(.055+inset),2.48+inset],[side*(.89-inset),2.48+inset],
              [side*(.89-inset),3.69-inset],[side*.31,3.87-inset],[side*(.055+inset),3.58-inset]]);
          paneBorder(metal, .046, 0);
          paneBorder(black, .053, .026);
          paneBorder(tint, .061, .058);
          body.box(black, side * .47 * half, 3.47, z + .077, .78 * half, .095, .024);
          body.box(metal, side * .47 * half, 3.41, z + .078, .78 * half, .032, .023);
        }
        const x = side * half * (loco ? .53 : .71);
        const lampZ = z + .096 * sign;
        const radius = loco ? .205 : .149;
        body.box(black, x, lampY, lampZ, .34, radius * 2, .085);
        for (const offset of [-1,1]) {
          const lampX = x + side * offset * .17;
          lens(body, black, lampX, lampY, .139, radius);
          const white = loco ? offset < 0 : offset > 0;
          lens(fittings, white ? whiteLamp : marker, lampX, lampY, .144, white ? .103 : .081);
        }
        const wiperY = loco ? 2.72 : 2.39;
        bar(fittings, black, new THREE.Vector3(side*.51,wiperY,z+.107*sign),
          new THREE.Vector3(side*1.13,wiperY+.44,z+.107*sign), .028);
        body.box(dark, side * .83, .87, z + sign * .081, .17, .59, .26);
        if (!loco) body.box(orange, side * half * .61, .925, z + .044, half * .62, .37, .12);
      }
      const plough = new THREE.Shape();
      plough.moveTo(-half*.90,.61); plough.lineTo(-half*.76,.86); plough.lineTo(-.56,.83);
      plough.lineTo(-.46,.71); plough.lineTo(.46,.71); plough.lineTo(.56,.83);
      plough.lineTo(half*.76,.86); plough.lineTo(half*.90,.61); plough.lineTo(half*.76,.30);
      plough.lineTo(-half*.76,.30); plough.closePath();
      const guard = new THREE.ExtrudeGeometry(plough, { depth: .16, bevelEnabled: false });
      guard.rotateY(sign < 0 ? Math.PI : 0);
      guard.translate(0,0,z+.04*sign);
      body.addGeometry(loco ? dark : orange, guard);
      body.box(dark, 0, .98, z + .13 * sign, .87, .38, .25);
      round(fittings, black, 0,highLamp,z+.093*sign,loco ? .211 : .135,.10,'z',16);
      lens(fittings, whiteLamp, 0, highLamp, .146, loco ? .158 : .083);
    } else {
      const opening = ed4mGangway.width, height = ed4mGangway.height;
      for (const side of [-1,1]) {
        body.box(roof,side*(width+opening)/4,(top+floor)/2,z,(width-opening)/2,top-floor,.11);
        body.box(black,side*(opening+.11)/2,floor+height/2,z+sign*.035,.11,height,.10);
      }
      body.box(roof,0,(top+floor+height)/2,z,opening,top-floor-height,.11);
      body.box(black,0,floor+height+.04,z+sign*.035,opening+.22,.08,.10);
      body.box(metal,0,floor-.028,z,opening,.055,.23);
    }
  }
  for (const z of [-5.4,-2.3,2.3,5.4]) {
    fittings.box(dark,0,.87,z,2.43,.49,1.28);
    round(fittings,roof,.95,.59,z,.13,1.11,'z');
  }
  for (const z of (loco ? [-5.6, 5.6] : m ? [4.2] : [])) {
    fittings.box(roof,0,crown+.09,z,1.63,.17,2.22);
    for (const x of [-.54,.54]) {
      for (const dz of [-.89,.89]) for (const dy of [.17,.25,.33])
        round(fittings,paintInsulator,x,crown+dy,z+dz,.145,.038,'y');
      const points = [[z-.89,crown+.33],[z,crown+1.27],[z+.89,crown+.33],[z,crown+.19]];
      for(let i=0;i<4;i++) {
        const [za,ya]=points[i]!, [zb,yb]=points[(i+1)%4]!;
        bar(fittings,red,new THREE.Vector3(x,ya,za),new THREE.Vector3(x,yb,zb),.068);
      }
    }
    fittings.box(dark,0,crown+1.27,z,1.80,.046,.235);
  }
  for (const side of [-1,1]) {
    const r = spec.wheelRadiusM;
    for (const z of spec.axlesZ) {
      bogie.box(dark,side*.94,r+.02,z,.21,.26,.36);
      round(bogie,metal,side*1.02,r+.02,z,.112,.096,'x');
      round(bogie,roof,side*.90,r+.22,z+.24,.092,.23,'y');
    }
    bogie.box(dark,side*.90,r+.235,0,.19,.25,spec.axlesZ.at(-1)!-spec.axlesZ[0]!+.76);
    round(axle,metal,side*.78,0,0,r,.106,'x',24);
    round(axle,dark,side*.842,0,0,r*.79,.042,'x',20,side);
    round(axle,roof,side*.877,0,0,r*.23,.042,'x');
  }
  bogie.box(dark,0,spec.wheelRadiusM+.21,0,1.7,.24,2.15);
  round(axle,dark,0,0,0,.108,1.64,'x',12,0);
  coupling.box(dark,0,0,-.24,.28,.21,.56);
  coupling.box(dark,-.11,.052,-.06,.28,.29,.26);
  coupling.box(dark,.13,-.045,-.026,.19,.19,.19);
  if (spec.interior) {
    const c=spec.interior;
    const deckEnd = end - .09;
    const deckHalfAtDoors = Math.abs(entries[0]!.steps.at(-1)!.x) + .012;
    cabin.box(roof,0,floor-.025,0,deckHalfAtDoors*2,.05,deckEnd*2);
    let last = -deckEnd;
    for (const { z, width: aperture } of [...entries, { z: deckEnd, width: 0 }]) {
      const stop = z - aperture / 2;
      if (stop > last) {
        const edge = half - .12;
        for (const side of [-1,1])
          cabin.box(roof,side*(edge+deckHalfAtDoors)/2,floor-.025,(last+stop)/2,edge-deckHalfAtDoors,.05,stop-last);
      }
      last = z + aperture / 2;
    }
    cabin.box(cream,0,c.ceilingY+.031,0,width-.22,.062,2*end-.18);
    for (const side of [-1,1]) {
      for (let i=-6;i<=6;i++) cabin.box(cabinLight,side*.55,c.ceilingY-.016,i*1.48,.14,.031,1.16);
      for (const slot of slots.filter(s=>!s.entry && Math.abs(s.z)<8.5))
        cabin.box(cream,side*(half-.27),c.ceilingY-.42,slot.z,.37,.047,slot.w);
    }
    for (const seat of c.seats) {
      cabin.box(cloth,seat.x,seat.y-.055,seat.z,.401,.11,.42);
      cabin.box(cloth,seat.x,seat.y+.225,seat.z-Math.cos(seat.yaw)*.186,.401,.51,.084);
      cabin.box(metal,seat.x,seat.y-.22,seat.z,.029,.37,.033);
    }
    const d=c.doors[0]!, h=d.headY-d.y, w=d.width/2+.015;
    doors.box(red,0,.57,0,.073,1.14,w);
    doors.box(red,0,h-.072,0,.073,.144,w);
    for(const z of [-w/2+.071,w/2-.071]) doors.box(red,0,(1.14+h-.144)/2,z,.073,h-1.284,.142);
    doors.box(pane,.012,(1.14+h-.144)/2,0,.028,h-1.284,w-.284);
    for(const s of d.steps) if(s.y<floor) steps.box(metal,Math.abs(s.x)-half,s.y-.036,0,.25,.072,d.width);
  }
  const endCoupler = coupling.finish();
  const tailCoupler = endCoupler.clone();
  tailCoupler.rotation.y = Math.PI;
  return {
    body: body.finish(), fittings: fittings.finish(), glazing: glazing.finish(), distantGlazing: distant.finish(),
    axle: axle.finish(), bogie: bogie.finish(), frontCoupler: endCoupler, rearCoupler: tailCoupler,
    interior: cabin.finish(), door: doors.finish(), step: steps.finish(), cabinLight, splitDoors: true,
  };
}

const paintInsulator = new THREE.MeshStandardMaterial({ color: 0x426a4d, roughness: .39 });
