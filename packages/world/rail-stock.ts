/** Railway vehicle-local metres: +x right, +y above railhead, +z forward. */
export interface RailDoorStep {
  readonly x: number;
  readonly y: number;
}

export interface RailStockDoor {
  readonly id: 'front-left' | 'front-right' | 'rear-left' | 'rear-right';
  readonly side: -1 | 1;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly width: number;
  readonly headY: number;
  readonly steps: readonly RailDoorStep[];
}

export interface RailStockSeat {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly standX: number;
  readonly standZ: number;
}

export interface RailWalkArea {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface RailStockInterior {
  readonly floorY: number;
  readonly ceilingY: number;
  readonly areas: readonly RailWalkArea[];
  readonly doors: readonly RailStockDoor[];
  readonly seats: readonly RailStockSeat[];
}

export type RailStockId = 'ed4m-head' | 'ed4m-motor' | 'ed4m-trailer' | 'tvz-61-4447' | 'ep2k';

export interface RailStockSpec {
  readonly id: RailStockId;
  readonly bodyLengthM: number;
  readonly bodyWidthM: number;
  readonly couplerLengthM: number;
  readonly frontCouplerY: number;
  readonly rearCouplerY: number;
  readonly bogieCenterZ: readonly [number, number];
  readonly axlesZ: readonly number[];
  readonly wheelRadiusM: number;
  readonly emptyMassKg: number;
  readonly motorPowerW: number;
  readonly interior: RailStockInterior | null;
}

export const standardRailGaugeM = 1.52;
export const ed4mGangway = { width:.90, height:2.02, setback:.28 } as const;

export function railGangwayEnd(model: RailStockId, end: -1 | 1) {
  return model === 'ed4m-head' ? end === -1 : model === 'ed4m-motor' || model === 'ed4m-trailer';
}

function doors(front: number, rear: number, x: number, y: number, headY: number, width: number, steps: readonly RailDoorStep[]): RailStockDoor[] {
  return ([-1, 1] as const).flatMap((side) => {
    const sideName = side === -1 ? 'left' : 'right';
    return (['front', 'rear'] as const).map((end) => ({
      id: `${end}-${sideName}` as const,
      side, x: side * x, y, z: end === 'front' ? front : rear, width, headY,
      steps: steps.map(({ x: stepX, y: stepY }) => ({ x: side * stepX, y: stepY })),
    }));
  });
}

function ed4mInterior(head: boolean): RailStockInterior {
  const floorY = 1.398;
  const front = head ? 6.86 : 9.05;
  const rear = -9.05;
  const frontSeat = head ? 5.24 : 7.12;
  const end = (head ? 21.55 : 21.5) / 2, gangway = ed4mGangway.width / 2;
  const rows = head ? 14 : 20;
  const seats: RailStockSeat[] = [];
  for (let row = 0; row < rows; row++) {
    const z = frontSeat - row * (frontSeat + 7.12) / (rows - 1);
    const yaw = row % 2 === 0 ? Math.PI : 0;
    for (const side of [-1, 1]) {
      const count = row === 0 || row === rows - 1 ? 2 : 3;
      for (let index = 0; index < count; index++) {
        seats.push({
          id: `row-${row}-${side}-${index}`,
          x: side * (.55 + index * .42), y: floorY + .45, z, yaw,
          standX: side * .07, standZ: z + Math.cos(yaw) * .36,
        });
      }
    }
  }
  return {
    floorY, ceilingY: 3.74,
    areas: [
      { minX: -.40, maxX: .40, minZ: rear - .35, maxZ: front + .35 },
      { minX: -1.651, maxX: 1.651, minZ: rear - .67, maxZ: rear + .67 },
      { minX: -1.651, maxX: 1.651, minZ: front - .67, maxZ: front + .67 },
      { minX:-gangway,maxX:gangway,minZ:-end,maxZ:rear+.28 },
      ...(!head ? [{ minX:-gangway,maxX:gangway,minZ:front-.28,maxZ:end }] : []),
    ],
    doors: doors(front, rear, 1.761, floorY, 3.41, 1.25, [
      { x: 1.99, y: .47 }, { x: 1.75, y: .76 }, { x: 1.51, y: 1.08 }, { x: 1.26, y: floorY },
    ]),
    seats,
  };
}

function tvzInterior(): RailStockInterior {
  const floorY = 1.32;
  const front = 11.63;
  const rear = -11.77;
  const seats = Array.from({ length: 9 }, (_, bay): RailStockSeat => {
    const z = -8.45 + bay * 1.90;
    return { id: `side-berth-${bay}`, x: 1.15, y: floorY + .45, z, yaw: Math.PI / 2 + Math.PI, standX: .44, standZ: z };
  });
  return {
    floorY, ceilingY: 3.61,
    areas: [
      { minX: .03, maxX: .81, minZ: rear - .19, maxZ: front + .19 },
      { minX: -1.43, maxX: 1.43, minZ: rear - .43, maxZ: rear + .43 },
      { minX: -1.43, maxX: 1.43, minZ: front - .43, maxZ: front + .43 },
    ],
    doors: doors(front, rear, 1.552, floorY, 3.28, .83, [
      { x: 1.78, y: .42 }, { x: 1.58, y: .68 }, { x: 1.37, y: .97 }, { x: 1.16, y: floorY },
    ]),
    seats,
  };
}

function ed4m(role: 'head' | 'motor' | 'trailer', interior: RailStockInterior): RailStockSpec {
  const motor = role === 'motor';
  return {
    id: `ed4m-${role}`, bodyLengthM: role === 'head' ? 21.55 : 21.5, bodyWidthM: 3.522,
    couplerLengthM: 22.067, frontCouplerY: role === 'head' ? 1.060 : 1.132, rearCouplerY: 1.132,
    bogieCenterZ: [-7.5, 7.5], axlesZ: motor ? [-1.3, 1.3] : [-1.2, 1.2],
    wheelRadiusM: motor ? .525 : .4785, emptyMassKg: motor ? 60_500 : role === 'head' ? 45_000 : 41_500,
    motorPowerW: motor ? 940_000 : 0, interior,
  };
}

const ed4mMidInterior = ed4mInterior(false);
export const railStock: Readonly<Record<RailStockId, RailStockSpec>> = {
  'ed4m-head': ed4m('head', ed4mInterior(true)),
  'ed4m-motor': ed4m('motor', ed4mMidInterior),
  'ed4m-trailer': ed4m('trailer', ed4mMidInterior),
  'tvz-61-4447': {
    id: 'tvz-61-4447', bodyLengthM: 24.95, bodyWidthM: 3.104, couplerLengthM: 25.50,
    frontCouplerY: 1.06, rearCouplerY: 1.06, bogieCenterZ: [-8.5, 8.5], axlesZ: [-1.25, 1.25],
    wheelRadiusM: .475, emptyMassKg: 57_600, motorPowerW: 0, interior: tvzInterior(),
  },
  ep2k: {
    id: 'ep2k', bodyLengthM: 21.1, bodyWidthM: 3.4, couplerLengthM: 22,
    frontCouplerY: 1.06, rearCouplerY: 1.06, bogieCenterZ: [-6, 6], axlesZ: [-2.3, 0, 2.3],
    wheelRadiusM: .625, emptyMassKg: 135_000, motorPowerW: 4_800_000, interior: null,
  },
};
