# Ex Machina actors, interactions, props, and levels of detail

The installed Ex Machina executable and data show three distinct ways to represent people. Street pedestrians are simulation objects with authored paths and small locomotion clip sets. Dialog portraits use separate animated models. A sampled passenger quest stores the person in the player's quest inventory. Street fixtures separate placement, render meshes, collision, and named attachment points.

## Build and method

The input was the local `ExM_Sim/ExM_Original/Ex Machina (ReBuild)` installation. Its `ExMachina_Info.txt` identifies the Steam 1.2 base and the included ComMod, Community Remaster, and Improved Storyline versions. The active `data/mod_manifest.yaml` lists Community Remaster 1.14.1, build 250112a, and Improved Storyline 1.2.1, build 241222a. The observations apply to this installed build. Stock retail provenance for individual assets would require a separate comparison.

The SHA-256 of `hta.exe` was `69344f385306a3b70ae91cce6f59cbd9ed891e09cf7d5bce62210ca33205da70`. A read-only probe decoded mesh totals and node names from 13 local GAM files. A second reader consumed the complete animation chunk of each model and compared named records against the open parser. The independent byte walk retains duplicate records even when their names match. The local probe and JSON dump are in `local/research/exmachina-actors/dump.py` and `evidence.json`. [HTAToolchain parser](https://github.com/ThePlain/HTAToolchain/blob/main/htaparser.py).

## Street pedestrians and dialog portraits

`data/maps/r1m1/dynamicscene.xml` contains 47 `Human`, `Human2`, and `Human3` instances. Of these, 37 carry `PathsNames`. The `Human002` instance references `h3_m1`, a route whose points are present in the same map's `external_paths.xml`. `Human001` is a `Human3` with `Skin="1"`; the nearby `Human54` uses `Human2` and has an authored rotation. This establishes distinct placement, appearance, and path records.

`data/gamedata/gameobjects/breakableobjects.xml` assigns those prototypes to `PhysicUnit`, with `WalkSpeed=2.5`, `TurnSpeed=500`, and `MaxStandTime=5.0`. The `Human_player` and `Human_player_slow` variants share `dweller_player` and set `WalkSpeed` to 2.0 and 1.0 respectively. In the pinned executable, instructions at virtual addresses `0x809cd2`, `0x809cfd`, and `0x809d28` resolve the three field names, call a virtual attribute lookup, convert the returned values through imported `atof`, and store floats. Speed units and path-selection logic remain unverified.

In `data/models/animmodels.xml`, `dweller`, `dweller2`, and `dweller3` resolve to `dweller.gam`, `dweller02.gam`, and `dweller03.gam`. `dweller_player` resolves to `objects/player02.gam`. The base mesh exports multiple material skins and time-sampled joint transforms. Each GAM clip header identifies the clip by name, frame count, sample rate, successor index, change count, key count, and numeric action. A key contains a node index, translation, and quaternion. The following counts come from the binary chunks.

| Local resource | All mesh triangles | Material skins | Decoded animation records |
| --- | ---: | ---: | --- |
| `objects/dweller.gam` | 540 | 2 | `STAND1` 29 frames, `STAND2` 51, `MOVE1` 29, all at 40 FPS and 41 node keys per frame |
| `objects/dweller02.gam` | 1,818 | 2 | `STAND1` 31, `STAND2` 61, `RESERVED1` 201, `MOVE1` 29, all at 40 FPS and 45 keys |
| `objects/dweller03.gam` | 2,303 | 2 | The same record names and frame counts as `dweller02.gam`, with 35 keys |
| `objects/player02.gam` | 3,754 | 2 | The four records above plus `MOVE2` at 61 frames. The five records use 40 FPS and 47 keys |
| `masks/region1/man/dwellermenu.gam` | 1,349 | 3 | 14 records, each at 40 FPS and 17 keys. Two raw records share the name `ATTACK1` and carry different action values |
| `masks/region1/woman/dwellerwomanmenu.gam` | 1,532 | 3 | 14 records, each at 40 FPS and 15 keys |
| `masks/main/player01.gam` | 2,388 | 2 | 7 records at 10, 20, 30, or 40 FPS, with 10 keys per frame |

For `dweller.gam`, `STAND1` and `MOVE1` point back to their own record indices and `STAND2` has successor `-1`. The corresponding numeric actions are 0, 2, and 1. For this ReBuild asset, the `DEATH1` and `DEATH2` action hooks in the XML have no same-named records in the embedded animation chunk. The runtime fallback for those action names is unresolved.

The menu model IDs `r1_man` and `r1_woman` are routed to the `Masks` directory by `animmodels.xml` and listed in `models/servers.xml`. The dialog `Npc` schema in `gameobjdefs.xml` includes `ModelName`, integer `skin`, integer `cfg`, and `helloReplyNames`. `globalproperties.xml` explicitly uses `r1_man` for `BarmenModelName`. These references explain why menu assets have a different clip and appearance budget from the world actors.

## Dialog, passenger quests, and cinematic transitions

- `data/scripts/dialoghelpers.lua` exposes `StartConversation(npcName)`. It resolves an object by name through `g_ObjCont:GetEntityByObjName`, then opens `TalkWithNpcDlg:Show(npc:GetId())`. The executable uses the `TalkWithNpcDlg` string at `0x4a0ad8` and `0x54f92c`, among other call sites.
- `data/if/diz/dialogsglobal.xml` accepts `WorkGiver_Quest1` and adds `FarmerDik_P`. The model prototype in `questitems.xml` gives this item class `QuestItem`, resource type `POPYT4IK`, and model `dweller2`. The helper calls `g_Player:AddQuestItem`. Delivery executes `RemoveQuestItem`, which checks player inventory before removal. The `RETURN_TO_FATHER` location trigger also checks and removes this entry.
- In `data/maps/r1m1/cinematriggers.xml`, `trGoodEndCam1` stops and repositions the truck, removes `vehLisaGood`, then creates separate `dweller_player` and `dweller_lisa` dummy objects at scene-authored transforms. This is direct evidence of a scripted handoff between vehicle staging and humanoid staging. The sampled files do not establish door approach, seat allocation, or a reusable boarding animation.

## Lamp and sign construction

A prefab such as `data/models/prefabs/gostsite/node07.xml` places `lamppost1` repeatedly through `SgAnimatedModelNode` using each object's name, origin, and rotation. The `r1m1` map also places `lamppost1` as a dynamic prototype, such as `lamppost12967`. In `breakableobjects.xml`, `lamppost1` and `lamppost2` point to separate broken variants and `ET_PS_BREAKSTOLBSTONE`. `lamppost3` declares `Destroyable="0"`. `road_sign1` maps to `road_sign001_broken` and `ET_PS_BREAKROADSIGN`.

| GAM file | Mesh triangles | Separate data in the same GAM |
| --- | ---: | --- |
| `lamppost1.gam` | 164 | 92-byte collision chunk and one `LP_LIGHT01` node at local `(0, 10.192, 3.165)`, parent index 0 |
| `lamppost1_broken.gam` | 164 | Four meshes, a 196-byte hierarchical geometry chunk, and a two-frame `STAND1` record at 10 FPS. No `LP_LIGHT*` nodes |
| `lamppost2.gam` | 244 | Two `LP_LIGHT*` and two `LP_PART*` nodes. The light nodes share local height 6.946 and are about 2.014 local units apart |
| `rr_lamp.gam` | 58 | Two meshes, 136-byte collision chunk, and two `LP_LIGHT*` nodes with parent index 2 |
| `road_sign1.gam` | 72 | Seven meshes, 680-byte convex chunk, and the same `road_sign.dds` material texture as `lamppost1` |

`hta.exe` passes the literal `LP_LIGHT` to imported `strstr` at `0x6d3c60`. Some model entries explicitly bind numbered light nodes to effects. Separately, `models/commonservers.xml` registers `LS_LIGHT_YELLOW` from `models/lights/yellow.xml` and `models/effects.xml` instantiates it through `SgPointLightSourceNode`. These observations show the pieces of an attachment-based effect system. The static fixture entries sampled here do not specify a direct binding to that yellow-light asset. Street lamp activation time, culling, and replacement behavior were not measured in a running game.

## Geometry LOD, view distance, and texture bias

The executable embeds the literal `_lod` at `0x9a9830`. Call sites at `0x776548` and `0x7767f6` feed it into code that builds and combines strings before a virtual call. A recursive scan of the installed `data/models` tree found zero files whose stems contain `_lod` and zero folders whose names contain `lod`. The string references identify a naming convention in the executable. The geometry switching thresholds and the presence of actor LODs in other containers remain unresolved.

`data/config.cfg` lists `lsViewDistanceDivider=1.00`, `r_maxLights=8`, and `r_texLodBias=0.00`. The executable has initialization references at `0x750369` for the distance divider and `0x74f8e7` for the light limit. The Direct3D renderer contains the `MIPMAPLODBIAS` token. Texture mip selection, active light limits, and geometry LOD therefore need separate confirmation. The number of GAM mesh groups and the low polygon counts do not establish distance tiers.

## Application to Siberian Kino

- Keep locomotion, appearance, and path selection independent. The mature player renderer already shares one skeleton and atlas across three geometries, applies hysteresis to distance changes, and updates its captured locomotion from simulation speed and jump phase. For future civilian variants, retain the same clip and simulation contracts while selecting compatible clothing and poses. Verify a route and a pose across geometry switches before changing actor counts. [Mature player renderer](../../packages/render/mature-pedestrian.ts) · [Locomotion](../../packages/render/mature-locomotion.ts).
- Preserve the passenger simulation's explicit boarding and exit state. Ex Machina's dialogue and quest inventory offer a reference for stable person IDs and scripted tasks, while its cinematic transition illustrates how to stage a vehicle and an external actor. To add visible seats, resolve the passenger entity and seat together, retain the same persistent person through save and restore, and drive the actor pose from the boarding state. [Passenger simulation](../../packages/simulation/passenger.ts).
- Keep fixture placement in world space, share fixture geometry and materials, and attach any emissive or dynamic effect to named local sockets. The current street props and roadscape already batch recurring lamps and supports. A night test could keep all physical silhouettes and emissive bulbs visible while ranking the limited set of nearby real lights independently. Measure draw calls, nighttime readability, and stable light selection across a cell boundary. [Street props](../../packages/render/street-props.ts) · [Roadscape](../../packages/render/roadscape.ts).

Only observations and design comparisons belong in the project. The third-party parser license covers its code. The source models, textures, animations, and extracted binary data stayed in local research.
