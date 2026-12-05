# Local asset library

The browser catalogue consumes a private `catalogue.json` and relative file paths under the library directory. Keep this directory outside Git and game build inputs. The accompanying viewer owns the comments sidecar. Catalogue generation writes a new index atomically and leaves the sidecar available between runs.

Each entry has a stable ID, original filenames, matching file hashes, source evidence, texture dependencies and zero or more previewable derivatives. See the [catalogue schema](../../tools/assets/library.schema.json). Asset descriptions based on filenames carry low confidence. The `triangles` and `vertices` fields count the unique geometry stored in the GLB mesh table. The `renderedTriangles` and `renderedVertices` fields also include repeated uses by nodes in the default scene.

## Inventory and rights

Supply the selected filenames and known family relationships in the private `intake-evidence.json`. The `screenshots` object maps screenshot numbers to filenames. The optional `families`, `titles`, `tags`, `descriptions`, `failed` and `verifiedSources` fields carry additional evidence.

`library_inventory.py` takes repeatable `--source` directories, `--legacy` for the previous TSV, `--chrome` for the Chrome user-data directory, `--evidence` for the intake record and `--output` for the private library. Relevant rows come from the download tables in a transient snapshot. The snapshot closes before deletion. Provenance retains URL paths and removes query parameters. Originals are copied, verified and stored under their SHA-256. Duplicate aliases resolve to one file. Archive member inventories include member types and CRCs, and retain missing files and failed downloads in the index.

`library_verify_sketchfab.py` checks the public model API and saves the title, author, published time and licence for a matching model ID. A different current label and an unavailable card remain visible in the evidence. For CGTrader and Free3D, record the original item card and the licence actually shown there. The earlier TSV can identify listings and candidate terms for review. [Previous asset intake](downloaded-assets.md).

Public export needs a licence covering the specific distribution. CC BY variants retain the title, author, model link, licence link and a description of changes. NC and SA conditions travel with the original licence. CGTrader Royalty Free permits incorporated use under conditions concerning separate retrieval. Free3D Personal Use and unresolved records are available for local review. [Creative Commons attribution code](https://creativecommons.org/licenses/by/4.0/legalcode.en) · [Creative Commons noncommercial code](https://creativecommons.org/licenses/by-nc/4.0/legalcode.en) · [CGTrader terms](https://help.cgtrader.com/hc/en-us/articles/360015124437-Royalty-Free-License).

## Conversion and checks

1. Install Node 22, Python with Pillow and NumPy, 7-Zip and Blender 4.5 LTS. The local tooling directory holds `@gltf-transform/core@4.5.1`, `@gltf-transform/extensions@4.5.1`, `@gltf-transform/functions@4.5.1`, `meshoptimizer@1.3.0`, `sharp@0.35.6` and `draco3dgltf@1.5.7`. The optional Assimp fallback uses `assimpjs@0.0.10`.
2. Add chosen archive members and material bindings to the private `processing-inputs.json`. Run `library_import.py <library> --blender <exe>`. Supported staged interchange sources use the standard Blender FBX, OBJ, BLEND and glTF importers. The importer stages only selected files, validates archive CRCs and reports unresolved texture paths for each model.
3. Run `library_build.py <library>` for a normalizing pass. Run `library_pack_large.py <library>` for a large embedded GLB before building its packed import. Each conversion records source and derivative metrics. The filenames, rights and original bytes remain in the catalogue beside the derived assets.
4. Run `library_check.py <library>` to verify original hashes, variant paths, sizes and available GLB metrics and match all screenshot filenames against catalogue aliases.

Run demanding batches through the workstation's `asset-convert` budget. Each converter updates a per-job record after writing a result. Target a single entry with `--asset`. Use `--imports-only` to process completed staged imports, `--catalogue-only` to refresh available variants or `--skip-failed` to continue around a conversion that needs a different importer or staging plan.

For a large static scene, `library_partition.py` can slice GLB file ranges by primitive and run pinned gltfpack on each part. `library_assemble.py` collects the optimized scene fragments and checks their aggregate bounds against the partitioned original. Supply the gltfpack executable and keep the receipt alongside the assembly. [gltfpack documentation](https://github.com/zeux/meshoptimizer/blob/master/gltf/README.md).

Regular outputs use glTF 2.0, Y up, and a ground-centred pivot. Imported units come from the source convention or an explicit per-model scale. Verify the actual dimensions against a measured reference before placement. Scene grouping, skinning and clips stay available in normalized models. Class-specific image limits and simplification error bounds preserve more details on architecture and large objects. Use `library_preview.mjs <tooling> <first-glb> <second-glb> <png>` for neutral three-angle geometry plates and projected silhouette intersection-over-union. Check transparent surfaces, textures and clips in the browser viewer.
