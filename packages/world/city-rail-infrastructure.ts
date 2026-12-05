import { obBridgeLength, obBridgeProbe, obBridgeSection, obBridges } from './ob-bridges';
import { loadRailInfrastructure, type RailGround } from './rail-infrastructure';

const centralObWays = new Set([25770563, 25770565, 26026821]);
const bridge = obBridges.find(span => String(span.id) === 'transsib');

function bridgePoint(wayId: number, x: number, z: number, extension = 0) {
  if (!bridge || !centralObWays.has(wayId)) return;
  const hit = obBridgeProbe(bridge, x, z, extension);
  if (hit && hit.distance <= 1.65) return hit;
}

/** The dedicated truss model already owns the rail meshes on this domain. */
export const ownsCityRailTrack = (wayId: number, x: number, z: number) => !bridgePoint(wayId, x, z);

export function cityRailBridgeHeight(groundAt: RailGround, wayId: number, x: number, z: number) {
  if (!bridge) return;
  const hit = bridgePoint(wayId, x, z, 115);
  if (!hit) return;
  const end = obBridgeLength(bridge);
  const along = Math.min(end, Math.max(0, hit.s));
  const level = obBridgeSection(bridge, along).y + .2225;
  if (hit.s === along) return level;
  const ground = groundAt(x, z);
  if (!Number.isFinite(ground)) return level;
  const t = Math.min(1, Math.abs(hit.s - along) / 115);
  return level + (ground + .32 - level) * t * t * (3 - 2 * t);
}

export function loadCityRailInfrastructure(baseUrl: string, groundAt: RailGround) {
  return loadRailInfrastructure(baseUrl, groundAt, (id, x, z) => cityRailBridgeHeight(groundAt, id, x, z));
}
