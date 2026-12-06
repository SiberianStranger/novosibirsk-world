# Character motion and impact recovery

The 0.5.7 report showed a character folded at the side of one car with a second car approaching. The previous recovery could discard the ragdoll after a timeout and enable a tilted walking capsule before checking the occupied space. It also supplied bone directions to the renderer, which left each segment's axial rotation undetermined.

## Joint coordinates

The local anatomical frame uses X for pitch, Y for twist, and Z for lateral spread. The hip, shoulder, neck and spine use three limited Rapier revolute joints at one anchor. Their two internal bodies have inertia and no colliders. Two additional distance constraints between the pelvis and chest carry high forward and backward bending loads directly. Their lengths enclose the full authored lumbar angle envelope. Thirteen visible segments carry aligned capsule or foot colliders. The complete rig weighs 78 kg including its internal bodies. The solver suppresses contacts between directly connected skin segments. The remaining segments retain mutual contacts and collide with the street and vehicles.

| Joint | Pitch | Twist | Lateral spread |
| --- | ---: | ---: | ---: |
| Lower back | −24° to 43° | ±22° | ±21° |
| Neck | −36° to 45° | ±53° | ±28° |
| Shoulder | −142° to 43° | −42° to 48° | −16° to 115° |
| Elbow | −144° to 2° | Locked | Locked |
| Hip | −118° to 18° | −29° to 34° | −18° to 41° |
| Knee | −2° to 138° | Locked | Locked |
| Ankle | −29° to 42° | Locked | Locked |

