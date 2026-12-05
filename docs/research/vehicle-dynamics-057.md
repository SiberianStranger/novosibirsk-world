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
