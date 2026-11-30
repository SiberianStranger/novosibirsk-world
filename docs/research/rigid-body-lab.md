# Rigid-body driving lab

## Engine choice

The experimental worktree starts at the verified 0.4.1 source. Rapier 0.21.0 runs a single 120 Hz world for the sedan, other cars, bus and pedestrian. The npm package identifies its source as `b716d375efc0201003f0cd9ef7168eee0b62c177`. The JavaScript compatibility distribution embeds its WASM, so the prototype can load through the existing browser bundler or offline WebView without a platform-specific plugin. The pinned package has no runtime dependencies. Its 15,038,573-byte unpacked npm distribution includes several build formats, declarations and source maps. Browser transfer, startup and simulation use their own measurements. [npm package](https://www.npmjs.com/package/@dimforge/rapier3d-compat/v/0.21.0) · [Pinned Rapier source](https://github.com/dimforge/rapier/tree/b716d375efc0201003f0cd9ef7168eee0b62c177) · [JavaScript setup](https://rapier.rs/docs/user_guides/javascript/getting_started_js/)

The Bullet-derived controller casts each suspension ray and applies contact, engine and braking impulses at the wheel. Its friction limit uses the suspension normal force at that contact. The chassis carries full translation, rotation, mass and inertia. Continuous collision detection remains active for the cars and pedestrian. The same fixed step updates all controls before the world solves collisions. Rendering reads position, quaternion and wheel states from the engine. [Pinned vehicle solver](https://github.com/dimforge/rapier/blob/b716d375efc0201003f0cd9ef7168eee0b62c177/src/control/ray_cast_vehicle_controller.rs) · [Wheel API](https://rapier.rs/javascript3d/classes/DynamicRayCastVehicleController.html) · [Rapier CCD](https://rapier.rs/docs/user_guides/javascript/rigid_body_ccd/)

JoltPhysics.js supports a native wheeled constraint, contact listeners, terrain height fields and powered ragdolls. Its 1.1.2 npm distribution measured 46,762,244 bytes unpacked, including multiple WASM and asm.js variants. The JavaScript API uses explicit Emscripten cleanup and reference-counted ownership. Jolt remains a candidate for a subsequent wheel-volume or articulated-character experiment. [JavaScript binding](https://github.com/jrouwe/JoltPhysics.js/) · [Wheeled and powered rig demos](https://jrouwe.github.io/JoltPhysics.js/)

## Evidence and integration

- In N4SPB `66f38389`, `wrecks.js` instantiates a small Rapier world for nearby struck vehicles and panels. `parked-physics.js` associates an owned parked car with that world until entry. The active Lada remains in a different handling loop. The useful precedent is bounded collider residency. Our lab keeps the three-dimensional body active when control changes, so its velocity and angular velocity survive a handoff. [Wrecks](https://github.com/averkij/n4spb/blob/66f38389e69aa0a18a4429f6e58678ceb872500a/src/world/drive/wrecks.js#L1-L60) · [Parked vehicles](https://github.com/averkij/n4spb/blob/66f38389e69aa0a18a4429f6e58678ceb872500a/src/world/drive/parked-physics.js#L1-L35)
- The locally inspected Ex Machina ReBuild executable and prototype XML establish separate steering speed, suspension travel, CFM and ERP, vehicle mass position and per-axle steering. The executable contains `Vehicle.cpp` and `Wheel.cpp` debug paths. A scan of the identified 6,684,672-byte executable did not establish the backend from `ode.dll`, `dWorldQuickStep`, `dBodyGetLinearVel` or `dJointSetHinge2Param`. No proprietary code or assets enter this prototype. [Prior binary measurements and source identifiers](car-dynamics.md#ex-machina)
- The original GTA IV manual credits the Rockstar AI, physics and animation teams and Natural Motion. In a 2006 interview, NaturalMotion co-founder Torsten Reil explains that Euphoria runs a physical body and adaptive motor controller during play. This supports treating balance, falling and recovery as distinct physical control modes. The sources identify middleware and behavior. They offer no GTA IV wheel coefficients or impact equations. [Rockstar's manual, credits](https://media.rockstargames.com/rockstargames-newsite/img/manuals/en_us/GTA4%20360%20MANUAL%20ENG.pdf) · [Reil's interview](https://www.psu.com/news/psu-interviews-naturalmotion/)

The lab uses contact shapes built from the project's existing vehicle dimensions. Steering limits lateral acceleration at speed, computes separate inner and outer steering angles, and reaches targets at a finite angular rate. Route following requests controls. It never repositions a moving vehicle to a lane. Player input reaches the same steering, tire and braking code. The pedestrian is an unlocked physical capsule with upright balance, a passive fall and a force-driven stand-up. This models whole-body rotation and ground contact. Articulated limb contacts and active muscles are outside this prototype.

The initial public-source queries covered `Rapier DynamicRayCastVehicleController`, `JoltPhysics.js vehicle constraint`, `N4SPB wrecks parked physics`, and `GTA IV Rockstar NaturalMotion developer`. The specific package release and source check govern the API used below.

## Running the lab

The Vite entry `rigid.html` provides the same W, A, S, D, Space and Shift layout in a bounded yard. The control selector hands the input to an existing sedan, bus or pedestrian. Each of them stays in the same physics world. The scene selector and restart button explicitly create a new test scene. The normal city entry and its saves are separate from the lab.

```text
npm ci
npm run dev:rigid -- --host 127.0.0.1
npm run build:rigid
npm test
```

Open `/rigid.html` on the Vite server. The prototype build uses `local/qa/rigid-web` in this worktree. Setup and tests must use the project's resource guard on the shared Windows workstation. [Rapier's license](https://github.com/dimforge/rapier/blob/b716d375efc0201003f0cd9ef7168eee0b62c177/LICENSE) · [Packaged Apache-2.0 text](../../apps/web/public/licenses/Apache-2.0.txt)

## Native solver measurements

The six fixed-step tests use Rapier WASM at 120 Hz. Measurements below describe the test scenes and their tuned vehicle profiles. [Executable tests](../../tests/routes/rigid-world.test.ts)

| Exercise | Measured result |
| --- | --- |
| Sedan acceleration, braking and steering on flat asphalt | 0–50 km/h in 3.425 s, braking in 9.345 m, 4.221 m turning radius at low speed, and 1.40 rad/s central steering slew |
| Off-center side contact | Approach 49.899 km/h. Within 0.9 s the 1,260 kg sedan target moved 4.161 m and reached 1.395 rad/s yaw. The 11,200 kg bus moved 0.206 m and reached 0.344 rad/s yaw. Both had nonzero pitch or roll response. |
| Spatial momentum in free flight | With external acceleration and damping zero, relative errors were `8.65e-9` in linear momentum and `3.24e-4` in angular momentum. The target acquired −0.547 m/s of vertical velocity and angular velocity about all three axes. Assigning a route preserved both poses and velocities on that call. |
| Normal throttle over the ramp | No wheels supported the car for 0.90 s. Peak chassis origin height was 3.122 m. The car then landed on four wheels and settled. |
| One-sided ramp | Two wheels supplied support for 0.308 s. The body inverted and its angular speed about the roll axis reached 3.787 rad/s. |
| Pedestrian response and recovery | The same dynamic capsule shifted 4.291 m, reached 5.169 rad/s angular speed, and returned to standing through impulses and torque. |

The npm module contains a 3,082,103-byte WASM binary and a 4,340,292-byte ESM file with its embedded copy. The built prototype's main JavaScript was 4,986,038 bytes uncompressed and approximately 1.82 MB gzip. It loads through the dedicated entry. The repeated guarded Node tests recorded approximately 129–202 ms to initialize Rapier, 137–148 MB of process RSS during the test and 330–334 MiB peak committed memory for the entire test job. The guarded web build peaked at 548.8 MiB. These measurements include runtime and tooling overhead as stated. They do not measure GPU or browser memory on a target machine.

The native controller applies suspension impulses with wake-up disabled. Calling it on an already sleeping body had accumulated a stored +0.407 m/s vertical velocity despite an unchanged position. The adapter now leaves sleeping vehicles alone when they have no driver demand. Throttle and steering can wake them, and an external contact can wake them through the engine. This preserves a clean rest without rewriting a moving pose. [Vehicle adapter](../../packages/simulation/rigid-world.ts) · [Native wheel impulses](https://github.com/dimforge/rapier/blob/b716d375efc0201003f0cd9ef7168eee0b62c177/src/control/ray_cast_vehicle_controller.rs#L408-L421)
