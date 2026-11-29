# Asset conversion for integrated graphics

## Choose the workflow based on the source

Transformation begins with a decision about two different things. The first is what operations are allowed for a particular file and result. The second is how much geometry, textures and frame time need to be gained. A good original mesh may have an inconvenient license, and a free model may require a complete rebuild to play. Write down both parts of the solution on the card. Free sources, materials from the project author, and separately agreed upon supplies are eligible for borrowing. The source documentation may allow the display of the final image and limit the distribution of the mesh itself.

| What is | Method to use | What goes into public release |
| --- | --- | --- |
| High-poly model with the right to recycle and distribute | Accept scale, build a new mesh, transfer normals and allowed color, bake atlas, make LOD | Optimized GLB, KTX2, information about the original, author and changes |
| Licensed photograph of the facade | Correct perspective, remove strong shadows and temporary objects, restore a hidden area using a mask, compare with an independent view | Fragments of the atlas under the terms of the original license, history of masks and colors |
| Photos and measurements of our own shooting | Manually build volumes, assemble a modular façade, take photographs or generate your own material | Author's model, permitted photographs and passport with measurement errors |
| Cartographic model or texture with unknown rights | Save origin and questions to the terms and conditions. If processing is confirmed, use the first or second route. In parallel work, look for available independent views of the same real building | Until the conditions are clarified, release the version from independent authorized sources. For direct processing, keep the relevant permit. |
| Allowed set with heavy non-game formats | Add the file to the conversion queue, replace ambiguous units and orientation according to the verified dimensions, eliminate unnecessary materials | Game mesh and individual collisions after visual comparison and budget check |

