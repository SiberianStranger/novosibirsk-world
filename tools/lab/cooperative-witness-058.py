"""Check independent period-photo witnesses against the Co-operative façade cuts.

Pass the local catalogue's review-previews folder and a local output folder.
The camera is aligned on central masonry corners and the storefront belt.
Witness points use different observed window edges in the registered plane.
"""

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw


AVENUE = ((192, 0), (966, 0), (966, 249), (192, 249))
SQUARE = ((88, 0), (756, 0), (756, 246), (88, 246))
SQUARE_PIERS = ((291, 70), (505, 70), (505, 245), (291, 245))
SQUARE_OBLIQUE_SPAN = ((239.7, 108.3), (383.5, 32.1))
AVENUE_PICKS = ((342, 73), (458, 162), (489, 72), (604, 162),
                (633, 73), (747, 162), (779, 182), (820, 245))
SQUARE_PICKS = ((228, 71), (285, 146), (336, 71), (391, 146),
                (442, 71), (498, 146), (547, 165), (604, 244))

# Each preview is 1200 pixels wide. Registration (four masonry corners) and
# witness points (eight sash corners) are marked independently on the photos.
SURVEYS = (
    ('avenue-2020', 13, AVENUE, ((234, 32), (942, 37), (957, 266), (224, 265)),
     AVENUE_PICKS, ((358, 99), (474, 181), (500, 100), (608, 185),
                     (637, 101), (746, 187), (775, 202), (818, 261))),
    ('avenue-2022', 14, AVENUE, ((174, 76), (732, 74), (732, 269), (160, 246)),
     AVENUE_PICKS, ((260, 125), (341, 189), (365, 125), (453, 192),
                     (475, 125), (562, 198), (588, 204), (622, 249))),
    ('avenue-oblique-2025', 15, AVENUE, ((591, 1), (954, 103), (951, 269), (601, 240)),
     AVENUE_PICKS, ((692, 91), (746, 174), (767, 111), (820, 191),
                     (835, 132), (881, 203), (894, 216), (923, 265))),
    ('square-2020', 3, SQUARE, ((300, 34), (882, 29), (883, 274), (299, 268)),
     SQUARE_PICKS, ((413, 94), (455, 164), (513, 94), (550, 166),
                     (605, 93), (650, 165), (698, 189), (749, 269))),
    # The projecting wing ledges do not share the window plane in this
    # perspective. Register the two coplanar upper and lower pier edges.
    ('square-oblique-2025', 15, SQUARE_PIERS, ((274.1, 132), (319.1, 113), (313.7, 233.2), (268.1, 239.2)),
     SQUARE_PICKS, ((265.3, 135.2), (271, 177.5), (285.1, 126.9), (293.1, 170.4),
                     (306.8, 117.9), (315, 162.8), (328.4, 176.4), (339.5, 231))),
)


def homography(plane, photo):
    equations = []
    values = []
    for (x, y), (u, v) in zip(plane, photo):
        equations.extend([(x, y, 1, 0, 0, 0, -u * x, -u * y),
                          (0, 0, 0, x, y, 1, -v * x, -v * y)])
        values.extend([u, v])
    return np.append(np.linalg.solve(equations, values), 1).reshape(3, 3)


def score(name, photo_id, plane, registration, model, observed, source, output):
    matrix = homography(plane, registration)
    projected = np.asarray([matrix @ (x, y, 1) for x, y in model])
    predicted = projected[:, :2] / projected[:, 2:]
    span_left, span_right = SQUARE_OBLIQUE_SPAN if name == 'square-oblique-2025' else registration[:2]
    span = float(np.linalg.norm(np.subtract(span_left, span_right)))
    residual = np.linalg.norm(predicted - observed, axis=1) / span
    image = Image.open(source / f'{photo_id:02}.jpg').convert('RGB')
    if image.width != 1200:
        raise ValueError(f'{photo_id}: expected the catalogued 1200-pixel preview')
    draw = ImageDraw.Draw(image)
    draw.line((*registration, registration[0]), fill='#f0bf46', width=1)
    for (a, b), (x, y), error in zip(observed, predicted, residual):
        color = '#6cff9b' if error <= .02 else '#ff7864'
        draw.line([(a, b), (x, y)], fill=color, width=2)
        draw.ellipse((a - 2, b - 2, a + 2, b + 2), fill='#fff4d8')
        draw.rectangle((x - 2, y - 2, x + 2, y + 2), outline=color)
    image.save(output / f'{name}.png')
    return {'id': name, 'source': photo_id, 'registration': registration,
            'spanPixels': round(span, 2), 'withinTwoPercent': int(np.sum(residual <= .02)),
            'residualPercent': [round(100 * float(error), 2) for error in residual]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('previews', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    scores = [score(*survey, args.previews, args.output) for survey in SURVEYS]
    report = json.dumps(scores, ensure_ascii=False, indent=2)
    (args.output / 'measurement.json').write_text(report + '\n', encoding='utf-8')
    print(report)


if __name__ == '__main__':
    main()
