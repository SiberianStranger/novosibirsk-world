# Rigid bodies in the streamed city

## Runtime and ownership

The normal game entry initializes Rapier 0.21.0 when entering the city. A single 120 Hz world handles the starter sedan, nearby ambient cars, route buses, the player-driven bus, and the player's physical capsule. Chassis contacts use continuous collision detection, full inertia and a compound hull with clearance at the wheel arches. The Bullet-derived wheel controller applies suspension, drive and braking forces at the wheel contacts. The sedan retains its existing engine, automatic gearbox and throttle input. Render transforms, speed telemetry and collision sound read the resulting simulation state. [Game entry](../../apps/web/src/main.ts) · [City integration](../../packages/simulation/city-rigid-physics.ts) · [Rapier adapter](../../packages/simulation/rigid-world.ts) · [Engine selection and sources](rigid-body-lab.md)

Route traffic becomes native near the observer using its current position, speed, lateral velocity and turn rate. Once sufficiently far away, an aligned vehicle with at least three supporting wheels and small vertical and angular rates can resume its existing route model. A disturbance delays that transition until the body is stable. An unoccupied owned vehicle may hibernate after it sleeps. The service bus follows its course using steering and wheel force, and projects its position back onto the route to update arrival progress. The save format accepts earlier snapshots and adds optional native height, orientation, linear velocity, angular velocity and steering state for the sedan, the driven bus, and the current service bus. The player capsule saves its standing or recovery mode. [Traffic and driver ownership](../../packages/simulation/city-session.ts) · [Passenger service](../../packages/simulation/passenger.ts) · [Save](../../packages/simulation/save.ts) · [Checkpoint schema](../../packages/simulation/rigid-checkpoint.ts)

Regional terrain and bridges give the renderer and the solver the same triangle split and deck sections. Static street collision is streamed; already loaded regional tiles remain available to nearby moving native bodies after visual eviction. A coordinate rebase translates native bodies and reinstalls colliders together. Angles and velocities carry across directly. The coarse central height field uses separate exact solids at the Opera, the memorial and the reconstructed street metro entrances. [Shared geometry](../../packages/world/physical-terrain.ts) · [Terrain residency and entrances](../../packages/simulation/city-physical-terrain.ts)

## Measurements

Snapshot `c0a52ce` passed 106 fixed-step tests and the ordinary city Chromium startup, driving, braking, file exchange, sound, collision and streamed bridge checks. The earlier region snapshot `bd234a6` had five inherited failures on the old Lenin metro approach. The integrated path correction from `4667cde` resolved those failures. [City check](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46389739760/job/141748902943) · [Unit check](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46389739760/job/141748903324) · [Region baseline](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46383445151)

| Check | Observed result in `c0a52ce` |
| --- | --- |
| Ordinary city keyboard, 202 native ticks | Eight active vehicles, 247 static colliders, 38,177 triangles, sedan at 5.30 m/s. Four measured contact loads ranged from 2.40 to 3.87 kN. |
| Sedan rear impact into the stopped production route bus | The 11,200 kg bus moved 0.155 m in the measured sample and acquired a nonzero rotation increment. The engine's sampled contact-impulse estimate was 16.14 kN·s. |
| Accepted airborne file save | The chassis continued to rotate without wheel support, with a measured 5.68 rad/s roll component at a sampled chassis height of 3.48 m. This scenario begins with a seeded airborne state. The separate yard tests drive onto ramps to generate flight and inversion from wheel contact. |
| Actual northern bypass deck | Four wheels on deck. The chassis origin settled at −34.045 m in local project coordinates, 0.570 m above modeled pavement. The active body kept its deck after the observer moved 24.03 km and the renderer evicted the original tile. The original position remained within 3 mm across the rebase, and rotation and velocities were preserved exactly in the sample. Removing the car released the retained tile. |
| Streamed bridge in Chromium | The regular keyboard drove the occupied sedan 3.23 m along the visible deck. It reached 5.00 m/s with all four wheels supported and its center 0.570 m above pavement. |
| Lenin Square entrance 2 | The walking capsule descended 3.91 m along the upper run. The foot was at −1.0473 m while the corresponding tread was at −1.0500 m. |
| Audio at the Web Audio output | Engine RMS 0.105 and triggered impact RMS 0.0706. |
| Browser memory and bundle | Across 61 samples, Linux Chromium process tree peak proportional set size was 1,224,767 KiB (about 1.168 GiB). The final JS heap sample was 251,129,818 bytes after the river crossing. These include the normal city and renderer. The lazy engine chunk was 4,343.46 kB uncompressed and 1,648.44 kB gzip. |