Angles are relative to the rig's neutral pose. The right shoulder and hip mirror the lateral and twist axes. The CDC study's male 20–44 group measured mean elbow flexion of 144.6° and knee flexion of 137.7°. Its mean hip flexion and extension were 130.4° and 17.4°. Gill et al. measured active shoulder motion in 2,404 adults. Mean flexion across the population groups was approximately 157–162°, abduction 148–152°, and external rotation 55–61°. The limits above approximate a clothed body with one upper-arm segment, a rigid foot and a reduced spine. Coupled ranges, forearm pronation, shoulder blade motion, and the other torso limits are game-model approximations. [CDC reference values](https://archive.cdc.gov/www_cdc_gov/ncbddd/jointrom/index_1704899060.html) · [Gill et al., 2020](https://link.springer.com/article/10.1186/s12891-020-03665-9)

## Motion and state ownership

| Stage | Physics | Pose provider |
| --- | --- | --- |
| Gait and seat | Upright player capsule or vehicle | Existing clips and seat fit |
| Release | Capsule and inherited velocity | Door-side pose layered over the last fitted seat pose |
| Freefall | Capsule, gravity, bounded drag and lateral acceleration | Filtered pitch and bank from movement input |
| Impact | Articulated body with CCD and per-joint limits | Full world-space rotation of each anatomical segment |
| Confined recovery | Articulated body and a reachable floor probe | Alternating limb support and a bounded pull toward a clear point |
| Ground recovery | Articulated body with motor targets | Prone or supine brace, tuck and extension |
| Standing | Capsule re-enabled at clear support | Locomotion mixer resumes |

The player gets the same anatomical pose at the initial physical step that the renderer used immediately before contact. Native cockpit exit starts at the release point supplied by the vehicle, including its linear velocity at that point. The release clock clamps at the end of the initial animation while the body orientation remains steerable through the rest of the fall from an aircraft.

To extend the system, add a pose provider that returns relative pitch, twist and spread targets. The same limits clamp procedural pose inputs and use native limits during dynamics. Update the movement phase in the simulation and pass full world orientations through the existing skinned-pose adapter. The civilian and mature models retain their own neutral bind axes and visual proportions.

Recovery searches fixed support beneath or beside the articulated body. It checks a wider footprint for the load-bearing limbs before it starts. A new blocker can interrupt the raise. The final swap checks the smaller standing capsule again. A shallow ramp or a moving car ahead of a confined body can delay the maneuver. The recovery motor supplies forces and torques in the same world as cars, the ground and walls.

An optional portable walker payload stores 12 finite, near-unit joint rotations with the existing body position, orientation and velocity. Restoring a downed body constructs the exact parent anchors from those rotations and rechecks support before rising. The reconstruction uses the saved pelvis velocity field for the whole body. Individual limb velocities and contact solver state are transient. Older saves still load without a joint payload.

Up to four nearby street NPCs enter the same world when the predicted vehicle corridor overlaps them. A physical contact event triggers the fall. The walking route and transit plan keep their existing IDs and pause while the native body owns their pose. Once physical control releases, the route resumes from the current world position. Distant and scheduled vehicle-occupant characters use the existing procedural simulation.

## Verification

At 120 Hz the standard sedan hit recovered in 3.14 s. Peak temporary overshoot was 0.176 rad at the shoulder and anchor drift was 15.3 mm. It exercised 2.199 rad knee and 2.393 rad elbow bend.

The squeeze between stopped sedans recovered in 9.69 s. With a second sedan advancing 0.98 m it recovered in 6.48 s. An interrupted rise first moves the character to a fresh position with more clearance, and the next rise applies horizontal force toward that starting point to keep support under the body. The capsule stayed disabled for all 294 and 352 samples in the central gap respectively. The largest horizontal pelvis movement was 13.1 mm per fixed step.

A mirrored air input test produced opposite lateral and fore-aft acceleration. The road release retained more than 53 m/s of a 55.5 m/s seed after one simulated second in air. The NPC test admitted four of eight candidates, recovered the struck person under the same ID and removed its native body. The save round trip recreated the pelvis position and each link direction from JSON.

Four seeded articulated releases struck a wall at 30, 80, 120, and 200 km/h of initial forward speed. The pelvis remained on the near side of the wall and all four cases returned to standing by the six-second mark. Anchor drift peaked at 52 mm in the 200 km/h case. At 30 km/h the relative pelvis-to-torso pitch exceeded its bound by 0.665 rad before the redundant stops and by 0.082 rad with them. This is a measurement around the anatomical joint's neutral frame. Across 30, 80, and 120 km/h the largest excursion over any bound was 0.255 rad, and excursions over 0.24 rad lasted at most two fixed steps. At 200 km/h axial lumbar rotation formerly reached −45.4° against an authored −22° bound. The supplementary lateral tethers reduced the measured extremum to −29.8° (0.137 rad over the bound). They engage beyond the primary joint limit on transfers starting at 19 m/s or greater. The largest remaining excess at 200 km/h was at the left upper arm, 0.416 rad, with a peak interval of 10 steps above 0.24 rad across all joints. The lumbar pitch excess was below 0.141 rad at every speed.

Run the source tests with `npm test`. The normal-client `aircraft` and `vehicle-motion` scenarios are driven by keyboard. The latter records the cockpit release, native impact, poses during the rise and return to gait when `NSK_BROWSER_CAPTURES` is configured. Set `NSK_CHARACTER_ONLY=1` to start the same input sequence from an ordinary airborne aircraft save. Note which build, browser and input sequence produced any captured evidence.

The hosted browser check of the combined character and vehicle branches passed both the ordinary city replay and the native driving yard on commit `a30df2865ce7b367d2570ca061d28ade235027d3`. In the city replay, E released the seated player from the moving Mi-2 and W changed the pose while airborne. The receipt includes exit samples at 0.10, 0.30 and 0.60 s, a native impact frame, three rise poses and a frame back in gait. The last input check could squat and stand again. The yard used steering input to enter the live car's path and recorded falling, rising and standing. Its camera partially occludes the character during impact and early recovery. [Hosted city and yard captures](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47558009080)

The lumbar-stop follow-up passed the full city replay, short city replay and yard on hosted commit `250af8c111413e68b635f6f1f8bbeeb8e67649c8`. The full replay reached the helicopter from the street using normal keys, released the character at about 40 m and captured impact, three poses during the rise and the final upright pose. The short replay provides a side view of hand placement. The yard still has a partially obstructed initial impact view. [Follow-up browser checks and frames](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47578560256)
