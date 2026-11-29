import { busFootprint, busSpaceOpen } from './bus-driving';
import type { ScheduledBusRoute } from './city-traffic';
import type { DrivePoint, DrivePose, DrivingObstacle, DrivingOptions } from './driving';

export interface ScheduledBusFrame {
  pose: DrivePose;
  active: boolean;
  speed: number;
  open: boolean;
  destination: string;
}

export function createScheduledBusTraffic(routes: readonly ScheduledBusRoute[], blocked: DrivingOptions['isBlocked']) {
  const agents = routes.flatMap((route) => route.initial.map((initial) => ({
    route, initial, distance: initial, speed: 0, live: false, cold: true, stop: 0, dwell: 0, returnAt: 0,
  })));
  let clock = 0;
  const frame = (agent: (typeof agents)[number]): ScheduledBusFrame => ({
    pose: agent.route.path.at(agent.distance), active: agent.live, speed: agent.speed, open: agent.dwell > 0,
    destination: agent.route.destination,
  });
  const footprint = (agent: (typeof agents)[number]): DrivingObstacle[] => {
    const { pose, speed } = frame(agent);
    const discs = busFootprint(pose);
    if (speed < 0.15) return discs;
    const body = {
      x: pose.x, z: pose.z, velocityX: Math.sin(pose.yaw) * speed, velocityZ: Math.cos(pose.yaw) * speed,
      yawRate: 0, inverseMass: 0, inverseInertia: 0, restitution: 0.08,
      applyImpulse() {},
    };
    return discs.map((disc) => ({ ...disc, body }));
  };
  const outsideView = (pose: DrivePoint, person?: DrivePoint) =>
    !person || Math.hypot(pose.x - person.x, pose.z - person.z) > 700;
  function reset() {
    clock = 0;
    for (const agent of agents) Object.assign(agent, {
      distance: agent.initial, speed: 0, live: false, cold: true, stop: 0, dwell: 0, returnAt: 0,
    });
  }
  function step(dt: number, external: readonly DrivingObstacle[], observer?: DrivePoint) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    dt = Math.min(dt, 0.125);
    clock += dt;
    for (const agent of agents) {
      const { path, stations } = agent.route;
      const pose = path.at(agent.distance);
      const obstacles = [
        ...external, ...agents.flatMap((other) => other !== agent && other.live ? footprint(other) : []),
      ].filter((body) => Math.hypot(body.x - pose.x, body.z - pose.z) < 46);
      const clearAt = (distance: number) => busSpaceOpen(path.at(distance), blocked, obstacles);
      if (!agent.live) {
        if (clock < agent.returnAt || !agent.cold && !outsideView(pose, observer) ||
            !clearAt(agent.distance) || !clearAt(Math.min(path.length, agent.distance + 5))) continue;
        agent.live = true;
        agent.speed = agent.cold ? 5.3 : 0;
        agent.cold = false;
        agent.stop = stations.findIndex((distance) => distance > agent.distance + 1);
        continue;
      }
      if (agent.dwell > 0) {
        agent.dwell = Math.max(0, agent.dwell - dt);
        continue;
      }
      if (agent.distance >= path.length) {
        if (outsideView(pose, observer)) Object.assign(agent, { live: false, distance: 0, speed: 0, returnAt: clock + 28 });
        continue;
      }
      const station = stations[agent.stop] ?? path.length;
      const pace = Math.min(10.8, path.speedLimitAt?.(agent.distance + 4) ?? Infinity);
      let target = Math.min(pace, Math.sqrt(2 * 2.2 * (station - agent.distance)));
      const horizon = 2.8 + agent.speed ** 2 / (2 * 3.4);
      for (let ahead = 1; obstacles.length && ahead < horizon && agent.distance + ahead < path.length; ahead++) {
        if (clearAt(agent.distance + ahead)) continue;
        target = Math.min(target, Math.sqrt(2 * 3.4 * Math.max(0, ahead - 1.3)));
        break;
      }
      const change = target > agent.speed ? 1.2 : 3.4;
      const speed = agent.speed + Math.sign(target - agent.speed) * Math.min(Math.abs(target - agent.speed), change * dt);
      const next = Math.min(station, agent.distance + speed * dt);
      if (!clearAt(next)) {
        agent.speed = 0;
        continue;
      }
      agent.distance = next;
      agent.speed = speed;
      if (next === station) {
        agent.speed = 0;
        if (station < path.length) {
          agent.dwell = 7;
          agent.stop = agent.stop + 1 === stations.length ? -1 : agent.stop + 1;
        }
      }
    }
  }
  return {
    step, reset,
    frames: () => agents.map(frame),
    obstacles: () => agents.flatMap((agent) => agent.live ? footprint(agent) : []),
  };
}
