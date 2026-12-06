import catalog from '../../data/catalogs/rail-services-2022-01-31.json';
import { createRailRoadCrossings, type RailRoadPoint, type RailRoadBody } from './rail-road-crossings';
import type { RailInfrastructure, RailWay } from '../world/rail-infrastructure';
import { createRailService, type RailBlock, type RailCrossing, type RailDirection, type RailRoute,
  type RailRun, type RailServiceHooks, type RailStop, type RailSwitch, type RailTrackSample } from './rail-service';

interface RouteRecord {
  id: string;
  edges: readonly (readonly [number, number, RailDirection, number?])[];
  stops: readonly (readonly [string, string | null, number, number, number, RailDirection])[];
  evidence: readonly string[];
}
interface Edge {
  way: RailWay;
  start: number;
  end: number;
  direction: RailDirection;
  wayStart: number;
  speedLimit?: number;
}

const blockLength = 220;

function routeFromRecord(infra: RailInfrastructure, record: RouteRecord): RailRoute {
  const edges: Edge[] = [], blocks: RailBlock[] = [], switches: RailSwitch[] = [], crossings: RailCrossing[] = [];
  let length = 0, lastNode = 0, previousWayId: number | undefined;
  for (const [wayId, segment, direction, kmh] of record.edges) {
    const way = infra.ways.get(wayId);
    if (!way || !way.points[segment + 1] || way.electric === 'none' || way.electric === 'third-rail' ||
      way.gauge < 1.5 || (way.voltage !== 3000 && way.voltage !== null))
      throw new Error('Incompatible historic railway segment ' + wayId + '/' + segment);
    const lower = way.points[segment].s, upper = way.points[segment + 1].s;
    const distance = upper - lower;
    if (distance <= 0) continue;
    const wayStart = direction === 1 ? lower : upper;
    const firstNode = way.nodes[segment + (direction === 1 ? 0 : 1)];
    const nextNode = way.nodes[segment + (direction === 1 ? 1 : 0)];
    if (lastNode && lastNode !== firstNode) throw new Error('Disconnected railway route ' + record.id);
    if (infra.junctions.has(firstNode)) switches.push({ nodeId: firstNode, s: length, viaWayId: wayId,
      reverseWayId: previousWayId });
    if (infra.crossings.has(firstNode)) crossings.push({ nodeId: firstNode, s: length });
    edges.push({ way, start: length, end: length + distance, direction, wayStart,
      speedLimit: kmh ? kmh / 3.6 : undefined });
    const count = Math.ceil(distance / blockLength);
    for (let block = 0; block < count; block++) {
      const canonical = direction === 1 ? block : count - 1 - block;
      blocks.push({ id: wayId + '/' + segment + '/' + canonical, from: length + block * distance / count,
        to: length + (block + 1) * distance / count, direction });
    }
    length += distance;
    lastNode = nextNode;
    previousWayId = wayId;
  }
  if (!edges.length) throw new Error('Empty railway route ' + record.id);

  function at(s: number) {
    const value = Math.max(0,Math.min(length,s));
    let lo = 0, hi = edges.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (edges[mid].end <= value) lo = mid + 1;
      else hi = mid;
    }
    const edge = edges[lo];
    return { edge, wayS: edge.wayStart + (value - edge.start) * edge.direction };
  }
  function sample(s: number): RailTrackSample {
    const { edge, wayS } = at(s);
    return { ...infra.sample(edge.way.id,wayS)!, wayId: edge.way.id, speedLimit: edge.speedLimit };
  }
  function boardingPlatform(s: number, side: RailDirection) {
    const { edge, wayS } = at(s);
    const berthSide = (side * edge.direction * -1) as RailDirection;
    return infra.boardingPlatform(edge.way.id,wayS,berthSide)?.platform.id;
  }

  const supplementalPlatform = new Map([
    ['Пригородный Простор','way/1068704339'],
    ['Лебедёвка','way/279402024'],
    ['Черепаново','relation/3017765'],
  ]);
  const periodNames = new Map([
    ['Лебедёвка','52 км'], ['Святой источник','65 км'], ['Мичуринец','67 км'],
  ]);

  const stops: RailStop[] = record.stops.map(([name, platformId, s, from, to, side], index) => {
    const id = record.id + '/' + index;
    const periodName = periodNames.get(name) ?? name;
    const supplement = supplementalPlatform.get(name);
    if (!platformId && supplement && infra.platforms.has(supplement)) {
      // The dated station anchor and its platform outline are separate sources.
      // Walk the actual train path and admit only canonical platform hits.
      for (const targetSide of [-1,1] as const) {
        const positions: number[] = [];
        for (let at = Math.max(0,s - 140); at <= Math.min(length,s + 140); at += .75) {
          if (boardingPlatform(at,targetSide) === supplement) positions.push(at);
        }
        if (positions.length < 12) continue;
        const lo = positions[0], hi = positions.at(-1)!;
        return { id, name:periodName, s: Math.min(length - 165,Math.max(165,(lo + hi) / 2)),
          from: lo, to: hi, side: targetSide, platformId: supplement };
      }
    }
    return { id, name:periodName, s, from, to, side, ...(platformId ? { platformId } : {}) };
  });
  return { id: record.id, length, stops, blocks, switches, crossings, sample, boardingPlatform, platformSupport: infra };
}

