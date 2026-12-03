# Mi-2 utility helicopter

The playable helicopter starts on the asphalt service apron southeast of the Opera theatre, behind its stage wing. The apron centre is 82.925604° E, 55.030125° N (game X 357.82 m, Z −126.80 m). The yard surface, buildings and east boundary were checked on the January 12, 2022 publication of Esri's World Imagery archive. The acquisition date of the individual image is unknown. The aircraft placement and civilian paint are a gameplay addition. Neither the reference imagery nor the technical drawings are distributed. [Wayback archive at the service yard](https://livingatlas.arcgis.com/wayback/#active=42663&mapCenter=82.925604%2C55.030125%2C19)

## Geometry references

The Polish Aviation Museum's WSK Mi-2T “Wiarus” entry lists a 14.56 m main rotor, 11.94 m fuselage and two GTD-350 turbines. Its side and forward-quarter photographs show the tall engine housing, paired circular inlets, nose cheek windows, cabin window spacing, external tanks, fixed tricycle gear, braced main wheels and inclined tail-rotor pylon. [Museum specimen and photographs](https://muzeumlotnictwa.pl/en/eksponaty/wsk-mi-2t-wiarus-2/)

The May 1981 issue of *Technika Lotnicza i Astronautyczna* gives 600 mm main wheels, 400 mm nose wheels and a twin-wheel nose unit. The game takes overall rotor and fuselage dimensions from the identified museum airframe. Figure 3.1(a) of the NASA-hosted engineering report shows the original Mi-2 in front, side and plan views, including the horizontal boom and its short upswept end. Individual loft sections and window profiles are approximations. [Lublin University of Technology library scan](https://bc.pollub.pl/Content/14011/Technika%20Lotnicza%20i%20Astronautyczna%20%205%201981.pdf#page=25) · [NASA reference plate, printed page 58](https://ntrs.nasa.gov/api/citations/19830010377/downloads/19830010377.pdf#page=68)

The model has one vertex-coloured airframe mesh, one three-blade main rotor and one two-blade tail rotor. Their pivots are independent. They accelerate and coast with the simulated rotor speed. The model uses no texture downloads.

## Controls

Walk beside the left cockpit door and press **E** to board. Press **I** to start the engines and let the rotor spool up. **Space** raises collective and **Shift** lowers it. **W/S** control longitudinal cyclic, **A/D** control lateral cyclic, and **Q/X** turn the nose left or right. The arrow keys also support forward/backward cyclic and yaw. Centring the controls damps drift and vertical speed. The mouse orbits the aircraft and the wheel changes camera distance. The flight display shows height above local terrain, horizontal speed and rotor percentage. A touch stick and flight buttons provide equivalent inputs.

Lower collective to land on clear, loaded ground. Press **E** to leave the cockpit and shut down. **I** also shuts down while grounded. Export/import and the local slot include the parked aircraft or pilot, rotation, three velocity components, rotor speed and engine state. Earlier saves start with the helicopter at the theatre.

## Simulation and checks

The flight controller integrates motion at the city simulation tick. It uses assisted attitude and hover response for sightseeing. The environment tests terrain, mapped building columns, rotor clearance, touchdown slope and mapped water. A stationary cabin collider blocks nearby pedestrians and vehicles. Fine obstacles such as overhead cables are outside the aircraft collision geometry. The service apron is an approximate reconstruction without a historical helipad marking.

The tests check courtyard clearance, control-dependent climb, recovery to hover, forward and return legs, yaw, safe exit and portable save validation. A second circuit flies 3.1 km west on the published regional terrain, crosses the edge of the detailed district, returns and lands within 3 m of departure. It advances regional streaming and waits for resident terrain as it goes. This deterministic route checks flight continuity and loaded collision surfaces. It does not measure download latency or rendering performance.

The browser route starts from an imported pedestrian position outside door range, walks to the aircraft with normal input, starts the engines, flies out, restores a mid-flight save, returns and exits. Run the route with `node tools/lab/ci-browser.cjs docs/play aircraft` after building the public game. Set `NSK_BROWSER_CAPTURES` to retain the five player-view screenshots.
