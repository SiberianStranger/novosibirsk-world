# City art and asset production

## The first 100 architectural landmarks

IDs 001–100 are reserved in the data/catalogs/landmarks.tsv catalog. The identity of the object and the readiness of the 3D model are taken into account independently. All 100 items of edition 0.1 have source-confirmed status and a link to identify the object. For future changes, the candidate-needed status is provided until an independent object is confirmed. No catalog status certifies a photograph's license or geometric accuracy. For buildings in the complex, keep separate IDs only if they have an independent silhouette and a verifiable main facade.

This is an editorial listing for modeling. To approve the composition, evaluate recognition from a public route, importance for the image of the area, silhouette, visibility in the first hour of the game and the ability to check measurements. Starting priorities are the monument and surroundings of Lenin Square, the Opera House, Novosibirsk-Glavny, the embankment, the main landmarks of Akademgorodok and the civil air terminal. The second phase covers the rest of the center's architecture and transfer hubs. An object from Berdsk or Pashino must have a full passport, regardless of the queue.

The building passport contains a stable ID, names in two languages, a map section, related parts of the building, status date, source dates, dimensions with determination method, axis of the main facade, adjacent soil, materials and rights to each photograph. The evidence may be sufficient for the roof shape but not sufficient for the side wall. Separately list accepted characteristics and open questions. The museum's public card confirms the name of the institution. Dated views and basis of use will still be required to reproduce the façade.

## Modeling and verifying an individual building

First, align the contour with the ground and determine the world orientation using two spaced points. Make a rough volume based on heights and sections. Capture frontal and oblique views from the sidewalk and one distant view from play before painting the windows and trim. For the Opera House, check the ratio of the size of the dome to the facade and steps, the intervals of the colonnade, the silhouette of the side volumes, how the building meets the square. At the station, check the length of the public front, the rhythm of the central verticals and the perspective of the approach from the square. For the airport, link the version of the passenger front to the date of reconstruction.

After combining the cameras, manually mark at least eight characteristic points on the main view. The position of 90% of the points in the tested projection should differ by no more than 2% of the width of the visible building. Repeat on the independent oblique. The reliability of the method depends on the camera parameters. Unknown optics, severe distortion or a photograph from another era require replacement of the standard or a separate mark. The reviewer receives an overlay of contours without texture, so that a well-drawn facade does not hide the wrong volume.

Relief divisions that affect the silhouette or give a deep shadow up close are modeled by geometry. Shallow seams, drips and fine rhythms of cladding are transferred into the material. At the average LOD, the main verticals and shape of the roof are preserved. At the distant level, a silhouette, several tonal planes and readable proportions remain. Check that the volume does not flash when changing the level at an oblique angle and does not change the apparent height behind the trees.

## Standard building types

The family of a house consists of the rules of the facade, the shape of the roof, the entrance and end modules, the atlas and the space of permissible parameters. The classes distinguish between pre-war brick, post-war low-rise buildings, panel series, modern monolith, private houses, retail pavilions, garage cooperatives and industrial buildings. The choice depends on the observed material, number of storeys, address zone and construction period. The façade generation is reproduced based on the stable ID. Adjacent corners of the same building use a common window spacing.

A long production building should be checked by the rhythm of the spans, the roof profile, the glazing pattern, the gates and the width of the entrance. A small garage in a row has one door module and a visible seam with its neighbor. If the map does not contain every box, build a group inside the confirmed outer contour with the sign “internal division assessed.” The private sector requires a separate set of fences, vegetable gardens, roofs and dirt driveways. At the edge of a field along a road, a continuous forest belt is more important than a high density of random trees.

## Materials and photographic textures

Save the original photos with the author, license, date and original color profile. When photographing yourself, choose soft daylight, several distances and a fairly straight angle. Straighten the perspective, remove recognizable faces, readable license plates of private cars and stationary shadows from the sun. Keep high-resolution raw images locally. If processing is permitted, keep the masks and recipe. The generation is suitable for average brick patterns, seams, abrasions and non-personal minor details. It does not replace the source of the name, window rhythm or shape of the monument.

