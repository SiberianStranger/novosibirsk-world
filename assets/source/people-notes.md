# Pedestrian asset provenance

`apps/web/public/people/civilian.glb` is the byte-for-byte asset
`assets/characters/civilian.glb` in n4spb revision
`66f38389e69aa0a18a4429f6e58678ceb872500a`. The GLB has 393,596 bytes,
1,846 triangles, six material primitives, and no external images or buffers.
The pinned source credits identify Kobi for the model and Razvan Savescu for
supplemental walk and run animation. The binary retains its six embedded clips.
The game renderer plays Idle, Walk and Run. [Pinned source credits](https://github.com/averkij/n4spb/blob/66f38389e69aa0a18a4429f6e58678ceb872500a/assets/characters/CREDITS.md).

| Fingerprint | Value |
| --- | --- |
| Upstream Git blob | `a10bd34c1999bc4a69a9b74f673b770563f83083` |
| File SHA-256 | `e54867aff77830e87fb93bb36a290557baa6dbbf0ed2c575ecf2604599b7a765` |
| Asset license | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

The public `people/NOTICE.txt` contains the attribution and changes. The
runtime instance uses a separate skeleton and materials, retaining shared
geometry and clips across actors. The renderer smooths normals at shared
vertices while retaining sharper seams, and applies a matte finish, shirt color
variants, metric scaling, and speed-based animation blending. The actor's
movement and orientation in the world are set by the caller.
