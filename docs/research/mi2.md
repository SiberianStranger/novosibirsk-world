# Mi-2 utility helicopter

The playable helicopter starts on the asphalt service apron southeast of the Opera theatre, behind its stage wing. The apron centre is 82.925604° E, 55.030073° N (game X 358 m, Z −121 m). The yard surface, buildings and east boundary were checked on the January 12, 2022 publication of Esri's World Imagery archive. The acquisition date of the individual image is unknown. The aircraft placement and civilian paint are a gameplay addition. Neither the reference imagery nor the technical drawings are distributed. [Wayback archive at the service yard](https://livingatlas.arcgis.com/wayback/#active=42663&mapCenter=82.925604%2C55.030073%2C19)

## Geometry references

The Polish Aviation Museum's WSK Mi-2T “Wiarus” entry lists a 14.56 m main rotor, 11.94 m fuselage and two GTD-350 turbines. Its side and forward-quarter photographs show the tall engine housing, paired circular inlets, nose cheek windows, cabin window spacing, external tanks, fixed tricycle gear, braced main wheels and inclined tail-rotor pylon. [Museum specimen and photographs](https://muzeumlotnictwa.pl/en/eksponaty/wsk-mi-2t-wiarus-2/)

The May 1981 issue of *Technika Lotnicza i Astronautyczna* gives 600 mm main wheels, 400 mm nose wheels and a twin-wheel nose unit. The game takes overall rotor and fuselage dimensions from the identified museum airframe. Figure 3.1(a) of the NASA-hosted engineering report shows the original Mi-2 in front, side and plan views, including the horizontal boom and its short upswept end. Individual loft sections and window profiles are approximations. [Lublin University of Technology library scan](https://bc.pollub.pl/Content/14011/Technika%20Lotnicza%20i%20Astronautyczna%20%205%201981.pdf#page=25) · [NASA reference plate, printed page 58](https://ntrs.nasa.gov/api/citations/19830010377/downloads/19830010377.pdf#page=68)

The model has one vertex-coloured airframe mesh, one three-blade main rotor and one two-blade tail rotor. Their pivots are independent. They accelerate and coast with the simulated rotor speed. The model uses no texture downloads.

## Controls

Walk to the cockpit door and press **E** to board. **I** starts the engines. Allow time for the rotors to accelerate. Hold **Shift** to climb or **Ctrl** to descend. **W/S** change pitch and **A/D** change bank. **Z/X** turn the nose left or right. The arrow keys and mouse orbit the aircraft independently. The wheel changes the orbit distance. A spring pulls the camera back on acceleration and draws it closer under braking.

On a loaded surface, **E** takes the pilot out through a clear door. This also works on a flat roof with space for the wheels and the pilot. The walking camera follows the native support height. Its collision sweep starts at the player and keeps the camera outside the parked cabin. In flight or during a fast roll, **E** releases the pilot with the aircraft velocity. The native physics world takes over the fall, ragdoll and recovery. The unpiloted aircraft coasts as the rotors wind down.

## Simulation and checks

The fixed step integrates attitude rates, rotor thrust, gravity, velocity, air drag and loaded-wheel friction. The cyclic remains effective on the ground. Bank induces a turn at speed. Collective assistance holds altitude in moderate bank and eases horizontal drift with centred controls. Steep bank costs lift. This is a gameplay flight model. Building footprints, simplified rotor clearance and flat roof triangles approximate contact. Decorative roof structures, local variations on custom landmarks and overhead cables may differ from the collision surfaces.

The civil blue and white livery, rounded cheek panes, divided windscreen, raised twin turbine housing, external tanks and narrow tail pylon follow the December 5 reference photographs and drawings. The three independently batched meshes retain their original rotor pivots and scale.

The aircraft tests cover a 3.1 km streamed return flight, ground roll, momentum on touchdown, a steep reversal, keyboard orbit, roof landing, on-foot roof save restoration, reboarding and a moving airborne exit with native ragdoll recovery. The browser scenario runs with `node tools/lab/ci-browser.cjs docs/play aircraft` after a public build. It uses a saved approach to repeat the final descent over the mapped roof and a second approach for a regional tile crossing.