Store color in sRGB, roughness, normal and occlusion data in linear space. For standard surfaces, combine occlusion, roughness, and metallicity across channels with a consistent shader. On the starter kit, try KTX2 ETC1S for large matte surface colors, UASTC for normals, faces and contrast lettering. Select the mode based on the actual artifact and size on the device. The atlas needs margins around UV islands at all mip levels used. An example of a defect for the test is a border from a nearby sign that appears only when moving away from the building. [KTX2Loader](https://threejs.org/docs/pages/KTX2Loader.html) · [Khronos KTX](https://www.khronos.org/ktx/).

Bake soft shading of niches into a separate channel. Directional lighting of the facade depends on the time of day of the game. If there is already a strong shadow baked into the base color, the evening light will create two incompatible shadows. For wet asphalt, change the roughness according to the mask and wind, and check the reflection costs separately. When first released, use a simplified reflection environment and sparse local highlights. Collect window reflections and emissions in a distant city using one material for a group of objects.

## Citywide model budgets

The numbers below specify the starting ranges in the triangles after triangulation. The sheet counts triangles based on visible primitives and instances. The number of vertices, primitives, bones, draw calls, transparent layers and the amount of video memory are specified separately. An important subject may exceed the range if a gain is seen in the benchmark comparison and the scene remains within the overall budget.

| Class | Near/Mid/Far | Materials and control |
| --- | --- | --- |
| Regular residential building | 1 500–6 000 / 300–1 500 / 24–180 | One main façade atlas and roof, simple collision |
| Architecture of the landmark catalog | 12 000–60 000 / 3 000–15 000 / 300–2 000 | Unique silhouette and large details, preferably up to 4 materials per body |
| Game character | 9 000–16 000 / 3 000–6 000 / 600–1 200 | Check hands, face and clothing at real camera distance |
| Passerby in the crowd | 4 000–10 000 / 1 200–3 000 / 200–600 | General skeleton and satin, minimum of transparent strands |
| Player car | 8 000–22 000 / 2 000–6 000 / 200–800 | Separate wheels and doors, readable cabin through glass |
| Bus or carriage | 14 000–35 000 / 3 000–9 000 / 400–1 400 | Combine seat sections, common materials, separate door collision |
| Tree and bush | 250–2 000 / 40–300 / 2–12 | Clusters by area, alpha mask, check the cost of crown overlap |

After import, save the final glTF statistics, atlas sizes, download size and evaluation after unpacking. The 2048×2048 RGBA8 texture consumes 16 MiB up to mip levels and about 21.3 MiB with the full chain. A small JPEG on disk can turn into that much video memory. To measure KTX2, record the actual selected GPU format. If the device received uncompressed RGBA, enable lower resolution textures. [gltfpack manual](https://meshoptimizer.org/gltf/).

## Pedestrians and civilian vehicles

The artistic guideline is the readability and persuasiveness of the character at the level of GTA San Andreas or higher at a normal distance. For acceptance, shoot the same character in full height, waist-deep and in motion in daylight and evening light. They look at the shape of the head, the volume of clothing, elbows and knees when bending, the contact of shoes with the ground, and the placement of hands on the driver’s steering wheel. A model with a large number of triangles, whose shoulder collapses when walking, is returned for correction.

For modern Novosibirsk, diversity is determined by the age groups of adults, body types, clothing and items according to the weather. Use impersonal types, urban summer wardrobe, work clothes, backpacks and bags. Do not stereotype appearance or behavior based on neighborhoods. For the basic set, collect at least six distinct silhouettes and several compatible sets. The color of clothing and texture vary within the overall palette. View the crowd from the stop and individual passengers inside the bus. Document the origins of bodies, clothing and animation separately. [MakeHuman MPFB Basic Resources](https://ww.makehumancommunity.org/mpfb/faq/build_other_chargen.html).

During the road test, distinguish between domestic compact sedan, Japanese station wagon, Korean sedan, crossover, van and general purpose urban special vehicles. In the developed model, preserve the proportions, lighting technology of the era and the character of the body position. Carrier liveries, nameplates, numbers and advertising surfaces undergo a separate rights check. For passenger cars, measure class shares across several independent places and times. A local advertisement for sale confirms the presence of the model on the market; its prevalence on the street requires observation.

## Nature, light, weather and urban sound

For districts, distinguish between pine areas of Akademgorodok, coastal thickets, urban plantings, collective farm fields, wastelands, garden plots and coastal beaches. The density of trees is tied to the vegetation class, the setback from the roadway and the observed pattern. Avoid trees in the middle of the building, on the tracks, near the transition strip and in coastal water. At the boundaries of blocks, a reproducible distribution in world coordinates eliminates a repeating pattern.

In MVP, summer conditions include clear day, cloudy, rainy, and foggy. Wind affects crowns, grass, fine dust and sound, with a general direction and smooth gusts. The crossing takes a specified interval and maintains uninterrupted visibility of traffic signals. In the rain, the dust from the dirt ramp decreases, the tire track darkens, drops and splashes appear next to the camera in a limited pool. When entering the metro, turn off precipitation under the roof and gradually change the acoustics. At night, illuminate nearby areas with lanterns with a limited number of dynamic sources, and transmit distant ones with emissions.

## A year in one city

In the finished game, the same yard can be heard in the spring by the drops and wheels in the puddles, in the summer by the noise of open windows, in the fall by the leaves on the sidewalk, in the winter by the creaking of footsteps and the background muffled by snow. As the seasons change, the length of daylight hours, foliage, ground cover, the clothing of passers-by, and the characteristic sound change. Current precipitation is processed separately. Snow can remain after a snowfall, puddles remain after rain, and the spring thaw takes time.

Streets, buildings and routes use common geometry and persistent IDs. Additional masks describe surface coverage, snow removal on roads and residual snow at the curb. Vegetation changes foliage and silhouette, residents choose clothes according to the weather, road physics reads the same surface material that the driver sees. For bus and train, the calendar determines the current routes. River navigation follows published dates and carrier exceptions. In winter, just like in summer, you can continue your saved trip in public transport.

To check, take Lenin Square from one camera in all four seasons and drive the same area through the beginning of snowfall and thaw. During a state transition, all surfaces of the world should not simultaneously change. When restoring the game, check the snow, wet roads and calendar at the same beat. Season length and snow accumulation rate remain parameters until playtesting.

The basic sound set includes footsteps on the sidewalk and dirt, rolling wheels, changing engine tone under load, bus braking, a door, a closing signal, the sound of an approaching train, wind and a rare urban background. Start the sound after the user's first gesture, provide separate volume and subtitles for significant signals. On the bridge, the sound of the river changes with height. Inside the car, muffle the street, in the passage - increase the share of reflected sound. When changing sources quickly, use short overlap and limit the number of simultaneous audio voices. Measure output-bus load at a busy intersection.
