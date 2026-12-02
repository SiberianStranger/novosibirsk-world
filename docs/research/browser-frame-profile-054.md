# Browser frame profile for 0.5.4

The paired run used Chromium with SwiftShader at 1024 × 613 on the same hosted runner for both builds. The baseline uses the instrumentation-only revision `7915bc8`. The candidate is `cfe1be30ab02b161657865de2b734ed8c83ef47d`. The frame interval comes from the browser frame trace. JavaScript time measures application work. [Paired capture](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46984897826).

| Scene | Median frame interval, ms | Mean JavaScript, ms | Median triangles | Median draw calls |
| --- | ---: | ---: | ---: | ---: |
| Lenin Square | 733.3 → 633.4 | 96.20 → 93.05 | 978,300 → 406,362 | 188 → 419 |
| Atlas open | 733.3 → 633.3 | 112.14 → 121.94 | 978,300 → 408,134 | 188 → 419 |
| Memorial | 783.2 → 666.6 | 132.09 → 111.07 | 977,680 → 372,060 | 149 → 357 |
| Driving | 766.6 → 666.7 | 96.28 → 107.42 | 963,809 → 431,351 | 537 → 826 |
| Bus passenger | 766.6 → 650.0 | 88.93 → 100.61 | 950,655 → 372,697 | 160 → 419 |
| Regional seam | 283.3 → 250.0 | 75.29 → 66.85 | 299,528 → 148,738 | 36 → 30 |
| Kalinina Square | 516.7 → 416.6 | 65.76 → 90.94 | 834,245 → 193,471 | 49 → 236 |

The candidate submits much less geometry while splitting it across more draws. The software frame interval improved in all seven measured scenes. JavaScript work increased in the bus, driving, atlas and northern scenes. At Kalinina the resident simulation reported six managed rigs, a settled median update of 0.2 ms and a 63.7 ms peak during the initial path planning. Hardware FPS on the owner's browser remains unmeasured.
