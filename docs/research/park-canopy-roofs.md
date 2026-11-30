# Theatre Square and Pervomaysky Garden, summer canopy and roofs

The rectangular northern garden view has two visibly different kinds of planting. Six separate blue-green conical crowns occupy the narrow lawn beside the memorial. Two sit farther north and four form a loose southern group. Rounded, branching crowns occupy most of the belt behind them. Open grass remains around the conifers and between two of the broadleaf belts. The 2011 aerial shows taller conifers along the approach and several distinct heights in the mixed canopy. The mature trees in the four 2022 views behind the museum rise from the park side of the promenade; several conical silhouettes stand near the south end. The park entrance, the gallery steps and the promenade remain open. [Imdestroy’s 2011 aerial](https://commons.wikimedia.org/wiki/File:ГосбанкIMG_0575.jpg) · [Museum observations](../../assets/source/trade-house.md)

| Area | What can be distinguished | Model assumptions |
| --- | --- | --- |
| North of the theatre approach | Six isolated conifers can be counted with high confidence. Depending on how adjoining crowns are split, roughly 40–70 rounded crown groups are distinguishable in the dense northern patch. The photo does not expose every trunk. | Broadleaf crowns are approximately 6–10 m wide and 8–14 m high. The lawn conifers are modeled at 11.4–14.8 m high, with near-LOD crown widths around 3.3–4.3 m. Group placement preserves the west lawn, central clearing and east flowerbed paths. |
| South of the theatre approach | The 2011 oblique image shows mixed tree heights, with taller pointed crowns above the rounded canopy. The older south satellite view supplies the extent of the wooded parcel and two visible diagonal reaches. | A separate set of broadleaf belts borders the south paths. Its density and the exact placement of individual conifers are less certain than the north-lawn count. |
| Pervomaysky Garden | The satellite view and park-side museum photographs show overlapping deciduous crowns, shaded paths and several dark conifer silhouettes. The museum-side view supports a local group of about 5–10 discernible tapered crowns; it does not count the whole 4.8-hectare park. | Broadleaf placement uses the public park boundary at a nominal 9.5 m spacing. Modeled crowns span about 6.5–10.3 m and stand 9–15 m high. The shaded belts open at paved areas, the mapped fountain and the promenade. |

These are coarse visual sizes, with plausible errors of several metres in individual tree positions and heights. As an example of volume, a broadleaf crown 8 m across and 5 m deep has an ellipsoid envelope of about 168 m³. The plausible 6–10 m diameter and 4–7 m depth span approximately 75–365 m³. The envelope includes air gaps. Species, trunk dimensions and timber volume have not been measured.

The revised theatre conifers follow the proportions in the oblique view, where several leaders reach above the neighboring rounded crowns. The fourteen planted conifers span 11.4–17.2 m in the model. A separate horizontal scale keeps the narrow lawn groups distinct within their existing planting footprint.

The 1,116 × 855 northern view registered to the older ground-controlled frame at about 7.03 pixels/m. A sparse luminance comparison gave a correlation of 0.975 for a twofold scale and a pixel shift of (+188, −174) relative to frame 03. Earlier held-out ground landmarks differed by 2–8 m; a good match between image pixels does not remove the map registration uncertainty. [Original registration and controls](center-topdown.md)

The checked P2 model places 68 broadleaf crowns in the northern mapped wood, 56 in the southern wood and 372 in Pervomaysky Garden. Fourteen conifers belong to the theatre park and twelve to Pervomaysky. Some theatre conifers stand outside the two wooded parcels on open lawn. The union of the modeled crown envelopes occupies 50.7% of the northern parcel in plan; the alpha cutouts leave smaller gaps within those envelopes. These are runtime counts and envelope coverage. The photographs do not provide a surveyed census.

### Paths beneath the crowns

The owner confirmed that the short visible stretches join beneath the trees. Each estimated continuation follows the photographed bearing to its intersection with an existing public walkway. The two inner ends meet the same transverse walkway, at different points roughly one metre apart. Both the renderer and the footstep/ground query use these continuous surfaces. Their hidden local curvature remains uncertain.

| Side | Western visible branch meets | Eastern visible branch meets |
| --- | --- | --- |
| North | The western walk at (73.59, −182.47) and the transverse walk at (130.81, −177.17) | The transverse walk at (130.45, −176.13) and the east walk at (167.67, −149.66) |
| South | The western walk at (89.41, −52.69) and the transverse walk at (146.62, −86.47) | The transverse walk at (147.16, −85.63) and the east walk at (176.45, −102.10) |

### Opera roof

The overhead image shows a predominantly silver central dome with a circular crown, a narrow radial seam and warmer corrosion around the outer lower ledge. On the western foyer roof, rust follows groups of parallel folded sheets. The east curved return has an interrupted warm outer belt. The north wing and upper stage tower are substantially lighter. The 2011 oblique image shows the west roof in a different season of its service life. The current texture models the distribution visible in the overhead view. Rust density is appearance evidence and does not establish structural condition.

The original sheet texture uses a metric map across the theatre-local X/Z plane, with per-sheet grain, folds, staggered weathering patches and radial seams over the rear return. The dome retains its independent disk unwrap. The original synthetic roof material contains no satellite pixels. The upper tree crowns use three CC0 branch photographs by paramecij; the image alpha forms the leaf mask. Conifers use the existing CC0 Yughues/Nobiax model with its normal distance LOD. [Material sources](../../assets/source/scenery.md) · [Conifer credits](../../apps/web/public/vegetation/NOTICE.txt) · [Material generator](../../tools/assets/park_roof_materials.py)


### Camera comparison

The northern orthographic comparison uses local (111.94, −192.33), heading 357.9°, a 158.7 m horizontal span and the reference’s 1,116 × 855 viewport. Three visible path markers project within about 0.2–1.4 pixels of the picked image positions; these markers helped set the registration. The separate 825 × 550 historical oblique pose is estimated at (243.05, −57.74), eye 39.89 m, heading 294.97°, pitch −6.38°, HFOV 46.32°. It was fitted to bank and monument features. The 2011 skyline predates the blue telecom recladding. The camera plan also includes a 1,414 × 996 overhead roof comparison and 360° sweeps at street height. [Capture instructions](../../tools/lab/README.md) · [Reproducible poses](../../tools/lab/park-survey-poses.json)

A simple warm-brown pixel test on the private roof reference used R−B > 17, R−G > 8, R > 63 and G > 46 in sRGB bytes. It selected 46% of one western foyer sample, 34% of an eastern-return sample and zero in samples of the central dome and northern wing. These sample-specific proportions describe visible colour, including the effects of illumination. The full sheet map is original artwork. The private comparison uses the actual theatre mesh, sheet UVs and material textures; the numerical mesh render omits sky, lighting, trees and nearby structures from the game renderer.

### Leaf sprays above the paths

The photographic trunk card and the three-dimensional branch sprays overlap through the crown. A tapered trunk rises into the fork, with smaller woody branches carrying sprays on four tiers. Each of the 27 sprays samples one of three cutout clusters assembled from the credited CC0 branch photographs. The upper sprays cross the centre of the tree. The entire mesh has 236 triangles per tree and shares one instanced draw across the planted parks. The same foliage is visible from the approach, underneath the boughs and from overhead. The conifer model is eight metres high in its source file and scales to each planting height. [Branch texture generator](../../tools/assets/park_roof_materials.py) and [planting and crown geometry](../../packages/render/park-canopy.ts)
