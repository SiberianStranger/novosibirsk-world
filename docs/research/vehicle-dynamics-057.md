# VAZ handling measurements for 0.5.7

The standard city uses separate chassis, engine and gearbox profiles for the VAZ-2101, VAZ-2114 and VAZ-21099. The player and normal traffic drive the same bodies in the 120 Hz world. The 1.2 litre 2101 drives the rear axle. The 1.6 litre 11183 hatchback and 1.5 litre 21083 saloon drive the front axle. The wheel pivots use the model's own wheelbase and front and rear track. [Implementation](../../packages/simulation/vaz-profiles.ts)

| Profile | Kerb / with driver | Rated power and peak torque | Forward ratios | Final drive | Outer front wheel radius |
| --- | ---: | ---: | --- | ---: | ---: |
| VAZ-2101 1.2 | 955 / 1033 kg | 43.2 kW, 87 N·m | 3.75 / 2.30 / 1.49 / 1 | 4.30 | 5.6 m |
| VAZ-2114 11183 | 985 / 1063 kg | 59.5 kW, 120 N·m | 3.636 / 1.95 / 1.357 / 0.941 / 0.784 | 3.70 | 5.2 m target |
| VAZ-21099 21083 | 970 / 1048 kg | 52.6 kW, 106.4 N·m | 3.636 / 1.95 / 1.357 / 0.941 / 0.784 | 3.90 | 5.2 m |

