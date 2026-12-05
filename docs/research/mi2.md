# Mi-2 utility helicopter

The playable helicopter starts on the asphalt service apron southeast of the Opera theatre, behind its stage wing. The apron centre is 82.925604° E, 55.030073° N (game X 358 m, Z −121 m). The yard surface, buildings and east boundary were checked on the January 12, 2022 publication of Esri's World Imagery archive. The acquisition date of the individual image is unknown. The aircraft placement and civilian paint are a gameplay addition. Neither the reference imagery nor the technical drawings are distributed. [Wayback archive at the service yard](https://livingatlas.arcgis.com/wayback/#active=42663&mapCenter=82.925604%2C55.030073%2C19)

## Geometry references

The Polish Aviation Museum's WSK Mi-2T “Wiarus” entry lists a 14.56 m main rotor, 11.94 m fuselage and two GTD-350 turbines. Its side and forward-quarter photographs show the tall engine housing, paired circular inlets, nose cheek windows, cabin window spacing, external tanks, fixed tricycle gear, braced main wheels and inclined tail-rotor pylon. [Museum specimen and photographs](https://muzeumlotnictwa.pl/en/eksponaty/wsk-mi-2t-wiarus-2/)

The May 1981 issue of *Technika Lotnicza i Astronautyczna* gives 600 mm main wheels, 400 mm nose wheels and a twin-wheel nose unit. The game takes overall rotor and fuselage dimensions from the identified museum airframe. Figure 3.1(a) of the NASA-hosted engineering report shows the original Mi-2 in front, side and plan views, including the horizontal boom and its short upswept end. Individual loft sections and window profiles are approximations. [Lublin University of Technology library scan](https://bc.pollub.pl/Content/14011/Technika%20Lotnicza%20i%20Astronautyczna%20%205%201981.pdf#page=25) · [NASA reference plate, printed page 58](https://ntrs.nasa.gov/api/citations/19830010377/downloads/19830010377.pdf#page=68)

The model has a single airframe and interior batch, a transparent glazing batch, a three-blade main rotor and a two-blade tail rotor. Their pivots are independent. They accelerate and coast with the simulated rotor speed. The model uses no texture downloads.

## Controls

Walk to the cockpit door and press **E** to board. **I** starts the engines. Allow time for the rotors to accelerate. Hold **Shift** to climb or **Ctrl** to descend. **W/S** change pitch and **A/D** change bank. **Z/X** turn the nose left or right. The arrow keys and mouse orbit the aircraft independently. The wheel changes the orbit distance. A spring pulls the camera back on acceleration and draws it closer under braking.

On a loaded surface, **E** takes the pilot out through a clear door. This also works on a flat roof with space for the wheels and the pilot. The walking camera follows the native support height. Its collision sweep starts at the player and keeps the camera outside the parked cabin. In flight or during a fast roll, **E** releases the pilot with the aircraft velocity. The native physics world takes over the fall, ragdoll and recovery. The unpiloted aircraft coasts as the rotors wind down.

## Simulation and checks

The fixed step integrates attitude rates, rotor thrust, gravity, velocity, air drag and loaded-wheel friction. The cyclic remains effective on the ground. Bank induces a turn at speed. With centred cyclic, a bounded opposing tilt eases horizontal drift. Lift assistance compensates for part of the thrust diverted into horizontal acceleration. Steep bank costs lift, and a pilot can add collective to recover some of it. Building footprints, simplified rotor clearance and flat roof triangles approximate contact. Decorative roof structures, local variations on custom landmarks and overhead cables may differ from the collision surfaces.

The civil blue and white livery, rounded cheek panes, divided windscreen, raised twin turbine housing, external tanks and narrow tail pylon follow the December 5 reference photographs and drawings. The panes lie in openings cut in the loft. A common local coordinate system defines the pilot hip, two grips and two pedal contacts. The scale and rotor pivots are unchanged.

The aircraft tests cover a 3.1 km streamed return flight, ground roll, momentum on touchdown, a steep reversal, keyboard orbit, roof landing, on-foot roof save restoration, reboarding and a moving airborne exit with native ragdoll recovery. The browser scenario runs with `node tools/lab/ci-browser.cjs docs/play aircraft` after a public build. It uses a saved approach to repeat the final descent over the mapped roof and a second approach for a regional tile crossing.

## Handling reference and regression method

The [Mi-2 flight manual, section 2.5.1, sheet 7](https://tehclub.site/storage/products/07-20/po-letnoy-ekspluatatsii-vertoleta-mi-2.pdf#page=28) gives operational bank limits of 10 degrees below 60 km/h, 30 degrees over 60-180 km/h and 20 degrees over 180-210 km/h. It also limits hover yaw to 20 degrees per second. The maximum take-off mass in this edition is 3,550 kg. Mass alone does not determine the roll moment of inertia. No measured full-stick step response or inertia tensor was identified in this manual.

Section 3.7 of the flight manual describes moving the cyclic forward to accelerate from hover and coordinating the collective to hold height. Section 2 of *Practical Aerodynamics of the Mi-2* (Zozulya, Laletin and Guchenko, 1984, figure 2.5) shows how longitudinal trim varies with speed, loading and flight mode. Its hover discussion gives about 2° pitch at the forward centre-of-gravity limit and 7° at the aft limit with a mass of 3,350 kg. The game's neutral hover uses a level fuselage and one effective rotor axis. It approximates flapping and the real difference between fuselage attitude and rotor tilt with one aligned force vector. The published hover values describe real trim under specific conditions. The simulated pitch envelope and transient response are gameplay estimates. [Flight manual transition procedures](https://aviatus.ru/helicopter/mi_2/3/7/) · [Practical Aerodynamics of the Mi-2](https://djvu.online/file/Mo67XguSibkji)

In calm air the game uses horizontal speed as a proxy for indicated airspeed and blends the ordinary bank targets over 10 km/h around each change. At full forward cyclic the pitch demand is 15° nose-down from hover and gradually falls to 11° as forward speed reaches 45 m/s. Both axes use a 0.22 s cyclic filter, damped angular acceleration limited to 48°/s², and a 30°/s rate limit. Near a surface the controller tapers to its smaller ground targets. Holding near-full lateral cyclic for more than 1.45 s at speed requests a progressively steeper game turn up to 67°. This intentional extended envelope exceeds the manual limits. Releasing or reversing the lateral command resets the duration counter.

The rotor load responds to collective in 0.32 s (one time constant). The simulation projects the resulting thrust onto the body-relative up, forward and lateral axes, then rotates the horizontal components into world space. A capped assist restores part of the projected lift. Thus the same additional collective can change horizontal acceleration and climb during a bank, while tilt can cause sink without collective. The estimated horizontal drag is linear and quadratic in airspeed and applies regardless of input. Centred-stick assistance acts through cyclic and can command up to 7° opposing tilt per axis. A sustained positive collective command unloads the wheels and the same vertical force governs takeoff. Rotating the nose preserves existing world-space momentum.

To reproduce the comparison, start level at 170 m in unobstructed air with the rotor at full speed, heading along +Z and horizontal velocity 24 m/s along +Z. Apply W or D at 60 Hz with neutral collective. Positive pitch is nose-down in the game.

| Elapsed time | 0.5.7 W pitch | 0.5.8 W pitch | 0.5.7 D bank | 0.5.8 D bank |
| --- | ---: | ---: | ---: | ---: |
| 0.10 s | 5.60° | 0.10° | 0.20° | 0.20° |
| 0.25 s | 21.57° | 0.82° | 1.40° | 1.40° |
| 0.50 s | 43.64° | 3.40° | 5.79° | 5.79° |
| 1.00 s | 55.03° | 9.07° | 19.26° | 19.26° |

Switching from W to S at 1.00 s produced 223.80°/s nose-up at 1.25 s in 0.5.7. In 0.5.8 the nose was 9.80° down at 1.25 s and rising at 2.68°/s. At 2.00 s, the old and new pitch angles were 55.93° and 3.08° nose-up. Forward speeds were respectively 21.06 and 23.25 m/s. In the high-speed repro seeded at 54 m/s, close to the reported 196 km/h, the first second of W yielded 7.73° nose-down and 51.72 m forward travel, compared with 55.03° and 51.18 m in 0.5.7. These are fixed-step measurements of the game.

The route tests exercise signed inputs at 30, 60 and 120 Hz, 100 ms taps, reversal, neutral recovery and a prolonged turn that reverses both heading and velocity. A diagonal input test checks the thrust projection and repeats it with neutral, positive and negative collective at hover and at 24 m/s. A checkpoint saved mid-manoeuvre reloads and produces identical state fields after two seconds of further input. Older checkpoints initialise missing longitudinal cyclic to zero and rotor load to ground idle or hover trim, as appropriate. A legacy pitch rate above the current rate limit saturates on resuming the solver.

Check the pilot sight lines from both seats and across the passenger cabin with ray casts against the opaque and transparent batches separately. Inspect both sides and the windscreen under changing light to catch exposed floor edges and missing seals. The browser route resets angular rates only in its artificial stationary approach fixtures.

Run the focused cockpit inspection on the integrated player build with `node tools/lab/mi2-webgl.cjs` under the host workload supervisor or on a standard hosted runner. It writes nine views to `NSK_BROWSER_CAPTURES` or `local/flight/mi2-webgl`. Frames 0-3 show both doors, the front and the panel. Frames 4-8 advance the rotor and airframe by 45 simulation ticks between views, with changing illumination. Check the face, clothing, grip contact, reflections, silhouette and floor clearance visually. The test also checks the live pelvis against the moving seat to 2 mm.
