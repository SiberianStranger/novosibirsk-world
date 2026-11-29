# Startup delivery for the north and south corridors

The game needs collision geometry before applying a portable save, including one saved in a distant cell or inside a passenger activity. Ambient traffic and the atlas also use the whole connected district. Directional background loading of geometry would require a new cell lifecycle that initializes meshes and colliders together, prefetches at vehicle speed and handles saves on either side of a seam. The current client keeps the validated district load transactional and limits its queue to four requests in flight.

The optimized packages store each feature record once per package. Logical cells refer to those records by index. The reader resolves the references and checks each restored cell's geometry, counts and portals before opening the city. The original individual-file cells retain their URLs. The reader also supports the earlier package schema.

The game fetches the numeric road segments needed for surface grip alongside the geometry. The full directed graph stays available for route QA and the derived-data distribution, and the game does not fetch it at startup. Both new resources bind their source digest to the public map manifest.

| Revision | Logical cells | Startup requests | Original JSON | Compact JSON | Original gzip estimate | Compact gzip estimate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| South, `7ebefd3` | 178 | 62 | 8,937,581 B | 4,102,916 B | 1,647,960 B | 955,018 B |
| North, `46bc826` | 241 | 64 | 12,377,500 B | 5,421,220 B | 2,230,446 B | 1,236,187 B |

Each total includes the manifest, distinct cell files and the road file used during startup. The gzip columns sum the measured size of each JSON file compressed individually at level 6. These figures estimate transfer size and do not measure network timing or browser start-up latency. A file-backed run of the actual TypeScript loader loaded both original and compact revisions. The runtime road file contained 7,034 segments in the south revision and 10,031 in the north revision. Each compact variant produced the same digest for its decoded logical cells and retained the exact full road graph.

For an earlier staged world, build the same compact payload in a separate directory.

```powershell
python -B tools/geo/p2_delivery.py --world local/research/p2/river-candidate --output local/research/p2/river-compact
```

The final client built with TypeScript and Vite. Identical client assets were checked with the two compact data versions and their CI inventories, containing 102 files for the south and 104 for the north. The current north fixtures passed all 39 fixed-step tests. GPU-rendered startup timing remains pending.
