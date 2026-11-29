# Build the specification website

The generator reads the [overview](../../docs/index.md), the detailed chapters in [docs/spec](../../docs/spec), and the [landmark catalog](../../data/catalogs/landmarks.tsv). All three use UTF-8.

From the repository root, install the Markdown dependency with `python -m pip install Markdown` and run `python tools/docs/build_web.py`. The generator writes `docs/index.html`. Check the fourteen chapter anchors, the 100 catalog entries, and the browser and Windows entry points. Verify the generated page against the published version after deployment.

The generator is licensed under [Apache-2.0](../../licenses/Apache-2.0.txt).
