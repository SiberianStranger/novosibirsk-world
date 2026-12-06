import { segmentDistance, type Way } from '../world/area';
import { confirmedCrossings } from '../world/pedestrian-crossings';
import { urbanBus } from './bus-driving';
import { isChapelTrafficJunction, kalininaWestMerge, kalininaSouthFork } from './city-traffic';
import { crossingJunctions, trafficGates, trafficStopLine, type DrivePose, type TrafficPath } from './driving';

interface Approach extends DrivePose {
  phase: 0 | 1;
  unsignalized?: boolean;
}

export interface MappedSignalSites {
  junctions: ReadonlyMap<number, readonly Approach[]>;
  walkways: readonly Way[];
}

export function mappedSignalSites(paths: Iterable<TrafficPath>, walks: readonly Way[] = []): MappedSignalSites {
  const sites = new Map<number, Approach[]>();
  for (const path of new Set(paths)) for (const crossing of trafficGates(path)) {
    for (const junction of crossingJunctions(crossing)) {
      const approach = { ...path.at(crossing.distance), phase: crossing.phase, unsignalized: crossing.unsignalized };
      const previous = sites.get(junction);
      if (previous) previous.push(approach);
      else sites.set(junction, [approach]);
    }
  }
  return { junctions: sites, walkways: confirmedCrossings({ paths: walks }).map(({ path }) => path) };
}

/** Place bus stop lines and clearance spans around known surface signals. */
export function mapBusCrossings(path: TrafficPath, sites: MappedSignalSites) {
  const spans: { first: number; last: number; junction: number; approaches: readonly Approach[] }[] = [];
  if (!sites.junctions.size) return;
  const step = 2;
  const visits = [...sites.junctions].map(([junction, approaches]) =>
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
    const separateRingEntrances = span.junction === kalininaWestMerge && previous?.junctions.includes(kalininaSouthFork) ||
      span.junction === kalininaSouthFork && previous?.junctions.includes(kalininaWestMerge);
    if (previous && !separateRingEntrances && span.first - previous.last < 26) {
      previous.last = Math.max(previous.last, span.last);
      previous.junctions.push(span.junction);
      previous.approaches.push(...span.approaches);
    } else {
      joined.push({ first: span.first, last: span.last, junctions: [span.junction], approaches: [...span.approaches] });
    }
  }
  for (const { first, last, junctions, approaches } of joined) {
    let stop = Math.max(0, first - 11);
    const chapel = approaches.some(isChapelTrafficJunction);
    // An approaching bus from the south must leave its front clear of the
    // diagonal exit from the combined chapel movement.
    const entrance = path.at(first);
    if (chapel && junctions.includes(0) && entrance.z > 215 && Math.cos(entrance.yaw) < -.75)
      stop = Math.max(0, first - 18);
    let clear = Math.min(path.length, last + 14);
    const walkLinks: string[] = [];
    const overhang = urbanBus.length / 2 + .8;
    for (const walk of sites.walkways) {
      const segments = walk.points.slice(1);
      let entry = Infinity, exit = -Infinity;
      for (let station = Math.max(0, first - 29); station <= Math.min(path.length, last + 31); station += 1) {
        const { x, z } = path.at(station);
        if (!segments.some((point, index) => segmentDistance(x, z, walk.points[index], point) <= 1.8)) continue;
        entry = Math.min(entry, station);
        exit = station;
      }
      if (entry === Infinity) continue;
      // A stopped vehicle's front and its clearing rear both have to fit
      // outside the pedestrian corridor, even before native braking settles.
      stop = Math.max(0, Math.min(stop, entry - overhang));
      clear = Math.min(path.length, Math.max(clear, exit + overhang));
      walkLinks.push(walk.id);
    }
    const before = path.at(stop), after = path.at(clear);
    const turn = Math.abs(Math.atan2(Math.sin(after.yaw - before.yaw), Math.cos(after.yaw - before.yaw)));
    const fromKrasny = turn > .65 && Math.abs(Math.cos(before.yaw)) > .82 &&
      approaches.some(({ x, z }) => Math.hypot(x - 12, z + 212) < 24);
    // The long westbound turn starts on Krasny Prospekt. The signal for
    // Ordzhonikidze allows through traffic, which shares the receiving lane.
    const signalHeading = fromKrasny ? before.yaw : after.yaw;
    const aligned = approaches.reduce((nearest, approach) =>
      Math.abs(Math.cos(signalHeading - approach.yaw)) > Math.abs(Math.cos(signalHeading - nearest.yaw)) ? approach : nearest);
    // The chapel carriageway bends bring neighboring vehicle footprints together
    // even on through movements. Keep one bus or conflicting movement in its box.
    const exclusive = aligned.unsignalized || turn > .48 || chapel;
    const movement = { distance: (first + last) / 2, stop, clear, phase: aligned.phase,
      junctions: [...new Set(junctions)], exclusive, walkLinks,
      ...(turn > .65 && aligned.phase === 0 ? { turnPriorityAfter: 14 } : {}),
      ...(junctions.some(id => id === kalininaWestMerge || id === kalininaSouthFork) ? { entryReach: 14 } : {}) };
    if (aligned.unsignalized) (path.yields ??= []).push({ ...movement, unsignalized: true });
    else path.crossings.push(movement);
  }
  path.crossings.sort((a, b) => trafficStopLine(a) - trafficStopLine(b));
}
