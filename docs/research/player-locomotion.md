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

`Male1_A1_Stand`, frames 45–109, calibrates the capture skeleton's ankle-to-toe pitch. The packaged `people/mature/locomotion.json` is 98,217 bytes. Its SHA-256 is `cf85353ab814b8c1ecd3dcf92d1cd1dd995e8382a6200dadffcbf80dcbc1329f`. The original GLB idle can still play if a cached legacy sidecar has no authored idle. [In-game credits](../../apps/web/public/people/mature/CREDITS.txt)

The converter targets 6 mm of sole clearance during support. Head pitch is relative to the actor's bind pose, shoe yaw uses the ankle-to-toe axis relative to forward, and arm swing uses the upper arm projected into the character's sagittal plane. The hands use a palm frame oriented inward. The existing finger and thumb groups flex independently, and the rig uses the same flexion for fingers that share a joint. Local pose sheets use the deformed LOD2 mesh and original atlas. The unit test checks the packaged tracks, the standing weight shift, finger curl, outward shoe yaw, sole height, paused airborne pose and landing. [Rig test](../../tests/routes/walking.test.ts)

| Measurement from 40 samples per clip | 0.3.0 sidecar | Refined sidecar |
| --- | --- | --- |
| Walking head pitch | 23.2°–31.8° down | 1.7°–1.9° down |
| Walking left and right upper-arm swing | Left −14.4° to +18.6°, right −18.8° to −2.1° | Both −19.9° to +19.1° |
| Walking shoe yaw | Left −10.5° to +55.3°, right +0.3° to +58.1° | Left +4.4° to +9.8°, right −9.8° to −4.4° (outward on both sides) |
| Running elbow flexion | Left 32.7°–82.7°, right 56.2°–88.8° | Both 63.4°–84.0° |
| Idle hip movement across the stance | 0 mm | 74 mm side to side over 6.4 s |

The maximum forefoot displacement after restoring travel was 3.7 mm across 29 low-speed walk frame pairs, 32.7 mm across five run pairs, and 30.3 mm across five sprint pairs. Faster contacts still need work. The decoded LOD2 sprint clipped the reference floor by up to 6 mm between keyed poses. Those measurements use the local flat floor. The phase blend, changing terrain and in-game camera require a separate play check.

With the seven named source BVHs extracted into `local/research/locomotion/`, run `python -I -S tools/lab/host_budget.py run asset-convert -- node tools/assets/retarget-accad.mjs --publish` to reproduce the sidecar. `--preview-mesh` also writes the local skinned geometry samples used for the pose sheets.

## Character controllers

Jolt `CharacterVirtual` supports wall sliding, stairs, moving platforms and snap-to-floor through collision queries. Rapier's JavaScript controller supports slope thresholds, autostep and snapping against supplied colliders. Both require physical surface shapes and normals, including stair risers and ramps. The fixed-step player controller uses the city's footprint obstructions and shares the world-space relief query with the car. [Jolt character controller](https://jrouwe.github.io/JoltPhysicsDocs/5.5.0/index.html#character-controllers) · [Rapier JavaScript controller](https://www.rapier.rs/docs/user_guides/javascript/character_controller/) · [Vehicle port](car-dynamics.md)

At the memorial, the public apron is at world height 0.280 m. Its next two granite surfaces are at 0.500 and 0.630 m. The walker can climb individual risers up to 0.240 m. The sculpture pedestals, Opera columns and the recessed entrance wall remain solid. A jump keeps the takeoff elevation until the feet meet a new surface while descending. Grounded saves take their elevation from the map, and airborne saves retain the takeoff height, elapsed time and horizontal motion. [Surface and obstruction queries](../../packages/world/area.ts) · [Player motion](../../packages/simulation/walk.ts)

The renderer samples the skinned shoes against the shared elevation query at the memorial and Opera steps. The regression runs normal walking and jump input with the published skinned model. It checks the apron and terrace heights against the rendered monument, verifies that sampled sole vertices clear both during motion and resumes the jump from a portable save. [Sole contact](../../packages/render/sole-support.ts) · [Walking route tests](../../tests/routes/walking.test.ts)
