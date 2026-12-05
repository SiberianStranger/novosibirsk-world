# Player locomotion from motion capture

The player uses Open Motion Project male 1 recordings from the Advanced Computing Center for the Arts and Design (ACCAD) at The Ohio State University. ACCAD describes the BVH files as skeletons driven by the original motion-capture C3D data. The project is distributed under Creative Commons Attribution 3.0 Unported. The source ZIP, `Male1_bvh.zip`, is 3,283,636 bytes with SHA-256 `1cd26aeac2ee7f20e3c0fe5082e633201bb136a714ae8f684a4f34c4421f4627`. [ACCAD source and license](https://accad.ohio-state.edu/research/motion-lab/mocap-system-and-data) · [Original take list](https://accad.ohio-state.edu/sites/accad.osu.edu/files/ACCAD_mocap_Data_Male_1.pdf) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)

| Candidate | Evidence and use |
| --- | --- |
| ACCAD Open Motion Project | A single performer and one small source archive cover steady gaits, left and right turns, deceleration and a running jump. The attribution license covers the retargeted clips included with the game. [Source](https://accad.ohio-state.edu/research/motion-lab/mocap-system-and-data) |
| 100STYLE | 60 fps Xsens capture, with walking, running and transition recordings in different styles. The author publishes individual BVHs under CC BY 4.0. The standing-to-jump and landing material needed for this pass comes from ACCAD. [Dataset and license](https://www.ianxmason.com/100style/) |
| Quaternius Universal Animation Library | CC0 universal-rig game animations, with versions authored for in-place playback and with root motion. Use the library's own descriptions of these as game animations when recording provenance. [Source](https://quaternius.com/packs/universalanimationlibrary.html) |
| CMU Graphics Lab | An optical motion capture archive. Its terms permit modification and redistribution and describe a separate restriction on directly reselling the motion data. ACCAD's single CC BY archive had the required takes and a consistent rig for this pass. [CMU usage terms](https://mocap.cs.cmu.edu/faqs.php) |

## Takes and adaptation

The conversion uses the captured positions of shoulders, elbows, hands, knees and feet to reconstruct rotations on the GLB rig. It aligns both measured half strides to the same contact phase, averages their reflected trajectories and mirrors them for the next step. The converter locks slow forefoot samples around a contact point and allows the hips to settle if the planted leg would otherwise exceed its reach. It uses the standing take to align foot pitch and the skinned mesh to establish the floor. Looping playback advances by distance travelled. [Conversion tool](../../tools/assets/retarget-accad.mjs) · [Runtime](../../packages/render/mature-locomotion.ts)

| Playback | Original take and frame range, zero-based | Adaptation |
| --- | --- | --- |
| Walk | `Male1_B3_Walk`, 49–66–83 | 1.300 m cycle over 1.133 s. Both hands swing from the shoulder with lightly bent elbows. |
| Run | `Male1_C03_Run`, 18–28–39 | 3.027 m cycle over 0.700 s. The arms swing at higher elbow flexion and the shoes still have flight phases. |
| Sprint | `Male1_C03_Run`, 18–39 | Same captured run with 18% longer forward stride and a small additional spine lean |
| Jump and landing | `Male1_C20_Run2Jump2Walk`, 30–54 | Landing at frame 47 becomes the game's 0.72 s touchdown, followed by 0.18 s of recovery |
| Stop | `Male1_C02_RunToStand`, 57–80 | Blend the captured last steps and recovery when the player slows below walking pace |
| Turns | `Male1_B10_WalkTurnLeft45`, 119–146 and `Male1_B13_WalkTurnRight45`, 107–134 | Normalize each sample to its travel heading and blend the captured left or right pose at a sharp change of direction |
| Idle | Authored 6.4 s cycle for this character | Staggered feet, unequal elbow flexion, hip weight shift, subtle breathing and gaze motion |

`Male1_A1_Stand`, frames 45–109, calibrates the capture skeleton's ankle-to-toe pitch. The original GLB idle can still play if a cached legacy sidecar has no authored idle. [In-game credits](../../apps/web/public/people/mature/CREDITS.txt)

The converter targets 6 mm of sole clearance during support. Head pitch is relative to the actor's bind pose, shoe yaw uses the ankle-to-toe axis relative to forward, and arm swing uses the upper arm projected into the character's sagittal plane. Local pose sheets use the deformed LOD2 mesh and original atlas. The unit test checks the packaged tracks, the standing weight shift, finger curl, outward shoe yaw, sole height, paused airborne pose and landing. [Rig test](../../tests/routes/walking.test.ts)

| Measurement from 40 samples per clip | 0.3.0 sidecar | 0.4.0 posture pass |
| --- | --- | --- |
| Walking head pitch | 23.2°–31.8° down | 1.7°–1.9° down |
| Walking left and right upper-arm swing | Left −14.4° to +18.6°, right −18.8° to −2.1° | Both −19.9° to +19.1° |
| Walking shoe yaw | Left −10.5° to +55.3°, right +0.3° to +58.1° | Left +4.4° to +9.8°, right −9.8° to −4.4° (outward on both sides) |
| Running elbow flexion | Left 32.7°–82.7°, right 56.2°–88.8° | Both 63.4°–84.0° |
| Idle hip movement across the stance | 0 mm | 74 mm side to side over 6.4 s |

The maximum forefoot displacement after restoring travel was 3.7 mm across 29 low-speed walk frame pairs, 32.7 mm across five run pairs, and 30.3 mm across five sprint pairs. Faster contacts still need work. The 0.4.0 sidecar was 98,217 bytes with SHA-256 `cf85353ab814b8c1ecd3dcf92d1cd1dd995e8382a6200dadffcbf80dcbc1329f`.

## Articulated legs and shoe contact

A report from the 0.4.0 build showed a shoe folding backward when the running heel swung behind the player. The initial retarget aimed the toe in world space. At 0.035 s in the running and sprinting cycles, the corresponding shoe was turned up by approximately 91° and 90.5° relative to its shank. The measurement uses the actual LOD0 skeleton and the ankle-to-toe axis, with the neutral angle subtracted.

The retargeter derives a frame from the bind-pose shin and shoe and carries it with the current calf. The shoe flexes in this frame and the hip, knee and ankle share a forward bend plane. The project applies separate angular limits to walking, running, sprinting, jumping, turns, stops, and idle. Running is limited to 119° of knee flexion and 26° of toe-up ankle flexion. Sprinting allows up to 123° at the knee and retains the same toe-up limit. These are bounds for the game rig. The decoder normalizes quantized rotations and keeps adjacent keys in the same quaternion hemisphere. [Retargeter](../../tools/assets/retarget-accad.mjs) · [Runtime](../../packages/render/mature-locomotion.ts)

| Measured on the exact skinned avatar | 0.4.0 | Articulated legs |
| --- | --- | --- |
| Maximum toe-up angle, run | 91.0° | 26.0° |
| Maximum toe-up angle, sprint | 90.5° | 26.0° |
| Maximum knee flexion, isolated run | 124.0° | 119.0° |

The regression samples 49 poses from each of the eight clips and 556 frames through the runtime blend sequence at each LOD, 2,844 poses in total. It checks the knee bend plane, ankle pitch and twist, adjacent rotations, and finite skinned sole positions. A subset of poses measures actual triangle-edge lengths in the shoes and trouser cuffs. The greatest cuff elongation was 1.46 times the bind length. Grounded blending can require up to 67 mm of height correction. The runtime now uses the existing sole fitting for flat walking support as well as the height samples for stairs and vehicle decks. The test also checks the fitted soles on a sloped surface. A negative-control run on the 0.4.0 sidecar failed at the first running frame with 76.3° of right ankle flexion. [Rig and mesh regression](../../tests/routes/mature-anatomy.test.ts) · [Renderer](../../packages/render/square.ts)

The before-and-after frames show the same phase and textured LOD0 mesh in `local/screenshots/locomotion/ankle-anatomy-before-after.jpg`. The current sidecar is 97,862 bytes with SHA-256 `3f86856e75fefc951622a2b1638ec156f6eb7adc7f51950c5e06abd2f2952ec1`. The mesh checks use sampled poses and sole points. Appearance between samples and during live collisions requires a browser playthrough.

With the seven named source BVHs extracted into `local/research/locomotion/`, run `python -I -S tools/lab/host_budget.py run asset-convert -- node tools/assets/retarget-accad.mjs --publish` to reproduce the sidecar. `--preview-mesh` also writes the local skinned geometry samples used for the pose sheets.

## Running hands and torso

The 0.5.5 player merged the middle, ring and little fingers into the wrist and used one retained joint per index finger and thumb. Its walk, run and sprint could swing a straight finger silhouette despite the converter's hand flexion. Restored source phalanges provide bend at the knuckles and interphalangeal joints. The converter uses the hand's anatomical frame to roll the palm towards the body and slightly down. The forearm carries part of that roll and the wrist follows the forearm through the swing. The sprint closes the fingers further. The waist and lumbar spine now share the forward lean with the chest. [Player mesh provenance](../../assets/source/russian-man.md) · [Running arm swing study](https://med.stanford.edu/content/dam/sm/ortho/documents/humanperformance/publications/Hamner2013.pdf)

| Sampled measurement | Walk | Run | Sprint |
| --- | ---: | ---: | ---: |
| 0.5.5 pelvis-to-neck lean, 96 samples | 1.02°–1.12° | 4.59°–5.60° | 6.22°–7.23° |
| Revised pelvis-to-neck lean, 49 samples | 1.49°–1.62° | 7.95°–9.34° | 10.21°–11.61° |
| Revised elbow flexion, 96 samples per side | 17.4°–29.1° | 51.8°–96.1° | 58.4°–102.9° |
| Revised fingertip reach along the palm from the knuckles, LOD0 | 78.4 mm | 58.9 mm | 28.3 mm |

The upward component of the palm normal was 0.08–0.14 through the 0.5.5 run and is now −0.58 to −0.08. The gait cycle times, distances, hip translations and leg and foot rotations match 0.5.5 exactly. The other eighteen clips, including squat, jump, stop, turns and the four seating sets, retain their packed keys. Direct comparison of 162 poses from these clips across the three LODs found a maximum deformed vertex displacement of 0.000079 mm. The fingertip measurement uses vertices skinned to the four distal phalanges on each hand. Tests cover palm and wrist orientation, elbow bend, torso pitch, fingertip reach, shoe and cuff geometry, seated poses and squat support at all three LODs. The updated sidecar is 466,199 bytes, SHA-256 `c985c4a23c9283ac8cb5eca077937b14c0f08ad9b202f97fd99c60771d64da9b`. [Rig and mesh regression](../../tests/routes/mature-anatomy.test.ts)

To regenerate the hand skin, run `python tools/assets/restore-player-fingers.py <original-glb> <0.5.5-mature-directory> <output-directory>` with NumPy and SciPy. Copy the three resulting LODs into the game asset directory before running the ACCAD retargeter. The original mesh is identified by SHA-256 in the asset passport. A direct comparison of all 25,000 deformed vertices in the two released rest poses found a maximum displacement of 0.000044 mm. [Skin reconstruction](../../tools/assets/restore-player-fingers.py)

The 0.5.5 client and the candidate at `959eba9` each passed the Chromium moving-gait scenario at Lenin Square. An ordinary save places the actor on paving, and held movement keys produce front, side and oblique angles with the normal chase camera. The candidate's measured speed immediately before capture ranged from 4.03 to 4.26 m/s for run and 7.30 to 7.40 m/s for sprint. The driver recorded three consecutive captures for each view, checked movement and facing around each capture and exercised braking and C squat/stand. The first retries exposed native speed variation and a sprint route leaving the paved apron. The final run uses a longer diagonal approach and records pre- and post-capture speed. All 217 unit tests and the candidate web build passed. [Chromium receipts and frames](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47475675793)

## Vehicle seats and airborne exit

The third-person player uses the same mature rig in the VAZ-2101, VAZ-2114, VAZ-21099 and Mi-2. The car renderer supplies its exact body matrix and the Mi-2 supplies the cabin root matrix, both in the metric model frame. Each cabin owns its pelvis, grip and pedal points. The seated animation supplies the spine and head pose, and inverse kinematics places the wrists and ankles using the character's original segment lengths. The supplied points refer to the centres of the palms and the front of the shoe soles. The traffic fleet reserves the controlled car's driver seat for the live player and retains its stock civilian driver instances for autonomous cars. [Player seat solver](../../packages/render/mature-vehicle-pose.ts) · [VAZ carrier](../../packages/render/zhiguli.ts) · [Mi-2 cabin](../../packages/render/mi2.ts)

An airborne exit preserves the inherited vehicle velocity and starts with a short blend from the pilot's folded legs and hands toward an asymmetrical release pose. A 0.66 s stage progressively opens the elbows and staggers the leg flexion. The transition can occur earlier if the capsule touches support. The native ragdoll uses the same composed skeleton orientations at creation. Its 13 physical bodies inherit the capsule point velocities and carry their existing joint limits and recovery path. Ordinary vehicle impacts, jumps and planted exits use the existing rules. A midair save retains the elapsed departure stage and door side. A native falling save reconstructs from its pelvis position and velocity. [Airborne pose](../../packages/simulation/bailout.ts) · [Physical seed](../../packages/simulation/human-ragdoll.ts) · [Checkpoint](../../packages/simulation/rigid-checkpoint.ts)

The seat and release regressions use the three published player meshes. They check all four cabins at three roll angles through ±60°, preservation of unscaled segment lengths, grip and pedal alignment, and exact agreement of the starting directions and velocity with the thirteen Rapier segments. The ordinary browser scenario loads an open parking approach and presses E on each owned VAZ, verifies the rendered model index, orbits both sides using the keyboard and drives with W. The flight section boards the Mi-2 from its ordinary door, views both sides, climbs, banks, and presses E. Near-frame telemetry and actual WebGL captures record the arms and knees during the release and the first physical fall. The scenario waits for grounded recovery and checks squat and stand with C. [Renderer and rig tests](../../tests/routes/mature-anatomy.test.ts) · [Ordinary input scenario](../../tools/lab/vehicle-motion-browser.cjs)

The exact combined review at `ebc2ca1` used the updated VAZ meshes and chassis profiles and the Mi-2 cabinet and flight dynamics. It confirmed VAZ model indices 0, 1 and 2 with the seated player through both window angles. The maximum visible arm spread measured 17.9° at 0.10 s, 48.2° at 0.38 s and 58.9° at 0.53 s after leaving the pilot seat. At the native sample 0.05 s after transfer, the knees were flexed by 17.8° and 57.6° with the actor 37.94 m above the reference datum. A separate city-session round trip restored a release saved at age 0.283 s and a native fall initialized from the 0.66 s pose, then recovered and squatted. The combined aircraft, player and native physics sample passed all 38 tests. [Hosted Chromium frames and telemetry](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47510214636)

## Character controllers

Jolt `CharacterVirtual` supports wall sliding, stairs, moving platforms and snap-to-floor through collision queries. Rapier's JavaScript controller supports slope thresholds, autostep and snapping against supplied colliders. Both require physical surface shapes and normals, including stair risers and ramps. The fixed-step player controller uses the city's footprint obstructions and shares the world-space relief query with the car. [Jolt character controller](https://jrouwe.github.io/JoltPhysicsDocs/5.5.0/index.html#character-controllers) · [Rapier JavaScript controller](https://www.rapier.rs/docs/user_guides/javascript/character_controller/) · [Vehicle port](car-dynamics.md)

At the memorial, the public apron is at world height 0.280 m. Its next two granite surfaces are at 0.500 and 0.630 m. The walker can climb individual risers up to 0.240 m. The sculpture pedestals, Opera columns and the recessed entrance wall remain solid. A jump keeps the takeoff elevation until the feet meet a new surface while descending. Grounded saves take their elevation from the map, and airborne saves retain the takeoff height, elapsed time and horizontal motion. [Surface and obstruction queries](../../packages/world/area.ts) · [Player motion](../../packages/simulation/walk.ts)

The renderer samples the skinned shoes against the shared elevation query at the memorial and Opera steps. The regression runs normal walking and jump input with the published skinned model. It checks the apron and terrace heights against the rendered monument, verifies that sampled sole vertices clear both during motion and resumes the jump from a portable save. [Sole contact](../../packages/render/sole-support.ts) · [Walking route tests](../../tests/routes/walking.test.ts)


## Standing, deep squat and rising

The squat is authored for the mature character. The opening shifts both feet to a wider, slightly turned-out stance. Two-bone leg solving holds the ankle targets while the pelvis descends and moves rearward. The torso leans forward and the elbows bend to balance the pose. The blended transition takes about 0.86 seconds and holds its final frame until the player presses C again. The same clip runs backward when standing up. The animation uses zero root travel and shares the existing shoe fitting on terrain and vehicle decks. [Retargeter](../../tools/assets/retarget-accad.mjs) · [Animation mixer](../../packages/render/mature-locomotion.ts)

The movement reference is the motion analysis by Endo, Miura and Sakamoto. Their test reported approximately 124 degrees of knee flexion and 23 to 26 degrees of ankle dorsiflexion at depth. The held pose follows the heels-down resting squat documented by Raichlen et al., with the thighs folding against the shins. After shifting rearward during descent, the hips move back toward the heels. At the bottom of the authored clip, the knees flex approximately 143 degrees and the forearms settle beside the knees. The game's timing and arm placement were authored for this character. The compact arm swing keeps the walk and run mechanically distinct, following Yegian et al.'s measurements of greater elbow flexion in running. [Deep-squat measurements](https://www.jstage.jst.go.jp/article/jpts/32/6/32_jpts-2020-010/_article) · [Resting squat observations and photographs](https://pmc.ncbi.nlm.nih.gov/articles/PMC7132251/) · [Walking and running elbow motion](https://pubmed.ncbi.nlm.nih.gov/31289110/)

The gait pass widens the ankle paths before solving the knees, dampens cadence through uneven translation, and aligns the forearm from the upper arm's pose. The wrist keeps a mostly medial orientation and follows the forearm. The head shares a portion of the chest lean so that the neck extends less during faster gaits.


The resting squat is checked against the convex hull of the skinned sole samples near the floor throughout descent, hold, and rise. The mass projection uses de Leva's male segment mass fractions and the avatar's joint positions. In the final LOD0 pose, the lower-spine marker is 2 mm ahead of the heel line in the sagittal view. Its placement is an estimate from the pelvis pivot because the rig has no coccyx joint. The projected centre of mass is approximately 15 cm ahead of the heel line, inside the support polygon. This checks the pose on a stationary, level support. [Segment mass parameters](https://pubmed.ncbi.nlm.nih.gov/8872282/)

## Sitting on furniture

The sit and rise clips use the hip-height, rearward displacement and trunk-flexion curves from Carnegie Mellon University's optical motion capture trial 14_31 (sit on stepstool, stand up). The retargeter takes seconds 1.21–3.04 for descent, 3.04–6.45 for seated idle and 6.61–7.82 for rising. Feet are solved at fixed support points for each seat height. Subtle upper-body motion and relaxed hand placement are adapted to the player rig. The original takes and processed BVH are available separately from the playable game. The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217. CMU permits copying, modification, redistribution and inclusion in products, with a restriction on direct resale of the motion data in any format. [CMU archive and terms](https://mocap.cs.cmu.edu/) · [FAQ](https://mocap.cs.cmu.edu/faqs.php) · [BVH preparation](https://huggingface.co/datasets/EntVista/metrixel-cmu-mocap-clean).

Rebuild the fitted clips with `node tools/assets/retarget-accad.mjs local/seating --seating --publish`. Place `14_31__sit-on-stepstool-stand-up__120fps.bvh` from the BVH source above at `local/seating/14_31.bvh` (SHA-256 `0a7563d0e30347c64ad966763f055d0be00a6661c84e9b569348664636669171`). The converter preserves existing locomotion keys, including the balanced street squat.
