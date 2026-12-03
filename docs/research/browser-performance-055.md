# Browser performance after 0.5.4

The owner reported worse browser performance on the published 0.5.4. The comparison baseline is the public game source `cfe1be30ab02b161657865de2b734ed8c83ef47d`. The development branch starts at `cca3f07`, whose game runtime matches the tag. Paired tests use one hosted Chromium runner at 1024 × 613 with SwiftShader and normal player input. The software results help isolate costs. The Intel Graphics adapter reported by the owner still needs an actual browser timing capture. [Published release profile](browser-frame-profile-054.md)

## What the measurements showed

- The published square draw census attributed 235 calls to generic buildings and ground meshes. The driving census attributed 259 to those meshes and 323 to bus bodies, passenger entrances, driver meshes and steering wheels. These are individual census frames, so the relative contribution changes with the camera and active vehicles. [Published draw census](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46984897826)
- The 1024 m static-batch trial reduced square calls from 419 to 308 but raised submitted triangles from 406,362 to 497,346. Median software graphics time rose from 943.65 to 982.36 ms. Driving showed the same trade-off. All three geometry screenshots matched. The branch restored the 512 m partition. [Static-batch trial](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47004243457)
- The initial resident path workloads repeatedly asked `StreetMap.ground` for the same area. Its spatial index now tests only nearby road and path segments. The strict edge condition, layer eligibility, path inclusion and surface precedence are preserved. Two 512-point local scans matched the legacy answers for every point. Medians from three repeats were 9.14 → 2.37 seconds on the plaza grid and 7.81 → 1.95 seconds on the Kalinina grid. These figures measure repeated geometry queries in Node.js and include contention on the development laptop. They do not measure complete browser frames. The final implementation also rejects hardscape and green surfaces by their bounds before testing polygon membership.
- A public-network 12-second native traffic test on the plaza found vehicle clearance work in the CPU stack. A conservative bounding test now skips polygon edges too far away before using the existing exact distance check. The baseline and revised traffic output files are byte-identical with SHA-256 `2a43f7a3e52c5e162bbfcd5909c6e1d740377cb5aea566d895371e9cb27661fa`. Inclusive Node.js CPU sampling time under `busSpaceOpen` fell from 3.12 to 1.98 seconds across the complete invocation. The road and bus AI continues to use the same navigability tests and order.
- Matching materials within each moving bus door leaf, the driver door and the steering wheel now batch together. The individual groups retain their transform pivots and geometry. The local bus-model census fell from 41 to 33 meshes while retaining 3,056 triangles. Passenger door meshes fell from 10 to six, driver door meshes from six to four and steering wheel meshes from four to two. Tests covered the real Route 8 doorway, bus handover and the stock civilian driver's hands on the wheel.

## Final paired candidate

The comparison of `cfe1be3` and `bcc4269` used one AMD EPYC 7763 runner with four logical processors exposed to Chrome 158. Both builds used the 1024 × 613 WebGL buffer and the same keyboard and save-import route. Three fixed-camera PNGs matched byte for byte. [Final browser run and raw JSON](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47005915756)

| Scene | Captured frames | Mean draw calls | Mean triangles | Mean JavaScript ms | Median software frame interval ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Lenin Square | 24 → 28 | 419 → 403 | 406,362 → 406,362 | 142.78 → 131.88 | 966.6 → 883.3 |
| Atlas | 26 → 26 | 419 → 403 | 406,362 → 406,612 | 149.06 → 133.87 | 916.6 → 883.3 |
| Memorial approach | 26 → 25 | 358 → 350 | 372,127 → 372,137 | 182.56 → 210.34 | 933.3 → 933.3 |
| Driving | 25 → 26 | 825 → 773 | 437,823 → 437,656 | 158.56 → 132.09 | 933.3 → 933.3 |
| Bus passenger | 24 → 24 | 423 → 407 | 376,937 → 376,937 | 118.87 → 101.86 | 966.7 → 983.2 |
| Berdsk regional seam | 67 → 67 | 30 → 30 | 148,738 → 148,738 | 105.98 → 101.44 | 350.0 → 350.0 |
| Kalinina sidewalk | 42 → 42 | 232 → 224 | 192,240 → 192,240 | 134.26 → 109.27 | 566.5 → 566.6 |

Resident simulation including initial path planning at Kalinina went from 79.4 to 1.0 ms p95 and from 81.5 to 1.5 ms maximum. The driving run dropped from 35.6 to 0.5 ms p95 and from 50.7 to 1.2 ms maximum. Both builds drew six managed residents at the end of the Kalinina sample. An earlier comparison of the same map-query changes also recorded the resident reduction. [Earlier paired CPU check](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47005472107)

Scheduled bus simulation fell from 5.99 to 4.73 ms per game tick at the square, 4.96 to 3.93 inside the bus, and 4.91 to 3.83 at Kalinina. The native solver cost and road-traffic cost varied. The memorial sample spent 14.83 → 17.83 ms per game tick in road traffic, with the same 21 active buses at the ending snapshot. A single sample per route leaves the cause of that higher road cost open. The square and driving p95 JavaScript times also rose despite lower means.

The geometry and state comparisons support deploying the smaller clearance and rendering costs for further testing. The software frame intervals remain mostly graphics-bound and illustrate why the CPU gains should not be interpreted as an owner FPS result. Protected hardware launch was unavailable on the development laptop, with 2,205 MiB available physical memory and 5,620 MiB commit headroom at the admission check.

