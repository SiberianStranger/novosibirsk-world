"""Check the visible ordering of layers in ortho semantic ID rasters (top-to-bottom)."""
from collections.abc import Sequence

def reappearing_layer(rows: Sequence, fabric: set[int], underlying: set[int],
                      min_run: int = 2) -> dict:
    """Find skin/leather visible between two runs of cloth on the same image column.

    Pixels above an opening or below a hem are expected. Background or another
    anatomical part terminates the current sequence; disconnected objects cannot
    accidentally be connected by this scan. Input is a preselected garment ROI.
    """
    if min_run < 1 or len(rows) == 0 or not len(rows[0]):
        raise ValueError("expected a nonempty label raster and a positive minimum run")
    width = len(rows[0])
    if any(len(row) != width for row in rows) or fabric.intersection(underlying):
        raise ValueError("expected rectangular rows and disjoint label sets")
    hits, maximum, visible, comparable = [], 0, 0, 0
    for x in range(width):
        previous_fabric = False
        run = 0
        for y, row in enumerate(rows):
            code = row[x]
            if code in underlying:
                visible += 1
                if previous_fabric:
                    run += 1
            elif code in fabric:
                comparable += 1
                if previous_fabric and run >= min_run:
                    hits.append([x, y - run, run])
                    maximum = max(maximum, run)
                run = 0
                previous_fabric = True
            else:
                previous_fabric = False
                run = 0
    return {"status": "unmeasured" if not comparable else "fail" if hits else "pass",
            "maximum_reappearance_px": maximum, "reappearing_runs": hits,
            "underlying_visible_px": visible, "fabric_visible_px": comparable}
