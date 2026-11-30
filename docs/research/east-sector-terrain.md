# Eastern Novosibirsk Oblast elevation

## Source coverage and datum

The eastern edition uses the confirmed 18,222 regional geometry addresses, including the metropolitan area and the upstream link to Kamen-na-Obi. The mask covers 74,091.918 km². Its envelope is 80.2007691–85.1159568° E and 53.4943074–56.5507245° N. The west cut follows the approved Kargat meridian. Coverage, origin and tile membership come from the versioned eastern geometry mask. [Elevation source plan](../../data/terrain/east-source-plan.json).

The enclosing degree rectangle required up to 24 COGs. Inverse project each actual tile's four corners and centre, then add a 0.002° halo for source interpolation. The resulting coverage needs 19 COGs and 559,330,972 source bytes. Eight of those are existing metropolitan inputs. HTTP preflight pinned the size and ETag of the eleven new COGs at 324,767,609 bytes. The transfer completed with independent SHA-256 records and a 2 GB input limit. The downloader keeps the new raw files in `local/east-terrain/raw` and points directly to the eight existing COGs. [AWS Copernicus dataset](https://registry.opendata.aws/copernicus-dem/) · [Metropolitan source checks](region-elevation.md).

Use the game's EPSG:32644 planar coordinates, EGM2008 heights and origin E=622720, N=6099712, H=0. The east edge extends into adjacent UTM zone 45 in geographic terms and remains in the shared zone 44 grid. Numerically comparing short north–south grid measurements to WGS 84 meridional distances at seven locations gave differences between −0.400 and +0.515 m per kilometre. At the Novosibirsk centre it was −0.215 m/km. Keep geodesic and planar measurements distinct when testing long routes. [World projection](../spec/02-geodata.md) · [PROJ UTM operations](https://proj.org/en/stable/operations/projections/utm.html).

