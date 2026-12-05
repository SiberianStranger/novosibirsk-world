import { obBridgeLength, obBridgeProbe, obBridgeSection, obBridges } from './ob-bridges';
import { loadRailInfrastructure, type RailGround, type RailInfrastructure, type RailXZ } from './rail-infrastructure';

const coreWays = new Set([25770563, 25770565, 26026821]);
const westWays = new Set([100704944, 313826824, 323672127]);
const bridgeApproachWays = new Set([...coreWays, ...westWays]);
const bridge = obBridges.find(span => String(span.id) === 'transsib');
const railAboveDeck = .2225;

function modeledDeck(wayId: number, x: number, z: number) {
  if (!bridge || !bridgeApproachWays.has(wayId)) return;
  const hit = obBridgeProbe(bridge, x, z);
  if (!hit || hit.distance > (coreWays.has(wayId) ? 3 : 11)) return;
  return obBridgeSection(bridge, hit.s);
}

/** The truss scene already owns rail meshes over this aligned part of the deck. */
export const ownsCityRailTrack = (wayId: number, x: number, z: number) => {
  const p = modeledDeck(wayId, x, z);
  return !p || Math.hypot(p.x - x, p.z - z) > 1.65;
};

function connectedWays(infra: RailInfrastructure, anchor: RailXZ, node: number, radius: number) {
  const neighbors = new Map<number, { node: number; id: number }[]>();
  for (const way of infra.ways.values()) for (let i = 1; i < way.points.length; i++) {
    const a = way.points[i - 1], b = way.points[i];
    const dx = b.x - a.x, dz = b.z - a.z, length2 = dx * dx + dz * dz;
    const t = length2 ? Math.max(0, Math.min(1, ((anchor.x - a.x) * dx + (anchor.z - a.z) * dz) / length2)) : 0;
    if (Math.hypot(a.x + dx * t - anchor.x, a.z + dz * t - anchor.z) > radius) continue;
    const na = way.nodes[i - 1], nb = way.nodes[i];
    const left = neighbors.get(na) ?? [], right = neighbors.get(nb) ?? [];
    left.push({ node: nb, id: way.id });
    right.push({ node: na, id: way.id });
    neighbors.set(na, left);
    neighbors.set(nb, right);
  }
  const visited = new Set([node]), ways = new Set<number>();
  for (const current of visited) for (const next of neighbors.get(current) ?? []) {
    ways.add(next.id);
    visited.add(next.node);
  }
  return ways;
}

export function attachCityRailBridge(infra: RailInfrastructure) {
  if (!bridge) return infra;
  const start = obBridgeSection(bridge, 0), end = obBridgeSection(bridge, obBridgeLength(bridge));
  const west = infra.ways.get(100704944), east = infra.ways.get(26026821);
  const westAt = west && infra.project(west, start.x, start.z)?.s;
  const westBase = westAt === undefined ? undefined : infra.fittedHeadAt(100704944, westAt);
  const eastBase = east && infra.fittedHeadAt(26026821, east.length);
  const approaches = [
    { point: start, correction: start.y + railAboveDeck - (westBase ?? start.y), node: 3471802058, radius: 440 },
    { point: end, correction: end.y + railAboveDeck - (eastBase ?? end.y), node: 278013977, radius: 290 },
  ].map(a => ({ ...a, ways: connectedWays(infra, a.point, a.node, a.radius) }));
  // The legacy right-bank bench is higher than the regional DEM along this
  // short approach. Lift the connected formation while retaining the deck and
  // road ownership. Both the wheels and rail renderer use this correction.
  const rebuiltBeds = [
    { wayId: 313826823, x: 244, z: 1402, radius: 186, rise: 1.38 },
    // This protected level crossing retains its existing road surface.
    { wayId: 93132155, x: 4481.19, z: 4035.78, radius: 116, rise: .36 },
  ].map(bed => {
    const way = infra.ways.get(bed.wayId);
    let nearest = Infinity, node: number | undefined;
    if (way) for (const [i, p] of way.points.entries()) {
      const distance = Math.hypot(p.x - bed.x, p.z - bed.z);
      if (distance < nearest) { nearest = distance; node = way.nodes[i]; }
    }
    return { ...bed, ways: node === undefined ? new Set<number>() : connectedWays(infra, bed, node, bed.radius) };
  });
  const westApproach = approaches[0];
  const westStation = (x: number, z: number) => (x - start.x) * start.nz - (z - start.z) * start.nx;
  const westCorrections = new Map<number, number>();
  for (const id of westWays) {
    const way = infra.ways.get(id);
    if (!way) continue;
    for (let i = 1; i < way.points.length; i++) {
      const a = way.points[i - 1], b = way.points[i];
      const p = westStation(a.x, a.z), q = westStation(b.x, b.z);
      if (p * q >= 0) continue;
      const base = infra.fittedHeadAt(id, a.s + (b.s - a.s) * -p / (q - p));
      if (base !== undefined) westCorrections.set(id, start.y + railAboveDeck - base);
      break;
    }
  }
  infra.setBridgeProfile((id, x, z, fitted) => {
    const deck = modeledDeck(id, x, z);
    if (coreWays.has(id) && deck) return deck.y + railAboveDeck;
    const applyApproach = (a: typeof westApproach) => {
      const t = Math.max(0, 1 - Math.hypot(x - a.point.x, z - a.point.z) / a.radius);
      return a.correction * t * t * (3 - 2 * t);
    };
    if (westWays.has(id)) {
      const station = westStation(x, z);
      if (station >= 0) {
        const probe = obBridgeProbe(bridge, x, z, 38);
        if (probe && probe.distance < 38) return obBridgeSection(bridge, probe.s).y + railAboveDeck;
      } else if (fitted !== undefined) {
        const t = Math.max(0, 1 + station / westApproach.radius);
        return fitted + (westCorrections.get(id) ?? westApproach.correction) * t * t * (3 - 2 * t);
      }
    }
    if (fitted === undefined) return;
    let level = fitted;
    for (const bed of rebuiltBeds) {
      if (!bed.ways.has(id)) continue;
      const t = Math.max(0, 1 - Math.hypot(x - bed.x, z - bed.z) / bed.radius);
      level += bed.rise * t * t * (3 - 2 * t);
    }
    for (const a of approaches) {
      if (!a.ways.has(id)) continue;
      level += applyApproach(a);
    }
    return level === fitted ? undefined : level;
  });
  return infra;
}

export async function loadCityRailInfrastructure(baseUrl: string, groundAt: RailGround) {
  return attachCityRailBridge(await loadRailInfrastructure(baseUrl, groundAt));
}
