# Electrical Substation for outdoor scenes

Check dated November 28, 2026. The original FBX and texture archive have been received. The geometry has been measured and a simplified version of the mesh has been prepared. Two optimized versions of GLB packaged and tested on November 29, 2026.

## Author and version

The author of the model is Vladimir Seleznev, Abandoned World. CGTrader Card #2891761 Shows Free Issue for Background Building. At the public preview, an external brick volume with a flat roof was inspected. The façade decorations can be assessed from the saved local image `local/screenshots/substation/cgtrader-preview.webp`. The exact dimensions of the object are measured from the resulting FBX. [CGTrader Card](https://www.cgtrader.com/free-3d-models/exterior/industrial-exterior/electrical-substation-e0bb299c-0b45-4a0f-884a-49d7bf1fd9c0)

According to the card, the source contains 2,120 triangles, 1,110 vertices, one mesh, one material and five 4096 × 4096 maps. The stated file sizes are 136 KB for OBJ, 181 KB for FBX, 56.7 MB for BLEND and 53.8 MB for a separate texture pack. These numbers refer to the card. The files have not yet been verified. [CGTrader Options](https://www.cgtrader.com/free-3d-models/exterior/industrial-exterior/electrical-substation-e0bb299c-0b45-4a0f-884a-49d7bf1fd9c0)

## Receiving a file

A separate invisible Chrome with a new temporary profile received a CloudFront HTTP 403 page after a download HTTP 202. The regular download button did not appear in this session. When I first checked, there were no files in Downloads. Later, the owner downloaded FBX and a texture archive. Copies of them are stored in the local project folder. [Procedure for free download of CGTrader](https://help.cgtrader.com/hc/en-us/articles/360015098137-How-to-download-a-free-model)

The author has the same issue for 2,120 triangles on ArtStation, Fab and RenderHub. ArtStation features a $0 price, an add to cart button, and a Standard Use License with a limit of 2,000 sales or 20,000 views for a single commercial project. Fab offers clearance through the store. RenderHub shows download for registered user. The search did not confirm a separate public link from the author to the source file. The version with 1,804 triangles in other cards is a separate issue. [ArtStation](https://s_grez.artstation.com/store/k1JDg/electrical-substation-free) · [Fab](https://www.fab.com/listings/0b680515-bfa6-4958-8f80-d7a7fcf14428) · [RenderHub](https://www.renderhub.com/abandoned-world/electrical-substation-free)

## Check after receipt

Place the source and converted versions into `local/research/model-downloads/substation/`. First measure the actual file and object dimensions, number of triangles, materials and textures. For a typical outdoor object, save the dimensions and silhouette, then compare the source material with a set of 1024 × 1024 cards and a 512 × 512 option for the background. With a claimed 2,120 triangles, the main expected gain is related to textures. Save the number of triangles before and after, the size of the complete supply of the resource and compare the appearance from the same angle.

CGTrader has a Royalty Free License (no AI). It allows the sale and distribution of a game with an embedded resource, subject to the terms of the license, including measures against separate extraction of the model. Publishing source, GLB optimized, or textures as available open build files requires additional permissions. A closed desktop build resource is a valid option as long as the license terms are met. [Royalty Free Terms](https://help.cgtrader.com/hc/en-us/articles/360015124437-Royalty-Free-License) · [Commercial Use of Free Models](https://help.cgtrader.com/hc/en-us/articles/360015122437-Can-I-commercially-use-a-free-model)

## Measured source data

Received `cgtrader_optimized_Electrical_Substation.fbx` (87,168 bytes) and `Electrical_Substation+(Textures).zip` (56,373,139 bytes). The archive contains five TGAs. Checking the FBX binary structure confirmed 1,110 control points, 2,120 triangles, one mesh, one material snapped to the entire mesh, and two sets of UVs. The dimensions after applying the node and FBX unit transformation are **9.816 × 4.486 × 6.320 m** in X, Y, Z axes. The `geometry.local.json` retains the geometry with the first set of UVs and the intermediate far LOD at **1,000 triangles**. The silhouettes of the finished meshes were checked from three angles.

The GLB packaging is configured to read the TGA four lines at a time without downloading entire source maps. For near GLB, maps are 1024 × 1024, for far 512 × 512. Occlusion, roughness and metallicity are combined into an RGB map. The standard limiter rejected the launch of the converter with 858 MiB of available physical memory and 3,612 MiB of free system commit. This first run completed before the converter started.

A separate streaming converter has been prepared for the 512 × 512 version. It reads eight lines of a 4K card. Five reduced maps occupy 2.25 MiB in uncompressed form. Occlusion, roughness and metallicity maps are confirmed to be 8-bit grayscale. Ready to check texture and UV bindings, as well as compare the silhouette from three orthographic views. On November 29, the limiter did not start the converter with 897 MiB of available physical memory and 1,198 MiB of free commit. A small job requires 1,280 MiB of free commit. This attempt did not create GLB.

## Ready-made local GLBs

| File | Size | Geometry | Textures |
| --- | ---: | ---: | --- |
| Source FBX and ZIP | 56,460,307 bytes | 2,120 triangles | 5 TGAs at 4096 × 4096 |
| `substation-lod0-512.glb` | 842,816 bytes | 2,120 triangles, 2,170 vertices including UV seams and normals | 3 built-in 512×512 cards |
| `substation-lod1-512.glb` | 808,576 bytes | 1,000 triangles, 1,310 vertices | Same 3 built-in 512×512 cards |

One GLB takes up 98.5–98.6% less than the original archived FBX. LOD1 has 52.8% fewer triangles than LOD0. The dimensions of both GLBs are the same. The first set of UVs is saved, the origin is moved to the center of the base. The material uses Base Color in JPEG, normals in PNG, and a generic PNG ORM map. The red channel contains occlusion, green roughness, blue metallicity.

Tested GLB 2.0 containers, indexes, UVs, normal lengths and bindings of all four material parameters. The intersection of the silhouettes relative to the union was 99.53–99.69% in three orthographic views. The `local/screenshots/substation/substation-cpu-lods.webp` local sheet is CPU built with UV Base Color interpolation and depth checking. Normals and ORMs have been tested at the binding level, their lighting has not yet been tested in the client.

A stream build without NumPy under the `raster-stream` profile showed a peak system commit task of 31.2 MiB. In a separate visual inspection, the peak was 29.4 MiB. Sources, GLB and checksums in `local/research/model-downloads/substation/metrics.json` are stored locally. CGTrader's terms and conditions for distribution of embedded game assets remain applicable.
