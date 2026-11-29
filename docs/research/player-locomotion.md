# Player locomotion from motion capture

The player uses Open Motion Project male 1 recordings from the Advanced Computing Center for the Arts and Design (ACCAD) at The Ohio State University. ACCAD describes the BVH files as skeletons driven by the original motion-capture C3D data. The project is distributed under Creative Commons Attribution 3.0 Unported. The source ZIP, `Male1_bvh.zip`, is 3,283,636 bytes with SHA-256 `1cd26aeac2ee7f20e3c0fe5082e633201bb136a714ae8f684a4f34c4421f4627`. [ACCAD source and license](https://accad.ohio-state.edu/research/motion-lab/mocap-system-and-data) · [Original take list](https://accad.ohio-state.edu/sites/accad.osu.edu/files/ACCAD_mocap_Data_Male_1.pdf) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)

| Candidate | Evidence and use |
| --- | --- |
| ACCAD Open Motion Project | A single performer and one small source archive cover steady gaits, left and right turns, deceleration and a running jump. The attribution license covers the retargeted clips included with the game. [Source](https://accad.ohio-state.edu/research/motion-lab/mocap-system-and-data) |
| 100STYLE | 60 fps Xsens capture, with walking, running and transition recordings in different styles. The author publishes individual BVHs under CC BY 4.0. The standing-to-jump and landing material needed for this pass comes from ACCAD. [Dataset and license](https://www.ianxmason.com/100style/) |
| Quaternius Universal Animation Library | CC0 universal-rig game animations, with versions authored for in-place playback and with root motion. Use the library's own descriptions of these as game animations when recording provenance. [Source](https://quaternius.com/packs/universalanimationlibrary.html) |
| CMU Graphics Lab | An optical motion capture archive. Its terms permit modification and redistribution and describe a separate restriction on directly reselling the motion data. ACCAD's single CC BY archive had the required takes and a consistent rig for this pass. [CMU usage terms](https://mocap.cs.cmu.edu/faqs.php) |

## Takes and adaptation

The conversion uses the captured positions of shoulders, elbows, hands, knees and feet. It reconstructs the matching joint rotations on the frozen GLB rig, uses a standing take to align foot pitch, brings the skinned soles to the floor during support and removes world translation. Looping playback advances by the distance the game actually moves. The player simulation controls speed, yaw and the jump arc, while the captured rotation and body pose supply the movement in the render. [Conversion tool](../../tools/assets/retarget-accad.mjs) · [Runtime](../../packages/render/mature-locomotion.ts)

| Playback | Original take and frame range, zero-based | Adaptation |
| --- | --- | --- |
| Walk | `Male1_B3_Walk`, 49–83 | Closed cycle, 1.299 m stride distance over 1.133 s at source cadence |
| Run | `Male1_C03_Run`, 18–39 | Closed cycle, 3.024 m stride distance over 0.700 s at source cadence |
| Sprint | `Male1_C03_Run`, 18–39 | Same captured run with 18% longer forward stride and a small additional spine lean |
| Jump and landing | `Male1_C20_Run2Jump2Walk`, 30–54 | Landing at frame 47 becomes the game's 0.72 s touchdown, followed by 0.18 s of recovery |
| Stop | `Male1_C02_RunToStand`, 57–80 | Blend the captured last steps and recovery when the player slows below walking pace |
| Turns | `Male1_B10_WalkTurnLeft45`, 119–146 and `Male1_B13_WalkTurnRight45`, 107–134 | Normalize each sample to its travel heading and blend the captured left or right pose at a sharp change of direction |

`Male1_A1_Stand`, frames 45–109, calibrates the capture skeleton's ankle-to-toe pitch. The package uses the original game idle at rest. The published `people/mature/locomotion.json` contains retargeted, quantized joint tracks rather than the full source bundle. Its size is 65,396 bytes and its SHA-256 is `6ad78c217cbc1977a404c46929c1d57032e7ebe3a6e96fd82d774a02a0c1d873`. [In-game credits](../../apps/web/public/people/mature/CREDITS.txt)

The converter checked the deformed LOD2 shoes on each sampled source frame. It targeted 6 mm of floor clearance during support. For frame pairs selected by low horizontal toe displacement in the source, the largest unquantized forefoot movement after adding back the loop's travel was 26.3 mm for walk (32 pairs), 16.6 mm for run (4 pairs) and 19.2 mm for sprint (4 pairs). The measurements cover the selected frame pairs before loop closure. Local pose sheets of the transferred mesh are stored in `local/screenshots/locomotion/`. The unit test checks the packaged tracks on the actual GLB skeleton, walking sole height, a paused airborne pose and return to ground after landing. [Rig test](../../tests/routes/walking.test.ts)

With the seven named source BVHs extracted into `local/research/locomotion/`, run `python -I -S tools/lab/host_budget.py run asset-convert -- node tools/assets/retarget-accad.mjs --publish` to reproduce the sidecar. `--preview-mesh` also writes the local skinned geometry samples used for the pose sheets.

## Character controllers

Jolt `CharacterVirtual` supports wall sliding, stairs, moving platforms and snap-to-floor through collision queries. Rapier's JavaScript controller supports slope thresholds, autostep and snapping against supplied colliders. Both require physical surface shapes and normals, including stair risers and ramps. The current city has footprint obstruction tests and an approximate elevation surface. The fixed-step player controller remains the source of the travelled distance for this build. Tests already cover three actual plaza routes, wall and memorial boundaries, sprint recovery and saved airborne momentum. The project uses a separate TypeScript adaptation of Jolt for car dynamics. [Jolt character controller](https://jrouwe.github.io/JoltPhysicsDocs/5.5.0/index.html#character-controllers) · [Rapier JavaScript controller](https://www.rapier.rs/docs/user_guides/javascript/character_controller/) · [Vehicle port](car-dynamics.md)