The 2101 handbook lists 515 kg front and 440 kg rear at kerb mass. Its 5.6 m radius follows the outer front tyre, with a separately documented 5.9 m bumper radius. Its 20 s acceleration reference uses a driver and a passenger. The VAZ engine overhaul instruction and the FIA form corroborate the 1.2 litre RWD model. [Owner handbook](https://ru.scribd.com/document/930199035/) · [VAZ engine instruction, table 1](https://www.niva-faq.msk.ru/tehnika/obsch/infoVAZ/t_rem_dv.pdf#page=5) · [FIA form](https://historicdb.fia.com/car/vaz-2101-0)

The period repair manual for the carburettor 21083 in the 21099 gives 106.4 N·m at 3400 rpm and permits a 3.7 or 3.9 final drive. The later VAZ engine overhaul instruction gives 101 N·m for 21083. The game uses the car manual's figure and the 3.9 option. The 21099 assembly drawing places its axles 2.46 m apart. [Period repair manual](https://expertvaz.ru/wp-content/uploads/lib/VAZ-2108-2109.pdf#page=10) · [VAZ engine instruction](https://www.niva-faq.msk.ru/tehnika/obsch/infoVAZ/t_rem_dv.pdf#page=5) · [21099 drawing](https://expertvaz.ru/wp-content/uploads/lib/VAZ_21099.pdf#page=1)

The 2008 Samara handbook gives 985 kg kerb and 1410 kg gross for the five-door hatch, and 59.5 kW and 120 N·m for 11183. Its 158 km/h and 13.2 s numbers are family results under the handbook's test procedure. The five ratios, 3.7 final drive and 5.2 m turn target use the Samara family as a fit pending a matching 11183 drivetrain and lock record. The handbook's 0.265 m loaded static tyre radius is a different measurement from the unloaded 0.292 m shell and wheel-contact radius used in the game. [AvtoVAZ handbook, pp. 64–69](https://vaz-2114.ru/rukovostvo/rukovodstvo-po-ekspluatacii-vaz-2114.pdf#page=65) · [Manufacturer catalogue](https://ru.scribd.com/doc/38733566/catalog-2113-2114-2115) · [Samara-family alignment instruction](https://www.niva-faq.msk.ru/tehnika/obsch/infoVAZ/ti_3100.25100.13070.pdf#page=3)

Centre heights, Samara front weight fractions, inertia, effective tyre grip, spring and damper response, intermediate torque points and loss terms are simulator estimates. The 78 kg driver mass is the existing character model mass. Its transfer into the chassis keeps the same rigid handle and preserves the saved pose and velocities. Brake demand is bounded by the contact load and grip at each wheel. High-speed steering uses a gradual, speed-dependent road-wheel angle derived from a lateral acceleration target. The measured wheel angle at 100 km/h can look small even when the vehicle follows the input.

## Repeatable tests

`npm test` includes `vaz-calibration.test.ts`. Its acceleration runs use the production gearbox and wheel forces with a 150 kg test load. The brake runs use the corresponding gross mass and begin at the specified speed on a level surface. Steering reports the radius from three points on the outer front wheel trace. It also reports steering, translation, yaw, roll and sideways speed for a 1.6 s input at 10, 30, 50, 80, 100 and 120 km/h. Separate cases reverse from rest, alternate steering on a four-degree crossfall, run on three grip surfaces, and settle after a one-wheel 80 mm bump.

| Model | 0–100 km/h | Peak in the loaded 64 s run | Turn radius | 80–0 dry / loose | 100–0 dry |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2101 | 18.48 s | 137.50 km/h | 5.623 m | 37.95 / 45.12 m | 58.87 m |
| 2114 | 13.13 s | 153.81 km/h | 5.224 m | 37.39 / 42.79 m | 58.08 m |
| 21099 | 14.82 s | 149.72 km/h | 5.224 m | 37.83 / 42.80 m | 58.76 m |

The ground impacts retain front, rear, lateral and oblique cases at 100 and 120 km/h. With the lighter real vehicle, the city lateral case evaluates the bus response against the inelastic speed for the two measured masses and checks damping distance, rotational response and separation. At 100 km/h, the occupied 1033 kg classic displaced the bus 0.537 m and recoiled at 2.38 m/s. The bus reached 2.65 m/s. The original 1260 kg prototype case recorded 0.76 m and 3.16 m/s. Materials retain the 0.5.6 values. Six isolated impacts compare momentum with the integrated aerodynamic force and check total kinetic energy including spin. The highest momentum error was 2.48 × 10⁻⁷ relative and the bodies retained about 14.8% of their initial kinetic energy. [Previous collision evidence](city-rigid-physics.md) · [Native collision and calibration tests](../../tests/routes/vaz-calibration.test.ts)

The `vaz-righting` browser scenario imports a parked side-roll snapshot at the Academy, waits for the normal P prompt with diagnostics off, and presses P. Its assertion requires the same vehicle, a bounded displacement and all four grounded wheels. The street controller uses a common eligibility check for the E prompt and entry, including when an overturned car has been restored before its first native tick.

The road-speed part of that scenario starts the 2101 at 99.72 km/h on a mapped northbound avenue lane and presses D. At 98.61 km/h the chassis had changed heading by 2.30° and the two front road wheels were turned by 1.25° and 1.27°. The test also checks zero rear-wheel steering and the absence of collision during the measurement. [Ordinary steering and rollover frames](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47513861721/artifacts/15930182437)

The completed calibration measures both directions at full steering lock. Left and right round to the same radius for each model. The 2101 and 21099 must stop within the 38 m handbook limit in the specified full-load 80 km/h test. The release test checks rear and lateral slip after the handbrake is released, four planted tyres, and positive acceleration under a subsequent throttle input. In the side-roll browser fixture, pressing E with diagnostics off leaves the driver outside and the body on its side while the P prompt remains available. [Extended calibration and ordinary input checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47522589289)

## Parking and central traffic

The square roster adds six cars in clear initial gaps. The six new indices leave saved ambient vehicle identities intact. The first four profiles are placed on the Krasny Prospekt approaches. The other two share a westbound entry, so one starts on its exit side. The 51 cars include 21 classics, 15 hatchbacks and 15 saloons. Eight cars fill existing marked bays beside the Academy median. Each body's four corners are checked against the parking polygon, median, street and pedestrian paths. The existing starter space remains available.

The chapel's northbound hold lines now leave space for the full route 5 turn and its rear swing. Three other places where the existing guide lanes converge have shared occupancy reservations. They are the two southern tapers around x 301 m, z 1334 m and x 292 m, z 1576 m, and the approach to the station around x −1330 m, z −691 m. Traffic that was already in a box clears before the next driver enters. At Gosbank, west-turning buses approaching on Krasny Prospekt wait for the signal serving their entry approach. The parallel car route can then use the Ordzhonikidze phase.

On the old city-hall dense run, 15 vehicles stayed stopped at the end and the chapel cycle lasted from second 192 to 350. On `1875ace`, the comparable 350-second run with the enlarged roster passed with zero cycles, gridlocks or continuity violations. The longest logged waiting interval was 48 s. At the station taper, the two previously stopped vehicles and their follower had reached z −990 to −1103 m by second 242, traveling at 9.17 m/s. In the normal 380-second Gosbank run, the local observation area recorded no 64-second waits, overlapping bus bodies or active pose jumps. The whole-network report at the Gosbank camera position retains a wait on the off-camera chapel approach at the end of the fixed observation interval. A separate local 400-second run with the observer at the chapel recorded zero active terminal gridlocks, wait cycles and circulation violations. [Hosted reports](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47513059111)

The first 120 seconds near Gosbank averaged 3.66 moving cars within 150 m, up from 2.50 with the preceding fleet. Peak nearby moving cars rose from 10 to 14, and distinct moving cars from 15 to 22. The ordinary City Hall browser watched 110 simulated seconds with seven moving native buses, three distinct moving native cars and two pedestrians. The longest sampled bus wait was 14.7 s. The software-rendered Chromium process tree peaked at 1,538,623 KiB PSS over 385 samples. [City Hall browser frames and run](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47513059111/artifacts/15930356841)

```text
node tools/lab/traffic-lab.mjs --native --network --site=city-hall --seconds=350 --scenario=dense --seed=17 --assert-flow --output=local/qa/traffic/city-hall.json
node tools/lab/traffic-lab.mjs --native --network --site=gosbank --seconds=380 --scenario=normal --assert-gosbank --output=local/qa/traffic/gosbank.json
node tools/lab/traffic-lab.mjs --native --network --site=chapel --seconds=400 --scenario=normal --assert-flow --output=local/qa/traffic/chapel.json
npm run build
node tools/lab/ci-browser.cjs docs/play city-hall-traffic
node tools/lab/ci-browser.cjs docs/play vaz-righting
```

## Traffic forecast cost after integration

The integrated browser profile recorded that `roadTraffic` rose from 8.26 to 14.98 ms per game tick at the memorial and from 6.02 to 9.06 ms during the drive. A regional view with zero nearby native bodies also rose from 4.70 to 7.89 ms. A separate profile attempt stopped before the candidate recorded title frames. [Completed browser comparison](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47517670460) · [Incomplete profile run](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47518591671)

The driver now reads obstacle coordinates once during its own synchronous forecast and compares the same three body discs at each half-metre sample. The live contact accessors remain in use for chassis movement, actual contact and clearance between drivers. The forecast keeps the original candidate order, turning geometry, stopping distance and lane reservations.

The local Node comparison ran four separate processes in candidate–baseline–baseline–candidate order on `7dcbda3` and `4f59d38`. Each observed 1,110 traffic calls after a five-second warm-up in 42 simulated seconds at Gosbank. Each call advanced two scheduling quanta. Average times were 16.86 and 19.08 ms on the baseline and 8.93 and 8.05 ms with the patch. The exact final observation JSON matched in all four runs with SHA-256 `29e16996a52923a5db9af02549a730c65684b65d67f9cfbdd4dfe97f38a7e0bc`. This measurement covers the road scheduling call on the development machine. [Isolated traffic and calibration verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47522589289) · [Paired Chromium profiling job](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47522589216)

Both builds also ran the same browser route on one hosted Chromium runner with SwiftShader. The before and after native vehicle counts matched for each row. Frame CPU time includes other application phases in addition to road traffic. [Paired browser data](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47522589216)

| Browser window | Road time per game tick, before | Road time per game tick, after | Frame CPU p95, before | Frame CPU p95, after |
| --- | ---: | ---: | ---: | ---: |
| Square | 5.49 ms | 3.04 ms | 167.0 ms | 145.5 ms |
| Memorial | 13.67 ms | 3.69 ms | 216.7 ms | 153.9 ms |
| Driving | 8.51 ms | 3.30 ms | 141.5 ms | 130.8 ms |
| Regional seam | 7.91 ms | 2.47 ms | 110.4 ms | 67.3 ms |

The optimized build passed 279 tests, the paired traffic audits, ordinary E/P/D input and the City Hall browser observation. The 350-second dense route exercised 63 moving car slots with zero recorded gridlocks, wait-for cycles or circulation violations. [Isolated game verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47522589289)