Copernicus GLO-30 is a surface model. At these latitudes its native spacing is about 26–28 m east–west and 31 m north–south. An 8 m urban grid subdivides the baseline surface into smaller triangles with centimetre height encoding. It adds no new independent ground measurements. The regional ground error, roofs, canopy, water editing and epoch limits documented for the source still apply. Keep road grades, structure decks, water levels and survey breaklines as separately sourced layers. [Copernicus product and licence](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM) · [Local controls](region-elevation.md#local-controls-and-acceptance).

## Adaptive height packs

Use one canonical 32 m projected sampling grid with the north-west to south-east diagonal for its triangles. Classify urban tiles at 8 m where the selected geometry profile calls for the denser surface. For the rest, the geometry profile gives the maximum candidate spacing. Test 128 m and 64 m by comparing their reconstructed triangles with the 32 m nodes. Use the coarsest candidate whose tile-level 95th-percentile absolute difference is at most 1 m and maximum absolute difference is at most 3 m. These are development limits on reduction error relative to the sampled DSM. A 32 m retained tile has no tier-reduction error at its stored nodes.

Thirteen real metropolitan and upstream anchor patches selected 32 m under this criterion. For example, the Novosibirsk centre had 2.51 m P95 and 9.21 m maximum at 64 m. Koltsovo reached 3.86 and 10.80 m. Kamen-na-Obi reached 2.18 and 8.38 m. Every one of the 13 retained each canonical node exactly after subdivision to 8 m. The local `metro-anchor-resampling-preview.json` stores measurements also for the 128 m candidates. The preview is biased toward settlements and river edges, so it does not give the sector-wide tier mix.

A separate source-to-pack pilot exercised 24 cells around Novosibirsk, Kargat, Toguchin, Bolotnoye, western fields and a Salair slope. It encoded three preview cells at 8 m, twenty at 32 m and one at 128 m. The latter lies in the Kargat cluster and measured 0.7545 m P95 and 2.675 m maximum against the 32 m grid. The pilot contained 415,877 compressed bytes and verified all 24 expected seams, including 8/128 and 8/32 m transitions. The guarded job peaked at 62.9 MiB commit. Pilot artifacts are in `local/east-terrain/pilot-packs`.

The packer uses groups of 8 × 8 adjacent 2,048 m tiles. Each tile carries an independently gzipped uint16 member with a byte range, spacing and hash in a small pack index. Raw node arrays are row-major with columns east and rows south and use centimetres above EGM2008. The reader checks each pack/index checksum, every tile's count and offsets, NoData and exact coverage against the geometry addresses. Packs can be reopened and verified independently after a partial build.

For mixed-tier adjacency, both tiles use the coarser active spacing on their shared boundary. Keep the common sample sequence and stitch the finer first strip to it using a deterministic edge fan. This removes T-junction height differences while preserving fine interior triangles. A controller crossing a tile border uses that same surface profile. The package verifier compares the shared sample sequences numerically at all adjacencies. The client mesh, collision and streaming code must implement the same triangulation and stitch before terrain is enabled. [Existing runtime coordinate contract](../spec/03-runtime.md).

## Memory and disk sizing

| Grid spacing | Nodes per 2,048 m tile | Raw height bytes per tile | Raw bytes if used on all 18,222 tiles |
| --- | ---: | ---: | ---: |
| 8 m | 257 × 257 | 132,098 | 2,407,089,756 |
| 32 m | 65 × 65 | 8,450 | 153,975,900 |
| 64 m | 33 × 33 | 2,178 | 39,687,516 |
| 128 m | 17 × 17 | 578 | 10,532,316 |

The geometry compiler supplied a profile for every address with 551 requested at 8 m, 793 at 32 m, 7,926 at 64 m and 8,952 at 128 m. The packer independently checked the address set. Before measured-error refinement this mix would occupy 101,923,932 raw height bytes. Refining every sparse tile to 32 m would raise the raw ceiling to 222,105,948 bytes. The verified profile checksum is `acd77713a6d4da8815ed0af65592db871d639a2a6178364791d67bd92f008810`.

The typed height buffer and the rendered mesh have different budgets. For positions and normals in float32 and a simple indexed triangle grid, an 8 m tile needs 3,158,040 bytes of mesh arrays. Its 66,049 vertices require 32-bit indices for this grid representation. The 32 m equivalent needs 150,552 bytes with 16-bit indices. Nine resident tiles would use 28.42 MB or 1.35 MB respectively before UVs, colour, buffers duplicated between CPU and GPU, collision, structures, foliage or imagery. Stream only the active window and decode selected tiles from their pack. Measure the final active-set plus geometry on both clients before selecting a device quality default.

The 551 proposed dense tiles account for 72.79 MB of the raw height samples. Instantiating all 551 as full indexed meshes at once would require 1.74 GB solely for the stated mesh arrays. That is a calculated full-residency case. Actual memory depends on the runtime's active tile window and its retained representations.

## Completed eastern package

The final profiled build encoded 18,222 terrain tiles in 330 packs with zero NoData. An independent address comparison read the final eastern geometry catalogue, all 326 new geometry index pages and the matching inherited metropolitan manifest. Their union contains 17,281 eastern geometry addresses and 1,300 metropolitan addresses with 359 overlaps. Every one of the 18,222 unique geometry addresses is present in the terrain, with the same origin and requested spacing profile. The checker independently counted 35,959 adjacencies and the binary verifier found identical shared profiles at all of them, including 1,117 boundaries at 8/32 m, 28 at 8/64 m and 10 at 8/128 m.

| Stored spacing | Tiles | Raw height bytes | Gzip payload bytes | Worst tile P95 relative to DSM32 | Maximum relative to DSM32 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 8 m | 551 | 72,785,998 | 49,775,373 | 0 m at the canonical nodes | 0 m at the canonical nodes |
| 32 m | 16,038 | 135,521,100 | 106,370,684 | 0 m | 0 m |
| 64 m | 628 | 1,367,784 | 970,167 | 1.000 m | 3.000 m |
| 128 m | 1,005 | 580,890 | 381,372 | 0.997 m | 3.000 m |
| Total | 18,222 | 210,255,772 | 157,497,596 | | |

The conservative error rule retained 32 m for 7,686 tiles requested at 64 m and 7,559 requested at 128 m. Another 388 of the 128 m requests qualified at 64 m. The encoded 8 m samples preserve the 32 m nodes. Their centimetre encoding adds at most 0.005 m of rounding at the interpolated nodes. The measured residuals describe the DSM samples and the selected interpolation. They do not measure errors against independent ground control.

The delivered data total 163,995,615 bytes including indexes and root manifest. The largest binary pack is 4,638,835 bytes. The complete profiled pass with cached compatible groups ran from 07:01:23 to 07:03:47 local time with a peak of 95.3 MiB commit under the 128 MiB workstation limit. The encoded range is 14.45–517.22 m EGM2008. At the minimum near 83.588301° E, 54.567344° N, a direct bilinear query in the source returned 14.11 m and surrounding native values ranged from 13.83 to 44.81 m. This confirms that the low area exists in the source raster. Its physical ground elevations still require independent control.

The final manifest SHA-256 is `9817cb4053969955f9553abd8ecea5c4c282de171b06417e2a346ca417603dea`. The source-to-pack check, geometry address comparison and minimum source check are under `local/east-terrain/height-packs`. This is the separate eastern height data edition for the runtime integration described above.

The overlap check independently decoded seven shared metropolitan and upstream cells from both editions, including central Novosibirsk, Ob, Kolyvan, Krasnoobsk, Koltsovo, Berdsk and Kamen-na-Obi. All 29,575 common 32 m node values in those cells were bit-identical after selecting the corresponding nodes from the new 8 m payloads. The individual comparisons are in `local/east-terrain/height-packs/metropolitan-overlap-sample.json`.

## Reproduction

Copy the generated eastern geometry `tile-addresses.json` to `local/east-terrain/tile-addresses.json`. The source plan pins its checksum. Use the density profile from the eastern geometry compiler with `{"addresses":[[0,0,8]]}` or supply a `{"tiles":[{"ix":0,"iz":0,"spacingM":8}]}` profile. Supported spacings are 8, 32, 64 and 128 m. Unlisted tiles are evaluated against the sparse 128 m candidate. The source-and-tool cache retains packs whose requested spacing profiles match across successive builds.

```powershell
python tools/terrain/east_inputs.py
$env:PYTHONPATH = (Resolve-Path local/terrain/python).Path
python tools/lab/host_budget.py status
python tools/lab/host_budget.py run small -- python tools/terrain/east_pack.py build --profile local/east-terrain/requested-spacings.json
python tools/lab/host_budget.py run small -- python tools/terrain/east_pack.py verify
```

The finished packs, source inventory and verification JSON are local under `local/east-terrain`. The southern metropolitan build continues to use its previously verified manifest. Present Copernicus attribution and license notices with the eastern terrain if it is published. [License obligations](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf).
