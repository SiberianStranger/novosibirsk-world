# Passenger car conversion and simulation

## Inputs and rights

The game reads three adapted GLBs in the public scenery/cars directory. The source GLBs come from Sketchfab. Their embedded asset.extras records, the author's source card and the download screenshots (79 and 84) identify these works. Both carry [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Attribution travels in the game credits, the adjacent NOTICE.txt, and each derived GLB. Both Samara variants also credit the classic sedan wheel.

| Original | Author | Input SHA-256 | Original triangles |
| --- | --- | --- | ---: |
| [VAZ-2101 1970-1980](https://sketchfab.com/3d-models/vaz-2101-1970-1980-0118711b3925493a9ed2f07beb79b0f0) | zhe_kan | ac6cfca940efe68917cae2654869ba8ef1a3ce484c93a60f345f5a2cd8e2d1d8 | 62,533 |
| [VAZ 2114](https://sketchfab.com/3d-models/vaz-2114-0e1a47a4c3504d92b1ffd4691e68d760) | 87-Motors | f064828683d61f8904bd8cf7ef5ea28fdc6e19f226eefbdd015565ff1c21c7a8 | 585,702 |

Counts include triangle primitives. The 2114 also has line primitives, multiple engine assemblies, duplicate tint layers, alternate brakes, hoods and body kits. Its original lacks road tyres. The game keeps one stock exterior, a dashboard, seats, wheel and steering column, a single layer of windows and separate lamps. The sedan supplies its wheel to both cars. Source number plates and textures are removed. Vertex colours replace the 24 original embedded images of the 2101. The 2114 source has no embedded images.

The [Riva set by rtrule](https://sketchfab.com/3d-models/lada-zhiguli-riva-1058625a0f8940c9871e3f252140422e) is CC BY-NC. It remains a separate library item. The [VAZ 21099 by d4n1laaa](https://www.cgtrader.com/free-3d-models/car/car/vaz-21099) is a local catalogue item. The [CGTrader royalty-free terms](https://help.cgtrader.com/hc/en-us/articles/360015124437-Royalty-Free-License) restrict separately retrievable models. A public, directly downloadable GLB would expose the mesh. No bytes from either item are included in these game resources.

The game VAZ-21099 is a separate reconstruction made from the CC BY 2114 with the wheel from the CC BY 2101. The conversion changes the roof termination and upper quarters, reshapes the bonnet, and builds the sloping backlight, boot, bumpers, grille and rectangular lamp assemblies. The [dimension drawing, figure 1-1](https://expertvaz.ru/wp-content/uploads/lib/VAZ_21099.pdf#page=1) gives a 2.46 m wheelbase and 0.785 m / 0.960 m overhangs. Door trim and dashboard remain approximations shared with the hatchback. The library exporter excludes this reconstruction from the variants of the downloaded 21099.

## Reproduction

Use Python with NumPy 2.3.3, SciPy 1.16.3 and fast-simplification 0.2.0. The two source files must match the hashes in the script. Run from the repository root. Use an empty private directory for the optional catalogue output.

~~~powershell
python tools/assets/zhiguli/build.py "$HOME/Downloads" apps/web/public/scenery/cars
python tools/assets/zhiguli/catalogue.py local/zhiguli-catalogue
~~~

Each game GLB stores independent paint, trim, glass, brake and wheel meshes at three scales of detail in one component library. A generic viewer will superimpose these parts. The second command assembles a standalone GLB for each level, instancing four wheels on their axles, and records hashes, dimensions, vertices and triangles in manifest.json. Simplification welds material-local seams, coarsens dense disconnected clusters in metres and uses quadric error collapse per part. At a distance, closed rings and discs replace the stamped wheel. The near wheel and cabin window borders have separate budgets.

## Runtime

Y is up, +Z points forward and +X is the left seat as viewed from the driver. The car origin is halfway between axles on the road. The 2101 axle centres are at ±1.212 m and both Samaras at ±1.232 m. All three share the city chassis with 2.424 m wheelbase, 1.40 m track, 0.292 m tyre radius and a common collision envelope. The 20 mm longitudinal adjustment on the Samaras matches its wheel arches. Powertrain, weight and handling remain game approximations. The effective final drive and wheel inertia were scaled with the smaller tyre radius. Hood and roof support use separate sampled profiles.

The ordinary square scene uses a single fleet renderer for the starter, ambient, parked and claimed cars. A stable ID controls paint, model and registration, including while the driver leaves. The car body, glass and wheels use instancing. The stock seated pedestrian is baked once with two hand targets and drawn for occupied cars within 24 m. Middle meshes cover 24–70 m. More distant cars use simplified, darker glazing. Plates share a generated region-54 atlas from both ends. The diagnostic rigid-body sandbox retains its procedural test body.

## Measured assets

Counts include four wheels. The near LOD uses the original sidewalls to keep the rims circular and preserves the cabin lining around the sedan windows. The mid and far wheels are closed solids. For LOD2 a separate shell follows measured waist, roof and wheel-arch profiles. Adjacent windows and pillars share edge coordinates. This replaces independent triangle collapses that had opened visible gaps through the doors, roof and glazing. The procedural far shells have simplified lights, wheel covers, bumpers and no interior. They are used at 70 m and beyond. The fleet regression test raycasts both doors and side panes as well as the roof on all three models, checking the near-facing surface so a hit on the opposite wall cannot mask a hole.

| Model | Near | Mid | Far | Game GLB bytes | Game GLB SHA-256 |
| --- | ---: | ---: | ---: | ---: | --- |
| VAZ-2101 | 16,739 | 4,846 | 1,650 | 337,060 | 5caa72421d69bc702f981577de0fe4a0b75b14d9b97c6e7d7557c27676cc33ef |
| VAZ-2114 | 23,048 | 4,888 | 1,662 | 414,924 | 743844c2e673b3c8bbfbcef47df96a08edd411d0c51a43d43bf042a99c5bea60 |
| VAZ-21099 reconstruction | 19,688 | 4,372 | 1,650 | 387,060 | 9f0b7784090fe3c28446c573779197c585b56a317ff6da6c514e84d2fbc7da99 |

The driving test loads the shipped meshes and the real civilian rig, sets 45 vehicles at each test distance, and inspects instance transforms and geometry counts. At 110 m the 30 classics, eight hatchbacks and seven reconstructed saloons total 74,346 triangles and 13 nonempty mesh batches. At 35 m they total 215,088 triangles and 13 batches. At 4 m with 44 civilian occupants, the deliberately crowded case totals 905,594 triangles and 14 batches. The plate quads add one draw and four triangles per car within 70 m. These geometry counters exclude GPU timing. Mixed distances may activate all three levels in a single frame. The separate walking checks raycast the VAZ paint geometry after front, side and diagonal jumps. The side approach moved back along the shorter bonnet.
