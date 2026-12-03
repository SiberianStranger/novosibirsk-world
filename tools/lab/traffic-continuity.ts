import type { DrivePoint, TrafficPath } from '../../packages/simulation/driving';

interface Observation {
  active: boolean;
  pose: DrivePoint;
  routeDistance: number;
}

interface Coverage {
  covered(x: number, z: number): boolean;
  legacyCovered(x: number, z: number): boolean;
}

const frameTravelLimit = 17;
const initialTravelLimit = 1.25;
const poseTolerance = 1;
const distance = (a: DrivePoint, b: DrivePoint) => Math.hypot(a.x - b.x, a.z - b.z);

export function auditCirculation(previous: Observation, current: Observation, path: TrafficPath | undefined,
  coverage: Coverage, focus: DrivePoint, focusRadius: number) {
  const entering = current.active;
  const station = current.routeDistance;
  const regionalCovered = coverage.covered(current.pose.x, current.pose.z);
  const legacyCovered = coverage.legacyCovered(current.pose.x, current.pose.z);
  const focusDistance = distance(current.pose, focus);
  const local = focusDistance <= focusRadius;
  const portal = path?.endsAtBoundary ? path.at(entering ? 0 : path.length) : undefined;
  const portalDistance = portal ? distance(current.pose, portal) : undefined;
  const outsideAuthoredMap = portal && !coverage.legacyCovered(portal.x, portal.z);
  // The one-second sample may capture the entry just after acceleration
  // from rest. The exit retains the exact portal pose while inactive.
  const validProgress = !!path && (entering
    ? station >= 0 && station <= initialTravelLimit && Math.abs(previous.routeDistance - path.length) <= .05
    : Math.abs(station - path.length) <= .05 && path.length - previous.routeDistance <= frameTravelLimit &&
      distance(previous.pose, current.pose) <= frameTravelLimit);
  const authoredPortal = Boolean(outsideAuthoredMap && !legacyCovered && validProgress && portalDistance !== undefined &&
    portalDistance <= (entering ? initialTravelLimit + poseTolerance : poseTolerance));
  const violation = path?.endsAtBoundary
    ? !authoredPortal ? 'unverified route circulation change' :
      local && regionalCovered ? 'local covered portal transition' : undefined
    : regionalCovered ? 'in-map circulation change' : undefined;
  return { entering, station, x: current.pose.x, z: current.pose.z, legacyCovered, regionalCovered,
    focusDistance, authoredPortal, ...(portal ? { portal, portalDistance } : {}), violation };
}
