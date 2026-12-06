# 0.5.8 station and frame pacing investigation

The owner reported about 9 FPS around the station and jerky vehicle presentation in the public 0.5.8 preview. The paired CI profiles use a 1024 × 613 SwiftShader view. They do not measure the owner's GPU. The original profile did not visit the station.

| Scene | Published 10bd397 median CPU ms/frame, paired 0.5.7 baseline → preview | Published 10bd397 median visible triangles, baseline → preview |
| --- | ---: | ---: |
| Lenin Square | 102.9 → 233.5 | 519,184 → 522,923 |
| Drive | 98.1 → 168.4 | 573,831 → 545,133 |
| Regional seam | 56.6 → 174.3 | 186,864 → 578,181 |

The 0.5.7 baseline ran six simulation ticks per slow software-rendered frame and the 0.5.8 preview ran twelve. The maximum per-frame catch-up interval increased from 0.1 to 0.2 seconds. Mean square simulation cost per executed tick rose from 14.42 to 15.74 ms on the paired AMD runner. The drive scene fell from 13.74 to 12.34 ms per executed tick. Scheduled-bus work at the regional seam rose from 3.28 to 7.39 ms per executed tick. The same regional seam in the 9fabf0b profile submitted 578,181 triangles, including 137,136 sleeper triangles in two draw calls. Those numbers distinguish per-frame catch-up exposure from the cost of each tick and from the geometry submitted to WebGL. [Published preview profile](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47630383457) · [9fabf0b profile](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47647283509)

## Narrow renderer change

Each dense 256 m railway sleeper tile now partitions its instances by fixed 64 m cells. Geometry, instance transforms, the detailed tile selection and all gameplay rail data stay the same. Sparse tiles preserve their single batch. The culling test assembles the old instance bounds from the same transforms, then compares visibility against a 56° perspective frustum.

| Camera | Old submitted sleeper instances | New submitted sleeper instances | Sleeper triangles avoided |
| --- | ---: | ---: | ---: |
| Station square, toward the main portal | 0 | 0 | 0 |
| Glavny platform, toward the throat | 11,485 | 3,541 | 95,328 |
| Regional seam, existing profile heading | 11,428 | 825 | 127,236 |

Each avoided instance is a 12-triangle box. These are deterministic scene culling counts. The software A/B profile now includes matched regular saves at the station square and platform and can measure the trade-off against more draw calls. The square camera excludes the sleepers already, so the change alone does not address that camera's simulation, shadows, terrain or presentation costs.