The passenger-browser jobs on `35a1109` passed the complete route 8 bus journey and the complete metro journey. The bus test requested a stop, saved in motion and verified that file import restores the exact spatial body checkpoint, including its linear and angular motion, before the next fixed step. It then continued to the destination and exited to the pavement. The metro job tested the platform, the ride, file resume, exit 6 at Krasny Prospekt and re-entry from the street. [Bus browser check](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46388951122/job/141746265943) · [Metro browser check](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46388951122/job/141746266388)

The memory run uses the GitHub Linux runner with SwiftShader. Target-device graphics and Windows WebView memory still need measurement. A separate yard establishes physical rollout at 50 km/h, rollover, two-wheel support and force-driven pedestrian recovery. The player currently uses a full-body capsule. Limb-level contacts and articulated recovery remain separate work. Unloaded terrain beyond the locally cached tiles supplies no collision, and water buoyancy is outside this implementation. [Browser procedure](../../tools/lab/ci-browser.cjs) · [Northern bypass regression](../../tests/routes/regional-world.test.ts) · [Yard measurements](rigid-body-lab.md#native-solver-measurements)

## 0.5.1 release integration

The final source `44b05ee` passed 109 unit tests, three complete GIS driving routes and nine Chromium scenarios. The walker reached the Opera House landing and stopped at the modeled recessed entrance. A run-and-jump from an earlier save boarded the real starter bonnet on tick 31. The exact saved chassis state restored before simulation, and the later deck height differed by 3.9 mm after the physical world advanced. Rapier mass properties must be recomputed immediately on a newly created capsule so the first keyboard impulse can act before its initial world step. [Release checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46486306143) · [Bonnet and stairs regression](../../tests/routes/regional-world.test.ts)

The final Chromium sample had eight active vehicles and 38,177 ground and facade triangles. The stopped 11,200 kg bus moved 0.155 m in the measured impact window and registered an estimated 16.14 kN·s impulse. Sedan speed on the northern bypass deck reached 5.04 m/s on four supported wheels. The observed process-tree PSS peaked at 1,239,326 KiB in the city scenario and 1,290.7 MiB across the seven-town oblast scenario. The latter fetched 17 range responses with zero streaming failures. These samples used hosted Linux and SwiftShader. [City scenario](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46486306143/job/142087036674) · [Oblast scenario](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46486306143/job/142087036587)

### Articulated vehicle impacts

At the first solver-confirmed vehicle impact, the 78 kg walking capsule transfers its point velocities to thirteen rigid bodies. Twelve joints connect pelvis, chest, head and limbs. Two shoulder distance constraints limit the swing of the shoulder ball joints. The walking capsule stays disabled until ground-supported recovery. The game and the driving yard both apply the solver's segment directions to the shipped character bones.

At 120 Hz, the native pedestrian collision test measured 4.56 m displacement, 1.24 radians of peak knee flexion and 2.61 radians of peak elbow flexion. The character returned to standing in 1.65 s. These are deterministic fixtures for the in-game response, without a biomechanical injury interpretation.

[Seven poses of the game's skinned street model](articulated-impact.jpg) show a 27 km/h off-centre contact. The image uses the game's Rapier simulation, bone pose code, LOD2 mesh and clothing atlas. It was rasterized separately on the CPU with a camera following the pelvis. The lowest vertex at 0.32 s was 0.23 m above the ground, and the standing frame returned to floor height. Clothing at ground contact can intersect the floor by a few centimetres.

The ray vehicle solver reduces the vertical lever arm of tyre side impulses to 10%. The game restores the remaining moment from each planted wheel's solved lateral impulse and contact normal. Vehicle mass, translational impulse, available grip and suspension loads still come from the solver. [Rapier ray vehicle controller source](https://github.com/dimforge/rapier/blob/master/src/control/ray_cast_vehicle_controller.rs)

The native matrix covers 20, 50 and 75 km/h at 45 and 90 degrees, with parked and moving sedans. The 50 km/h side strike moved a 1,260 kg sedan 4.44 m and an 11,200 kg bus 0.24 m over 0.9 s. A separate 70 km/h bus strike rolled the receiving sedan 3.6 degrees on open pavement and 25.7 degrees against an 18 cm kerb. The one-sided ramp test completed a rollover. These inputs produce different outcomes without an impact-triggered rollover impulse.
### Memorial steps and ledge traversal

The side plinth rises from 0.63 m to 1.83 m above the local datum. The central plinth reaches 4.36 m. Previously its collision geometry ended at the decorative band at 0.97 m and the surface-height query omitted the plinth tops. The native walking controller also relied on a single centre ray for support, even when the rounded capsule heel rested on a step edge.

The game samples an additional near tread when a forward probe spans multiple risers. A heel sweep detects edge support. The monument collision and height queries use the measured plinth dimensions, with separate collision volumes for the bronze figures. A player standing on a reachable top passes the normal save-position checks.

A jump facing a ledge can engage both hands. A running jump also checks for a reachable edge during flight. The solver checks the wall normal, both palm positions, the landing footprint, the upright capsule clearance and the continuing existence of the support. Root velocity moves the dynamic capsule up and over in 1.52 s. Backward input or a blocked landing releases the climber. Vehicle impact cancels the climb and keeps the existing ragdoll transition.

The pose uses the shipped skinned character and analytic two-bone chains. World-space grips keep both hands on the same ledge while the body rises. The near foot plants before the second foot, then both legs extend. The staged traversal and contact targets follow the approach illustrated in [Epic's Game Animation Sample](https://dev.epicgames.com/documentation/en-us/unreal-engine/game-animation-sample-project-in-unreal-engine); all pose curves and IK in this implementation were authored for this rig.

[Eight measured poses of the shipped character](memorial-mantle.jpg) come from a native city simulation of the south plinth and the gameplay skeleton solver. The image was rasterized on the CPU using the street mesh, clothing atlas and a section of the support. At 0.41, 0.63 and 0.84 s both wrist pivots were 0.025 m above the stone. At 0.84 s the leading ankle was 0.083 m above the surface while the trailing ankle was still below it. The final frame shows the upright character. This is an offline pose capture.

The native tests exercise all twelve plinth corners, all four outside corners of the dais and seven exposed apron corners. The eighth apron corner is inside the central stonework. They also exercise ordinary city movement input, a single jump press, a standing grab, a running grab, release on reversed input and rejection under a low ceiling.

### Recovery and camera regressions after 0.5.4

The city interaction test starts with the occupied starter on its roof. With exits enclosed it keeps the driver in the car. Opening the rear path allows the normal interaction to place the walker on supported ground. The debug push applies impulses to the original body and the native suspension regains all four tyre contacts.

At the stock urban service stop a side strike at 100 km/h moved the 11,200 kg bus 0.76 m across the road. Its peak sideways speed was 3.16 m/s and the sedan recoiled at 1.73 m/s. At 120 km/h these measurements were 1.10 m, 3.80 m/s and 2.06 m/s. On the streamed P2 network a moving route 8 vehicle shifted 0.94 m in the 110 km/h fixture. Its street presentation followed the simulated pose throughout the collision and recovery. These figures describe the specified game fixtures.

[The player standing and crouching on the south plinth](memorial-squat-camera.jpg) uses the normal city jump and crouch inputs, the shipped skinned mesh, the monument mesh and the game's 56-degree perspective camera. The pair is an offline depth-buffer rasterization with simplified lighting. In each 640 × 360 view the visible character occupied 116 pixels vertically while standing and 78 pixels while crouched. The browser city-physics scenario also captures the ordinary C, E and debug P interactions.

### Contact at the ends of the route 8 bus

The independent head-on city replay initially produced zero opposing sedan speed at both 100 and 120 km/h. Both ends used the same restitution as sheet metal. With a 1,260 kg sedan and an 11,200 kg coach the threshold for the lighter vehicle to reverse in a central one-dimensional impact is the mass ratio, about 0.113. A nominal coefficient of 0.12 leaves little margin for pitch and road contact.

The solver uses restitution of 0.20 for the sedan overhangs and 0.22 for the bus bumper ends, with Rapier's minimum combination rule at those parts. A bumper striking 0.12 bodywork therefore uses 0.12. The existing bus side-strike fixture retains its previous response. Rapier computes and applies the impulses at contact.

| Measured road contact | Sedan recoil at 100 km/h | Sedan recoil at 120 km/h |
| --- | ---: | ---: |
| Front of stopped coach, independent replay | 2.14 m/s | 2.57 m/s |
| Rear of stopped coach, separated start | 2.48 m/s | 3.25 m/s |
| Side of stopped coach | 1.73 m/s | 2.06 m/s |

The oblique case retains tangential travel and separates along the surface normal at 6.42 and 7.36 m/s. In an isolated 120 km/h head-on contact the relative momentum residual was 2.1e-7 and 17.0% of initial kinetic energy remained, including rotation. The 70 km/h kerb fixture gives 3.56 degrees on level ground and 19.16 degrees at the 18 cm kerb. On the streamed city map a driver holding throttle in a 110 km/h checkpoint reached 30.97 m/s before the strike. The sedan reversed at 2.99 m/s and the service coach reached 3.80 m/s along the approach.
