# Passenger car conversion and simulation

## Inputs and rights

The game reads three adapted GLBs in the public scenery/cars directory. The source GLBs come from Sketchfab. Their embedded asset.extras records, the author's source card and the download screenshots (79 and 84) identify these works. All three carry [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Attribution travels in the game credits, the adjacent NOTICE.txt, and each derived GLB. Both Samara variants also credit the classic sedan wheel.

| Original | Author | Input SHA-256 | Original triangles |
| --- | --- | --- | ---: |
| [VAZ-2101 1970-1980](https://sketchfab.com/3d-models/vaz-2101-1970-1980-0118711b3925493a9ed2f07beb79b0f0) | zhe_kan | ac6cfca940efe68917cae2654869ba8ef1a3ce484c93a60f345f5a2cd8e2d1d8 | 62,533 |
| [VAZ 2114](https://sketchfab.com/3d-models/vaz-2114-0e1a47a4c3504d92b1ffd4691e68d760) | 87-Motors | f064828683d61f8904bd8cf7ef5ea28fdc6e19f226eefbdd015565ff1c21c7a8 | 585,702 |
| [Vaz-21099](https://sketchfab.com/3d-models/vaz-21099-8ed7c416c704422ea9c1c44d1c8e3479) | 87-Motors | c5f8d6a1b4fd25d6939758ebd7f9e13034ace06bceb2447db833b0bbee5e129b | 389,970 |

Counts include triangle primitives. The 2114 also has line primitives, multiple engine assemblies, duplicate tint layers, alternate brakes, hoods and body kits. Its original lacks road tyres. The game keeps one stock exterior, a dashboard, seats, wheel and steering column, a single layer of windows and separate lamps. The sedan supplies its wheel to both cars. Source number plates and textures are removed. Vertex colours replace the 24 original embedded images of the 2101. The 2114 source has no embedded images.

The [Riva set by rtrule](https://sketchfab.com/3d-models/lada-zhiguli-riva-1058625a0f8940c9871e3f252140422e) is CC BY-NC. It remains a separate library item. The [VAZ 21099 by d4n1laaa](https://www.cgtrader.com/free-3d-models/car/car/vaz-21099) is a local catalogue item. The [CGTrader royalty-free terms](https://help.cgtrader.com/hc/en-us/articles/360015124437-Royalty-Free-License) restrict separately retrievable models. A public, directly downloadable GLB would expose the mesh. No bytes from either item are included in these game resources.

The owner supplied the 16,650,372-byte CC BY 4.0 sedan GLB separately from the CGTrader FBX. The embedded metadata identifies 87-Motors and Sketchfab UID 8ed7c416c704422ea9c1c44d1c8e3479. There are 250 nodes and 37 materials, with no embedded images. The complete original bonnet (node 85, 664 triangles) stays at the three closer distances. The game uses original fenders, doors, boot, roof, glass, bumpers, grille 110, lenses 149/172 and indicators 150/173. Vertex colours tint the original grey lenses. The shared wheel comes from the credited 2101.

The [dimension drawing, figure 1-1](https://expertvaz.ru/wp-content/uploads/lib/VAZ_21099.pdf#page=1) gives a 2.46 m wheelbase and 0.785 m / 0.960 m overhangs. One map on all components sends source stations -2.38323, -1.27083, 1.45164 and 2.33416 to -2.19, -1.23, 1.23 and 2.015 m. The shell measures 1.65 m across the body and 1.40 m high. Steering wheel 28 gives upper-rim grip medians X .478/.166, Y .890, Z .475 m. Plates use the source mounting points, including the offset rear plate.

## Reproduction

Use Python with NumPy 2.3.3, SciPy 1.16.3 fast-simplification 0.2.0 and meshoptimizer 0.2.30a0. The surface comparison also needs Numba and OpenCV. The three source files must match the hashes in the script. Run from the repository root. Use an empty private directory for the optional catalogue output.

~~~powershell
python tools/assets/zhiguli/build.py "$HOME/Downloads" apps/web/public/scenery/cars
python tools/assets/zhiguli/catalogue.py local/zhiguli-catalogue
~~~

Each game GLB stores independent paint, trim, glass, brake and wheel meshes at three scales of detail, plus a fourth horizon mesh for the 21099 in one component library. A generic viewer will superimpose these parts. The second command assembles a standalone GLB for each level, instancing four wheels on their axles, and records hashes, dimensions, vertices and triangles in manifest.json. Simplification welds material-local seams, coarsens dense disconnected clusters in metres and uses quadric error collapse per part. At a distance, closed rings and discs replace the stamped wheel. The near wheel and cabin window borders have separate budgets.

## Runtime and identity in 0.5.7

Y is up, +Z points forward and +X is left as viewed from the driver. The origin is on the road halfway between axles. The 2101 axle centres sit at ±1.212 m and both Samaras at ±1.230 m. Each uses the front and rear tracks in [vaz-profiles.ts](../../packages/simulation/vaz-profiles.ts). Physical wheel centres, steering and roll come from the rigid frame. The player cockpit and paint use a single body transform including pitch and roll. Saved model overrides take priority over slot assignments.

The starter uses slot 0. Each traffic car keeps slot index + 1, paint and number plate on takeover. Thirteen colours span the fleet. Occupied player frames suppress the stock civilian. Within 24 m the NPC driver is drawn for occupied ambient cars. Grip targets are medians sampled on the upper quadrants of the source steering wheels. For the 2101 their left/right X positions are .556/.242 m at Y .947, Z .447. Both Samaras use .472/.182 m at Y .912, Z .352. Hip and pedal targets are estimates.

The middle level covers 24–70 m. The distant shell uses measured cross-sections with common edges for roof, windows and pillars. It omits the interior and mirrors and simplifies the lamps, bumpers and wheel covers. The game saloon retains the dashboard and some fender details of the 2114. The rigid-body diagnostic sandbox still uses a procedural shell.

## Source-based Samara revisions for 0.5.8

The owner’s close views 05–07 reopened the defects after the 0.5.7 camera sweep. Matched projections showed broken window seals, missing portions of the door moulding and doubled handles. The old test sampled the bonnet centre and missed the joint with the fender. The saloon silhouette comparison against its own near mesh was only a measure of consistency across detail levels.

The hatchback now uses all 4,352 source triangles of bonnet 251 at near and middle distances. It keeps both panels of the pressing, reconstructs crease normals on the original positions, and uses the source normal of the closest-facing corner on welded outer trim. The door frames and handles remain part of the source doors. No post-collapse aperture cutting or duplicate procedural handles are applied to this car. At the two outer front lip probes (X ±0.51 m, Z 1.862 m), the original transformed normals have absolute Y components 0.86323 and 0.86355. The panel test compares this pair with the stamped edge separately from the flat centre.

Run `python tools/assets/zhiguli/surfaces.py "$HOME/Downloads" local/depth.json` from the repository root. Sixteen orthographic views at 210 pixels per metre sample the nearest surface including glazing but excluding wheels. Each level covers 2,929,228 source foreground pixels for the hatchback and 2,939,045 for the sedan. The right fuel door (node 285) is included in the hatchback reference and covered by 99 probes on each of the two closer levels. Recession includes missing pixels. Trim selection and the lack of distant mirrors also affect the counts.

| Level | Triangles with wheels | Missing before / after | Recessed over 20 mm before / after | Forward over 20 mm before / after |
| --- | ---: | ---: | ---: | ---: |
| 2114 near | 60,828 | 1.687% / 0.466% | 13.680% / 1.448% | 2.821% / 0.909% |
| 2114 middle | 21,067 | 1.756% / 0.802% | 14.978% / 3.175% | 2.918% / 2.252% |
| 2114 far | 1,618 | 3.653% / 3.653% | 14.549% / 14.549% | 39.154% / 39.154% |
| 21099 near | 60,877 | 2.607% / 0.322% | 27.716% / 0.889% | 30.885% / 0.037% |
| 21099 middle | 17,215 | 3.166% / 1.172% | 27.440% / 3.530% | 30.583% / 0.149% |
| 21099 far | 7,160 | 3.782% / 2.044% | 20.393% / 12.846% | 47.925% / 0.866% |

The depth table above records the pre-header revision at 7b9679f. The hatchback's closed distant envelope remains an approximation. A source reduction to 1,986 triangles tore the glazing and distorted the hood, so it was rejected. On the sedan, the original front fold turns down over the headlights. The panel test checks heights at all 62 samples on the last two rows and requires 12 hits on the actual lenses. The 30-degree crown limit remains in effect for the other rows.

| Public file | Bytes | SHA-256 |
| --- | ---: | --- |
| vaz-2101.glb | 949,644 | cdce68c7b8ad8393c8ad5c141f39b4175430a98f1e45e0c9a8feef0c1f9e13d5 |
| vaz-21099.glb | 2,501,268 | e6dcca2c4018157ebd391f70a08590e4bc5e4b254a06307bf648cc4df5bb35f4 |
| vaz-2114.glb | 3,101,288 | c6d8e8e1423558869d776b4fd1c6198e0408af3c3295f2a11df48df47fe2177a |

The earlier 166-frame WebGL sweep includes eight elevated approach views per Samara. It uses production instancing and materials. Both Samaras switch detail at 14 and 48 m, with driver visibility retained to 24 m. At 14-24 m this saves 39,761 triangles per hatchback and 43,662 per sedan compared with holding the new near meshes to the former boundary. At 48-70 m the reductions are 19,449 and 10,055. The 2101 still switches at 24 and 70 m. Counts exclude drivers and registration overlays. They do not measure hardware frame rate.

### 21099 windscreen header and horizon budget

The integrated fleet test exposed a real hole at Z .309 m. The previous far-material filter had removed rubber header 215 and headlining 218. Preserve the original seal above the windshield and the headlining at both reduced source levels. Its hidden front return extends 12 mm under the seal and drops 8 mm. A CPU sweep across X [-.53,.53] in .01 m steps and Z [.23,.39] in .005 m steps found zero misses below 1.21 m across 3,531 rays per level. Roof, trim and glass share the transition. The regression test also checks the source bonnet centre at Z 1.12, 1.43 and 1.75 m against Y .9080, .8635 and .7995 m.

The three source levels contain 60,877, 17,669 and 8,254 triangles with wheels. At 85 m the renderer switches to a 1,754-triangle continuous envelope fitted to the source boot, backlight, roof and bonnet cross-sections. This fourth level omits the cabin and uses shared distant wheels. The 45-car test measures 2,032,255 triangles at 4 m, 667,880 at 35 m and 75,186 at 110 m (13 batches, under the unchanged 85,000 limit). The mixed 45/51 car layouts measure 489,816/499,892 triangles. The expanded browser harness requests 180 frames on 18 sheets. The header revision was checked with CPU renders and the targeted fleet test, pending fresh browser captures.

## Historical 0.5.7 repair method

In 0.5.6 the upper bonnet of the 2114 shared 70 mm near and 150 mm mid clustering cells with its reinforcement, separated in places by only 15 mm. Independent edge collapses left open classic door corners and crossed window apertures. The old exporter omitted normals. Recomputing them across folded sheet returns distorted reflections. A black material on the entire node 241 turned the painted panel under the headlights into a dark slot.

Keep the classic outer stampings and windows intact at both closer levels. Limit Samara outer-panel clustering to 2 mm near and 5 mm mid. The bonnet follows a shape-preserving cubic through measured sections of node 251 and wraps around the headlamp corners. The early saloon has a shallower linear crown. The bridge under the lamps retains paint, with separate recessed centre slats. Inspect opaque surfaces behind the windows. Checking only the first hit on glass missed collapsed triangles that hid the driver in an intermediate build.

Source normals belong to the pre-collapse mesh. The converter builds angle-weighted normals after retopology, splitting creases at a dot product of .66 and fitting the tangent along the stamped door crown. The extra shading corners, explicit normals and preserved panels raised the three-file payload from 1,139,044 to 3,388,672 bytes.

## Historical 0.5.7 asset and frame budgets

The triangle counts include four wheels. Six assembled catalogue previews stay outside the game package.

| Model | Near | Mid | Far | Game GLB bytes | Game GLB SHA-256 |
| --- | ---: | ---: | ---: | ---: | --- |
| VAZ-2101 | 19,414 | 8,648 | 1,650 | 949,644 | cdce68c7b8ad8393c8ad5c141f39b4175430a98f1e45e0c9a8feef0c1f9e13d5 |
| VAZ-2114 | 27,025 | 9,289 | 1,618 | 1,345,040 | e0024b8ececcf28664bcf076645acae0f7c1a76da89f41d7967749e8cf3412cf |
| VAZ-21099 reconstruction | 21,651 | 7,221 | 1,650 | 1,093,988 | e6935332010ff806d368ca32d8e4950b495329afc551e734f5270081df44febd |

The fleet regression in [driving.test.ts](../../tests/routes/driving.test.ts) loads actual GLBs and the civilian rig. It checks four wheel mounts, front steering, active model overrides, driver suppression and cockpit alignment on pitched and rolled vehicles.

| Visible set | Mesh triangles | Nonempty instanced batches |
| --- | ---: | ---: |
| 45 at 4 m including 44 civilian drivers | 1,082,878 | 14 |
| 45 at 35 m | 378,942 | 13 |
| 45 at 110 m | 73,834 | 13 |
| 45 ambient cars, 5 near and 14 mid | 282,904 | 40 |
| 51 ambient cars, 5 near and 14 mid | 292,772 | 40 |

The mixed rosters contain 18/14/13 and 21/15/15 classic, hatch and saloon vehicles. Test distances were 10, 46 and 86 m. These geometry counts exclude occlusion and GPU timing. Plates add one draw and four triangles per car within 70 m. Blinkers and the player rig have separate costs. The old single-distance counts were 905,594 / 215,088 / 74,346. The middle level has the largest proportional cost increase.

## Repeatable checks and historical 0.5.7 results

Run after npm ci. The silhouette comparison uses OpenCV and local originals. For WebGL and the ordinary game use the standard hosted runner or the admitted workstation job. Set CHROME_BIN to the Chrome executable where needed and NSK_BROWSER_CAPTURES to a separate output directory for each run.

~~~powershell
node tools/lab/vaz-panels.mjs
node tools/lab/vaz-panels.mjs local/old --report
python tools/assets/zhiguli/silhouettes.py "$HOME/Downloads" local/qa/shapes
node tools/lab/vaz-inspection.mjs
npm run build
node tools/lab/ci-browser.cjs docs/play car-takeover-natural
~~~

For comparison place the three public GLBs from 3a64c80 in local/old. Report mode records defects without asserting on them. The panel check casts 2,070 side rays, 837 bonnet rays and 350 roof rays per model and level. It rejects holes, opaque paint inside the glass spans, invalid normals and large normal changes on the bonnet crown. The 30-degree test excludes the deliberate folded lip. The hatchback adds 109 frontal bridge rays at .58 m.

| Defect | Near / mid / far in 0.5.6 | Near / mid / far in 0.5.7 |
| --- | --- | --- |
| 2101 missing outer door | 53 / 172 / 0 | 0 / 0 / 0 |
| 2101 intruding roof liner | 0 / 26 / 0 | 0 / 0 / 0 |
| 2114 abrupt bonnet normal changes | 86 / 45 / 0 | 0 / 0 / 0 |
| 21099 abrupt bonnet normal changes | 129 / 71 / 0 | 0 / 0 / 0 |
| 2114 missing painted bridge | 109 / 109 / 109 | 0 / 0 / 0 |

Projected overlap uses the intersection divided by the union of silhouettes from five matched cameras without wheels. Against selected source parts the 2101 yields 99.19–99.84% near, 97.96–99.30% mid and 91.13–96.49% far. The 2114 yields 96.19–98.71%, 95.70–98.10% and 91.00–95.35%. Compared with its own near reconstruction, the 21099 yields 97.13–99.07% mid and 91.00–95.84% far. Inspect the panels separately because silhouette overlap can hide interior damage.

The [hosted Chrome run](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47507588591) produced 150 WebGL views using SwiftShader. Each model has a 12-angle orbit at each level, eight close lighting views and six real-distance views at 7, 23.9, 24.1, 69.9, 70.1 and 110 m. The orbits use a longer focal length at distance for geometry inspection. The six normal field-of-view shots use 60 degrees. The ordinary game check walks to a traffic car, takes control with E and drives with W. Separate integrated character checks cover the player rig. This isolated run verifies the NPC and its suppression when the player takes over.
