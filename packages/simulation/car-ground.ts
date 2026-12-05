import type { DrivePoint, DrivePose } from './driving';
import { vazProfiles, type VazModel } from './vaz-profiles';

export const sedan = {
  wheelbase: 2.424, track: 1.40, wheelRadius: 0.292, tireWidth: 0.165,
  maxCompression: 0.14, maxExtension: 0.24, maxStep: 0.235,
  bodyHalfWidth: 0.81, bodyHalfLength: 2.22, shellBevel: 0.022,
} as const;

const halfTrack = sedan.track / 2, halfBase = sedan.wheelbase / 2;
export const wheelPositions = [[halfTrack, halfBase], [-halfTrack, halfBase], [halfTrack, -halfBase], [-halfTrack, -halfBase]] as const;
const vazWheels = vazProfiles.map(profile => profile.wheels.map(({ x, z }) => [x, z] as const));
export const carWheelPositions = (model?: VazModel) => model === undefined ? wheelPositions : vazWheels[model];
const treadReach = sedan.wheelRadius - 0.012;
const halfTread = sedan.tireWidth / 2;
const treadOffsets = [
  [0, -treadReach], [0, treadReach], [-halfTread, 0], [halfTread, 0],
  [-halfTread, -treadReach], [halfTread, -treadReach], [-halfTread, treadReach], [halfTread, treadReach],
] as const;
const underbodyProbes = [
  [0, -sedan.bodyHalfLength, 0.39], [0, sedan.bodyHalfLength, 0.39],
  [-0.79, -2.06, 0.36], [0.79, -2.06, 0.36], [-0.79, 2.06, 0.36], [0.79, 2.06, 0.36],
  [-sedan.bodyHalfWidth, 0, 0.32], [0, 0, 0.32], [sedan.bodyHalfWidth, 0, 0.32],
] as const;

type Elevation = (x: number, z: number) => number;
type Obstacle = DrivePoint & { intrusion: number };

function wheelContact(elevationAt: Elevation, x: number, z: number, sin: number, cos: number) {
  const centerHeight = elevationAt(x, z);
  let height = centerHeight;
  let obstacle: Obstacle | undefined;
  for (const [across, along] of treadOffsets) {
    const dx = across * cos + along * sin;
    const dz = -across * sin + along * cos;
    const top = elevationAt(x + dx, z + dz);
    if (top <= centerHeight) continue;
    const rise = top - centerHeight;
    let low = 0, high = 1;
    for (let i = 0; i < 5; i++) {
      const mid = (low + high) / 2;
      if (elevationAt(x + dx * mid, z + dz * mid) >= top - 0.0001) high = mid;
      else low = mid;
    }
    // On a riser the wheel climbs around the tread edge. Its radius is measured
    // in the rolling plane, with a shallow bevel at the shoulders of the tire.
    const distance = Math.hypot(high * along, high * across * 0.42);
    const sag = sedan.wheelRadius - Math.sqrt(sedan.wheelRadius ** 2 - distance ** 2);
    if (rise <= sedan.maxStep) height = Math.max(height, top - sag);
    else if (rise - sag > (obstacle?.intrusion ?? 0))
      obstacle = { x: x + dx * high, z: z + dz * high, intrusion: rise - sag };
  }
  return { x, z, height, obstacle };
}

export function sampleCarGround(pose: DrivePose, elevationAt: Elevation, steering: number, model?: VazModel) {
  const profile = model === undefined ? undefined : vazProfiles[model];
  const positions = carWheelPositions(model);
  const sin = Math.sin(pose.yaw), cos = Math.cos(pose.yaw);
  const frontSin = Math.sin(pose.yaw + steering), frontCos = Math.cos(pose.yaw + steering);
  const contactAt = (index: 0 | 1 | 2 | 3) => {
    const [x, z] = positions[index];
    return wheelContact(elevationAt, pose.x + x * cos + z * sin, pose.z - x * sin + z * cos,
      index < 2 ? frontSin : sin, index < 2 ? frontCos : cos);
  };
  const wheels = [contactAt(0), contactAt(1), contactAt(2), contactAt(3)] as const;
  const [fr, fl, rr, rl] = wheels.map(({ height }) => height);
  const height = (fr + fl + rr + rl) / 4;
  const roadPitch = (fr + fl - rr - rl) / (2 * (profile?.wheelbase ?? sedan.wheelbase));
  const crossfall = (fr + rr - fl - rl) / (2 * (profile?.track ?? sedan.track));
  let obstacle: Obstacle | undefined;
  for (const wheel of wheels) {
    if (wheel.obstacle && wheel.obstacle.intrusion > (obstacle?.intrusion ?? 0)) obstacle = wheel.obstacle;
  }
  const underbody = underbodyProbes.map(([oldX, oldZ, clearance]) => {
    const x = profile ? oldX * profile.width / (2 * sedan.bodyHalfWidth) : oldX;
    const z = profile ? oldZ * (oldZ < 0 ? profile.rear : profile.front) / sedan.bodyHalfLength : oldZ;
    const wx = pose.x + x * cos + z * sin, wz = pose.z - x * sin + z * cos;
    const ground = elevationAt(wx, wz);
    const intrusion = ground - (height + z * roadPitch + x * crossfall + clearance);
    if (intrusion > (obstacle?.intrusion ?? 0)) obstacle = { x: wx, z: wz, intrusion };
    return { x, z, ground, clearance };
  });
  return { wheels, underbody, height, roadPitch, crossfall, obstacle };
}

export type CarGroundContact = ReturnType<typeof sampleCarGround>;
