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

The fixed step integrates attitude rates, rotor thrust, gravity, velocity, air drag and loaded-wheel friction. The cyclic remains effective on the ground. Bank induces a turn at speed. Collective assistance holds altitude in moderate bank and eases horizontal drift with centred controls. Steep bank costs lift. This is a gameplay flight model. Building footprints, simplified rotor clearance and flat roof triangles approximate contact. Decorative roof structures, local variations on custom landmarks and overhead cables may differ from the collision surfaces.

The civil blue and white livery, rounded cheek panes, divided windscreen, raised twin turbine housing, external tanks and narrow tail pylon follow the December 5 reference photographs and drawings. The panes lie in openings cut in the loft. A common local coordinate system defines the pilot hip, two grips and two pedal contacts. The scale and rotor pivots are unchanged.

The aircraft tests cover a 3.1 km streamed return flight, ground roll, momentum on touchdown, a steep reversal, keyboard orbit, roof landing, on-foot roof save restoration, reboarding and a moving airborne exit with native ragdoll recovery. The browser scenario runs with `node tools/lab/ci-browser.cjs docs/play aircraft` after a public build. It uses a saved approach to repeat the final descent over the mapped roof and a second approach for a regional tile crossing.

## Handling reference and regression method

The [Mi-2 flight manual, section 2.5.1, sheet 7](https://tehclub.site/storage/products/07-20/po-letnoy-ekspluatatsii-vertoleta-mi-2.pdf#page=28) gives operational bank limits of 10 degrees below 60 km/h, 30 degrees over 60-180 km/h and 20 degrees over 180-210 km/h. It also limits hover yaw to 20 degrees per second. The maximum take-off mass in this edition is 3,550 kg. Mass alone does not determine the roll moment of inertia. No measured full-stick step response or inertia tensor was identified in this manual.

In calm air the game uses horizontal speed as a proxy for indicated airspeed and blends the ordinary bank targets over 10 km/h around each change. The 0.22 s input filter, 48 degrees per second squared acceleration limit, 30 degrees/s roll-rate limit and damping coefficients are estimated gameplay settings. Holding near-full lateral cyclic for more than 1.45 s at speed requests a progressively steeper game turn up to 67 degrees. The extended envelope exceeds the manual limits. Releasing or reversing the control resets that request. The helicopter keeps its world-space velocity as the nose turns.

Reproduce the comparison with the aircraft route tests. At 60 Hz, with a fully powered aircraft moving at about 24 m/s, hold lateral cyclic and measure absolute bank after 15 and 30 steps. Version 0.5.6 reached 29.2 and 59.1 degrees respectively. The new controller reaches about 1.4 and 5.8 degrees. Use the same signed inputs at 30, 60 and 120 Hz to check symmetry, a 100 ms tap, reversal and neutral recovery. For the prolonged turn the test requires both heading and velocity to reverse. A separate checkpoint test saves during bank, reloads and compares each state field after two further seconds of input. Pre-0.5.7 checkpoints default missing control histories and rates to zero.

Check the pilot sight lines from both seats and across the passenger cabin with ray casts against the opaque and transparent batches separately. Inspect both sides and the windscreen under changing light to catch exposed floor edges and missing seals. The browser route resets angular rates only in its artificial stationary approach fixtures.

Run the focused cockpit inspection on the integrated player build with `node tools/lab/mi2-webgl.cjs` under the host workload supervisor or on a standard hosted runner. It writes nine views to `NSK_BROWSER_CAPTURES` or `local/flight/mi2-webgl`. Frames 0-3 show both doors, the front and the panel. Frames 4-8 advance the rotor and airframe by 45 simulation ticks between views, with changing illumination. Check the face, clothing, grip contact, reflections, silhouette and floor clearance visually. The test also checks the live pelvis against the moving seat to 2 mm.
