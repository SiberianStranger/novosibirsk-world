# Railway rolling stock

## Passenger coaches

TMH announced six TVZ 61-4447.02 coaches for Novosibirsk Oblast in December 2019. The assignment records a regional delivery program. It does not establish which coaches appeared in a given January 2022 consist. The in-game coach represents the 61-4447 family, with a 54-berth open-plan interior and period red/silver livery. [TMH delivery notice](https://tmholding.ru/media/events/5499.html) · [TVZ 61-4447 operating manual](https://ru.djvu.online/file/YGFsB8SFSxMQ9)

The manual gives 25.50 m over couplers, 3.104 m body width without corrugations, 17 m pivot base, 1.04–1.08 m coupler axis height and 2.50 m wheelbase for the specified disc-brake bogies. The 24.95 m carbody follows the VNIIZhT test drawing dimensions for the family. Floor level, exact doorway locations, door aperture, step profile and lining heights are modeled approximations. Modern coach interior photographs show the side passage, beige panels, blue seats and upper berths. [VNIIZhT test data, Table 1](https://scbist.com/scb/uploaded2/vniizht_2_2021.pdf#page=17) · [TMH coach interior and livery photography](https://tmholding.ru/media/events/4771.html)

The source mesh is Nikcore's CC BY 4.0 “Passenger wagon | low-poly model,” identified by the author as 61-4447. The Objaverse archive copy is 906,064 bytes with SHA-256 `3990874fc57136611b64faa1d1f71189325023c3dd5d1d01af4b8e7245fd3303`. The source is visibly low-poly, uses kit-style window inserts and has two visible side doors. Measured bounds are 19.479 by 2.129 by 4.157 original units, with 15,665 imported triangles. Preserve the creator's original assembly, triangulation and credit in the source intake. The runtime derivative calibrates shell, axles and bogies independently, strips section caps inside the cabin, separates glazing, moves the couplers to the correct attachments and opens both vestibules on both sides. The silver/red paint is an approximation of the period fleet. Window profiles, trim and roof equipment retain the stylized source character. [Author listing](https://sketchfab.com/3d-models/passenger-wagon-low-poly-model-31c0e3e63ae84771869c8ac7d89c9018) · [Public archive GLB](https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/000-008/31c0e3e63ae84771869c8ac7d89c9018.glb) · [License](https://creativecommons.org/licenses/by/4.0/)

```powershell
python tools/assets/build-rail-coach.py path/to/original.glb apps/web/public/rail-stock/tvz-61-4447.glb
```

The converter takes the archived GLB and NumPy and rejects a changed input hash. No external images are embedded. The author's credit stays in the GLB metadata and the asset notice. Each coach clones mesh instances from a shared lazy-loaded template. Interior detail draws only within 46 m or around the player aboard. All glazing and bogies stop drawing past 360 m. The occupied coach can have one unshadowed light near the viewer at night.

## Geometry, service and source status

The railhead-relative car convention is +x lateral right, +y up, +z forward, with the origin at the midpoint of both bogie pivots. The body and two bogies have separate poses. Positive service pitch raises the +z end. Passenger functions use the same door, step, floor and walk area data as the render kit. Wheel rotation follows signed metres traveled divided by the wheel radius. The TVZ coach is passive stock.

The ED4M dimensional records distinguish the head, motor and trailer variants. The ED4M manual supplies the 3.522 m exterior body width, 1.398 m floor height, 15 m bogie spacing, 1.060 m nose and 1.132 m inter-car coupling heights, 940 kW installed motor-car power, and the vehicle masses. Interpolated vestibule layout and door approach geometry are modeled. The period EP2K dimensional record has no boarding interface. [ED4M operating manual](https://djvu.online/file/WjrldFWG53yE2) · [TMH EP2K](https://tmholding.ru/products/passazhirskie/elektrovozy-postoyannogo-toka-ep2k/)

The precise Sketchfab ED4M and EP2K models remain source leads. Anonymous downloads were unavailable and the corresponding identifiers were absent from the inspected Objaverse v1 manifest. The imported Lyskilde coach was a stationary exhibit shell with no running gear. The Izumi carriage had an unfinished shell and no usable bogies. The archive's newvoxel ED9E is an AC type and a very low polygon count. Those assets are unsuitable as stand-ins for the period DC fleet, and the TVZ factory currently returns a model only for the 61-4447. [Sketchfab ED4M-0431](https://sketchfab.com/3d-models/4-0431-43c433d5c9df4b6fb6432ded7e4792a2) · [Sketchfab ED4M motor car](https://sketchfab.com/3d-models/none-527c6d20f06443b2ad6d8f88bfe28e04) · [Sketchfab EP2K](https://sketchfab.com/3d-models/none-11c7dce212ee4c6b96113375122a1b44)

## Verification

The focused rig test loads the actual GLB with Three.js GLTFLoader, checks independent wheel and bogie transforms, four blocked closed doors and 36 clear open-door samples, nine full-length aisle rays and the cabin light state. Focused Chromium SwiftShader captures cover the exterior side and end, an open door, the day cabin and the night cabin. Room-scale checks are limited to the coach rig. Actual platform geometry, door operation in service, the journey across town and coupling to a rendered engine are integrated game checks.