In the published agreement 2GIS, Section 5 covers copying, processing and distribution, including derivative cartographic materials, with exceptions as expressly provided. Replacing triangles, moving UVs, redrawing the texture with a neural network and reducing the resolution remain operations on the same source. A public model of this origin requires a basis specifically for processing and release. Each real building has a separate route through an open map, its own measurements and permitted filming. For works of architecture and free-standing sculpture, the applicable rights also for the depicted object are checked. [Conditions 2GIS](https://law.2gis.ru/licensing-agreement/) · [Civil Code of the Russian Federation, part IV, articles 1260, 1270, 1276](https://rospatent.gov.ru/ru/documents/grazhdanskiy-kodeks-rossiyskoy-federacii-chast-chetvertaya/download).

## Reference samples from the local 2GIS collection

An inventory of selected files from the June collection shows that automatically reducing the number of polygons for each model can worsen the silhouette with a small gain. First measure the source. At station1, the number of triangles is already comparable to the average LOD of a city landmark. For a sidewalk view, the issue may be shape detail and texture resolution.

| File | File bytes | Triangles | Image |
| --- | --- | --- | --- |
| suncity2.glb | 52,972, including PNG | 1 497 by primitive index | 256×128, embedded PNG 33,938 bytes |
| suncity2.dae | 38,856, no PNG | 595 | 256×256, single PNG 31,772 bytes |
| station1.dae | 180 018, without PNG | 3 076 | 256×256, single PNG 29,741 bytes |
| puppettheatre.dae | 85 437, without PNG | 1 432 | 256×256, single PNG 29,697 bytes |

COLLADA checks the declared triangles, the lengths of the index arrays and the number of copies. In GLB, the TRIANGLES primitive contains 4,491 indexes, the Draco payload for this inventory was not decoded. The size of the images is read from PNG. The two versions of Sun City differ in the original grid and image size. Their weights cannot be used to infer the benefit of the format. Only measurements are included in this edition's publication. [Original Release Catalog](https://info.2gis.ru/novosibirsk/products/download).

## Retopology, baking and silhouette checking

Start by measuring dimensions in meters, triangles after triangulation, number of materials, draw calls, texture sizes and UV occupancy. When importing, record the original pivot and orientation so that running it again will give the same result. Check COLLADA units, glTF node transformations and duplicate instances. Rotations and scale lead to the game system before baking. An error in centimeters can make a beautiful object a hundred times larger than the house next door.

For a complex facade, make a new average volume manually using large masses. Silhouette edges, steps, arches, columns, and roof ribs are given priority when reducing the mesh. Separate doors that open at the hinge. For long-range LOD, compare manual consolidation with automatic simplification based on screen error. Use common material from standard surfaces on neighboring buildings, reserve a unique atlas for a recognizable part. Invisible internal surfaces should only be removed after checking that they are not visible from the actual game route or in reflection.

From the resolved source model, bake normals in tangent space and soft occlusion with pre-fixed limit rays. Poor baking is manifested by a dark border around the frames, an inverted normal and the intersection of adjacent parts. Check in the sun on both sides and without color texture. The collision for the building must be a single simple geometry, the step or entrance receives a local precise insertion. A simplified high LOD mesh should not serve as the only support for a character.

Before release, the laboratory displays the original resolved object, a new mesh without material, the final atlas and a frame from the game street on the same scale. Each option must have the number of materials, triangles per frame, bytes on disk, and the memory model on the built-in GPU. Viewing from a fixed direction is required after the first conversion, changing the compression method and changing the LOD. A questionable result is noted in the passport and remains open for correction.

## Texture generation and restoration

For each operation, record the input, mask, tool or model version, generation parameters, image size and conditions for using the result. When working from an approved photograph, protect the contour, step of the walls, doors and confirmed signs from redrawing. The generation replaces an exposed section of a wall, a repeat of a brick module, or a dirt pattern. If you need independent material for a building, the source can be your own photographs of brick and plaster. Create separate maps of normal color, normal and roughness, then compare with a reference under the same lighting.

For a façade with six similar sections, first restore one clean seamless module, then form tone and mask options in a common coordinate system. Place unique details in the atlas on top of standard material. Graffiti and advertising require their own authorized images. Generative artifacts are most often visible on letters, window frames, and rectangular repetitions. It is better to type the text on the sign separately based on confirmed data. The published resource card stores a connection with both the image and the processed texture.

## Laptop budget and processing queue

With integrated graphics, the system and graphics subsystems share memory. A resource can simultaneously occupy space in the request archive, in the decoded CPU array, and in the video buffer. For a package with several 2K atlases, such peaks are more dangerous than the size on disk. Run decoding with a limit of concurrently processed bytes, free temporary arrays after confirmed loading to the GPU, reuse decoded geometry and not store a copy of it in each Three.js instance. Simultaneously allow one heavy packet and several small ones, select the exact limit based on the measurement at 8 GiB.

In a low profile, start with a general 1K atlas, highlight large façade areas and the main character separately if necessary. The engine checks the available compression format, selects a mip chain and takes into account the actual internal dimensions of the GPU. On the UHD 620, they are the first to compare the cost of transparent crowns, particle overlay, shadow calculations and memory traffic. Shadows from standing buildings may be simplified and updated infrequently. For a pedestrian next to the camera, leave a contact shadow. Reducing the internal resolution under load is allowed with a lower limit and hysteresis; The main comparable test is performed at a pre-fixed resolution.

The laptop test consists of a 20-minute drive from the square through a dense neighborhood to the river and back to the starting area. Record the first and last two minutes, power mode, resolution, channel and amount of RAM, background load. A single peak in a cold device is not sufficient to evaluate a warm laptop. Repeat on mains power and separately on a battery with the specified system mode. The mandatory regulation applies to the network; battery results are published separately. Use UHD 620 and Iris Xe physical stands for final acceptance. [Intel Core i5-8250U with UHD 620](https://www.intel.com/content/www/us/en/products/sku/124967/intel-core-i58250u-processor-6m-cache-up-to-3-40-ghz/specifications.html) · [Intel Core i5-1135G7 with Iris Xe](https://www.intel.com/content/www/us/en/products/sku/208658/intel-core-i51135g7-processor-8m-cache-up-to-4-20-ghz/specifications.html).

## Production order for recognizable landmarks

For the square, ID 001 Opera House, ID 037 Monument and ID 002 City Trade Building have priority. Common granite, brick and metal are tested once and become the district library. For ID 040 of the station, collect an independent profile of length and height, separate images of the front and an oblique view from the side of the city square. For ID 077 of the airport terminal, fix the year and passenger front, avoid confusion with the old version of the terminal. For Akademgorodok, start with ID 062 of the House of Scientists and ID 066 of the Academpark towers with different geometric complexity.

After these samples, evaluate the output of a typical residential building, an average public building and a complex-shaped landmark. In each group, measure manual work time, percentage of material reuse, number of requests, final size and distance loss. If a unique façade is in frame for less than two seconds at car speed, preserve the quality of the pedestrian view and simplify its mid-level more aggressively. Start mass processing of the entire batch only after viewing one model in the target laptop profile.