const ed4m = [
  { model: 'ed4m-head', facing: -1 }, { model: 'ed4m-motor', facing: 1 },
  { model: 'ed4m-trailer', facing: 1 }, { model: 'ed4m-motor', facing: 1 },
  { model: 'ed4m-motor', facing: 1 }, { model: 'ed4m-trailer', facing: 1 },
  { model: 'ed4m-motor', facing: 1 }, { model: 'ed4m-head', facing: 1 },
] as const satisfies RailRun['fleet'];

const longDistance = (direction: RailDirection): RailRun['fleet'] => {
  const cars = [
    ...Array.from({ length: 8 }, () => ({ model: 'tvz-61-4447', facing: direction } as const)),
    { model: 'ep2k', facing: direction } as const,
  ];
  return direction === 1 ? cars : cars.reverse();
};

export const railServiceEvidence = {
  epoch: catalog.epoch, attribution: catalog.attribution, license: catalog.license, copyright: catalog.copyright,
  geometry: 'dated OSM alignment',
  timetable: 'modelled simulation interval and stopping pattern',
  city: '2021-12-03 operator bulletin: 7309, 7310 and 7311',
  south: '2021-12-03 operator bulletin: 7103 to Cherepanovo',
  transsib: 'dated OSM relations 8382151 and 8382148, local portion of the Russia service',
} as const;

export function historicalRailRoutes(infra: RailInfrastructure) {
  return (catalog.routes as unknown as readonly RouteRecord[]).map(record => routeFromRecord(infra,record));
}

export interface RegionalRailServiceOptions {
  south?: 'iskitim' | 'cherepanovo';
  hooks?: RailServiceHooks;
}

export function createRegionalRailService(infra: RailInfrastructure, options: RegionalRailServiceOptions = {}) {
  const south = 'south-' + (options.south ?? 'cherepanovo');
  const runs: RailRun[] = [
    { id: 'city-emu', routeId: 'city-ob', direction: -1, fleet: ed4m, category: 'commuter',
      dispatch: 0, initialStop: 'Новосибирск-Главный', interval: 1_300, turnaround: true, evidence: railServiceEvidence.city },
    { id: 'south-emu', routeId: south, direction: 1, fleet: ed4m, category: 'commuter',
      dispatch: 180, interval: 1_800, turnaround: true, evidence: railServiceEvidence.south },
    { id: 'transsib-east', routeId: 'transsib-ob-east', direction: 1, fleet: longDistance(1),
      category: 'long-distance', dispatch: 270, interval: 3_200, turnaround: false, evidence: railServiceEvidence.transsib },
    { id: 'transsib-west', routeId: 'transsib-ob-west', direction: -1, fleet: longDistance(-1),
      category: 'long-distance', dispatch: 820, interval: 3_200, turnaround: false, evidence: railServiceEvidence.transsib },
  ];
  const hooks = options.hooks;
  const crossings = createRailRoadCrossings(infra);
  let roadUsers: readonly RailRoadBody[] = [];
  const service = createRailService(historicalRailRoutes(infra), runs, {
    ...hooks,
    crossingClear(nodeId) { return crossings.clear(nodeId,roadUsers) && hooks?.crossingClear?.(nodeId) !== false; },
    setCrossingClosed(nodeId,closed) { infra.setCrossingClosed(nodeId,closed); hooks?.setCrossingClosed?.(nodeId,closed); },
    setSwitchRoute(nodeId,viaWayId) { infra.setSwitchRoute(nodeId,viaWayId); hooks?.setSwitchRoute?.(nodeId,viaWayId); },
  });
  return {
    ...service,
    tick(dt: number, focus?: RailRoadPoint, obstacles: readonly RailRoadBody[] = []) {
      roadUsers = obstacles;
      service.tick(dt,focus);
    },
    roadObstacles(focus: RailRoadPoint) { return crossings.obstacles(focus); },
    crossingBoxes(focus: RailRoadPoint) { return crossings.boxes(focus); },
  };
}
