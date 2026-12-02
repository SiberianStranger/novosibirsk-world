import { crossingJunctions, trafficStopLine, type DrivePose, type TrafficPath } from './driving';

interface Approach extends DrivePose {
  phase: 0 | 1;
  walkLinks: readonly string[];
}

export type MappedSignalSites = ReadonlyMap<number, readonly Approach[]>;

export function mappedSignalSites(paths: Iterable<TrafficPath>): MappedSignalSites {
  const sites = new Map<number, Approach[]>();
  for (const path of new Set(paths)) for (const crossing of path.crossings) {
    for (const junction of crossingJunctions(crossing)) {
      const approach = { ...path.at(crossing.distance), phase: crossing.phase, walkLinks: crossing.walkLinks ?? [] };
      const previous = sites.get(junction);
      if (previous) previous.push(approach);
      else sites.set(junction, [approach]);
    }
  }
  return sites;
}

/** Place bus stop lines and clearance spans around known surface signals. */
export function mapBusCrossings(path: TrafficPath, sites: MappedSignalSites) {
  const spans: { first: number; last: number; junction: number; approaches: readonly Approach[] }[] = [];
  if (!sites.size) return;
  const step = 2;
  const visits = [...sites].map(([junction, approaches]) =>
    ({ junction, approaches, first: undefined as number | undefined, last: 0 }));
  for (let distance = 0; distance <= path.length + step; distance += step) {
    const pose = path.at(Math.min(distance, path.length));
    for (const site of visits) {
      const intersects = distance <= path.length && site.approaches.some(point =>
        (point.x - pose.x) ** 2 + (point.z - pose.z) ** 2 <= 10 ** 2);
      if (intersects) {
        site.first ??= distance;
        site.last = distance;
      } else if (site.first !== undefined) {
        spans.push({ first: site.first, last: site.last, junction: site.junction, approaches: site.approaches });
        site.first = undefined;
      }
    }
  }

  const joined: { first: number; last: number; junctions: number[]; approaches: Approach[] }[] = [];
  for (const span of spans.sort((a, b) => a.first - b.first)) {
    const previous = joined.at(-1);
    if (previous && span.first - previous.last < 26) {
      previous.last = Math.max(previous.last, span.last);
      previous.junctions.push(span.junction);
      previous.approaches.push(...span.approaches);
    } else {
      joined.push({ first: span.first, last: span.last, junctions: [span.junction], approaches: [...span.approaches] });
    }
  }
  for (const { first, last, junctions, approaches } of joined) {
    const stop = Math.max(0, first - 11);
    const clear = Math.min(path.length, last + 14);
    const before = path.at(stop), after = path.at(clear);
    const turn = Math.abs(Math.atan2(Math.sin(after.yaw - before.yaw), Math.cos(after.yaw - before.yaw)));
    const aligned = approaches.reduce((nearest, approach) =>
      Math.abs(Math.cos(after.yaw - approach.yaw)) > Math.abs(Math.cos(after.yaw - nearest.yaw)) ? approach : nearest);
    const walkLinks = [...new Set(approaches.flatMap(approach => approach.walkLinks))];
    path.crossings.push({
      distance: (first + last) / 2, stop, clear, phase: aligned.phase,
      junctions: [...new Set(junctions)], exclusive: turn > .48, walkLinks,
    });
  }
  path.crossings.sort((a, b) => trafficStopLine(a) - trafficStopLine(b));
}
