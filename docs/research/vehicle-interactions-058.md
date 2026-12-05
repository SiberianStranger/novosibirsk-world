# Vehicle interactions and parking in 0.5.8

The starting revision was `e113a23`. The ordinary city runs its active vehicles and walking capsule in Rapier at 120 Hz. The VAZ-2101, 2114 and 21099 still use their respective masses, chassis, powertrains and suspension profiles. The separate [0.5.7 calibration](vehicle-dynamics-057.md) records the factory references and the simulator estimates for those profiles.

## Parking

In the starting revision, both the street parking roster and an unattended player vehicle submitted neutral controls to Rapier. The street roster also sat outside the lists used by the entry prompt and E. The 955 kg VAZ-2101 in a 120 Hz replica moved 10.594 m in five seconds on a 10% grade. On flat ground a 78 kg walking capsule set to 2 m/s moved it 7.062 m in five seconds. It stayed in place without contact on the level control. On the same level setup, 120 seconds of continuous pushing moved the car 3.495 m with the ordinary driving handbrake or 1.913 m with the service brake.

The unattended brake uses the available tyre grip at the supported contact patches. The rear axle can deliver longitudinal brake impulse. Both axles can supply lateral grip according to their contact load. The solver distributes the achieved impulses at the respective contact centroids after the rigid contact step. Their different lever arms resist yaw under an off-centre load. The rear lateral reserve follows the remaining radius of the friction circle. The small adhesion correction decays position and heading error from timestep integration and yields when the available grip runs out and the body slides. Suspension, collision mass and the driving handbrake continue to run through their existing physics paths.

The model uses the 20% uphill and downhill parking test as a reference for a dry test surface. The parked game fixture is a kerb-mass VAZ, and the regulation's reference condition is a laden vehicle. The parking model's adhesion correction and combined effective grip are game parameters. [UN Regulation No. 13-H, Annex 3, section 2.3](https://unece.org/fileadmin/DAM/trans/main/wp29/wp29regs/2015/R13hr3e_.pdf#page=39) · [Rapier wheel suspension and contact implementation](https://github.com/dimforge/rapier/blob/master/src/control/ray_cast_vehicle_controller.rs)

During the 120-second continuous pedestrian tests the displacement was 1.0 mm at the rear of the VAZ-2101 and 0.9 mm at the side of the VAZ-2114. A moving sedan at 8 m/s moved each parked chassis more than 0.20 m through a native collision. At ±20% the initial VAZ-21099 settling distances were 48.6 mm and 2.4 mm. Follow-up drift through the remaining 115 seconds was below 0.1 mm in both orientations.

A parked slot retains the native ID `parked/N`. A claimed instance is saved as `parked:N` and retains the profile and native checkpoint. Its ordinary street footprint and renderer batch delegate to the owner instance after the claim. The map's parking roster must preserve existing slot order across releases that reuse the same save IDs. Entry is available at either reachable front door of an unoccupied parking car. Upright orientation, speed below 0.85 m/s, limited angular and vertical motion and the door opening determine eligibility. Parked vehicles already claimed by the player share the press and hint eligibility check.

## Driving and leaving a car

E selects a clear egress from the side of the vehicle. Obstructed standing positions and blocked door sweeps are rejected. A moving or unstable exit uses the body's full velocity and angular velocity to derive the velocity at the seat, with a small outward and upward push. The empty car retains its native velocity and coasts before the unattended parking brake engages. The portable driving snapshot records this as optional `coasting: true` and keeps the native checkpoint.

Before starting a righting push, the native query samples a short sweep of the tilted body against nearby dynamic vehicles and people. The operator's reach continues to check fixed obstructions. The sweep runs again while the assistance torque is active and projects the nearby vehicle velocity over the sampled interval. An intrusion cancels the assistance. Remaining motion and contacts still run through Rapier. The pedestrian recovery system handles its own collision space and joint motion.

Debug turbo adds drive-axle force while accelerating forward, with a power limit and a cap from the supported normal load and the current surface grip. The force tapers toward a 200 km/h target. Normal driving continues to use the standard engine and speed controls. The 64-second dry straight test uses the production powertrain, the driver load and the same control input. It measured 137.556 km/h under normal power and 197.378 km/h with turbo.

The vehicle diagnostic `CityRigidPhysics.vehicleWheelContacts(id)` returns the current wheel mount in world coordinates, the last suspension hit point and normal, the native collider handle and the resolved load and tyre impulses. At speed, the chassis mount is current and the suspension hit can be one physics step older. Collider handles identify the local native world for the duration of that trace.

The controlled suspension comparison drove all three occupied VAZ profiles over a coplanar collision mesh seam and a one-wheel 60 mm bump at 30, 80 and 120 km/h. All nine cases cleared the obstacle with four supported wheels at the end and zero body contact impulse. The lowest chassis up-vector component was 0.99994. This comparison covers a defined geometric input and does not identify the invisible obstacle in the reported city drive.

## Scheduled bus takeover

The driver-side prompt is available at the reachable door of a sufficiently stopped local service vehicle. The former driver needs a clear exit before the transfer can start. During handover the bus remains braked. A claimed bus keeps its original `scheduled/N` body and route display. The scheduler stops guiding that slot. Its companion frame continues to follow the same moving bus for riders already aboard. A subsequent safe parked door lets riders leave through the ordinary passenger controller. The designated service bus and the other scheduled fleet continue to run.

The optional `scheduledSlot` in the manual bus save reconnects the driver and body to the already identified fleet slot on restore. It is validated against the current fleet. Ambient foot traffic follows the existing session restoration policy. The local stop fixture confirms that the bus can arrive under AI control, pass its native body to the player, move, save while driving, restore and continue with one native body for that slot.

## Repeatable checks

The normal `npm test` entry includes the Academy parking bays, car takeover and save handling, parked load and collision checks, four egress speeds, righting against an approaching car, the 64-second turbo drive, the three VAZ calibration suites and the native scheduled bus takeover. The Academy fixture starts at both rows in the published district and claims the eight visible cars with ordinary E interactions. The native egress test measures the handoff velocity and retention of chassis motion. The integrated player animation, visual prompts, high-speed impacts after exit, roadside geometry and normal client keyboard flow have their own acceptance scenes.
