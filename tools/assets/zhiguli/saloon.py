"""Author a Samara saloon variant from the CC BY 2114 parts and the VAZ-21099 dimension drawing.

Figure 1-1, https://expertvaz.ru/wp-content/uploads/lib/VAZ_21099.pdf
No FBX or CGTrader geometry is read by this module.
"""
from collections import defaultdict
import numpy as np


def saloon(parts):
    out = defaultdict(list)

    def panel(group, color, vertices):
        vertices = np.asarray(vertices, float)
        normal = np.cross(vertices[1]-vertices[0], vertices[2]-vertices[0])
        if np.dot(normal, vertices.mean(0)-[0, .585, 0]) < 0:
            vertices = vertices[::-1]
        triangles = [[0, i, i+1] for i in range(1, len(vertices)-1)]
        out[group].append((np.asarray(vertices, float), np.asarray(triangles, np.int32), color))

    def band(group, color, rings):
        for a, b in zip(rings, rings[1:]):
            for i in range(len(a)-1):
                panel(group, color, [a[i], a[i+1], b[i+1], b[i]])

    def box(group, color, pos, size):
        x, y, z = pos
        a, b, c = np.asarray(size)*.5
        loops = [[(x-a, v, z-c), (x+a, v, z-c), (x+a, v, z+c), (x-a, v, z+c), (x-a, v, z-c)] for v in (y-b, y+b)]
        band(group, color, loops)
        panel(group, color, loops[0][:-1])
        panel(group, color, loops[1][:-1][::-1])

    def bumper(direction, length, stop):
        def row(y, inset):
            return [(x*(1-inset), y, direction*z) for x, z in (
                (-.783, stop), (-.816, length-.14), (-.788, length-.054),
                (-.714, length-.015), (-.43, length-.004), (0, length),
                (.43, length-.004), (.714, length-.015), (.788, length-.054),
                (.816, length-.14), (.783, stop))]
        band('trim', 'black', [row(.285, .08), row(.325, .044), row(.40, .03), row(.426, .002),
                                row(.502, 0), row(.548, .012), row(.565, .04)])
        band('trim', 'darksteel', [row(.501, -.001), row(.519, .003)])
        panel('trim', 'black', row(.565, .04))

    # Rebuild the entire hatch, bumper skins, headlamps and rear clusters. The common
    # door apertures and wheel wells remain anchored to the original Samara platform.
    omit = {106, 115, 116, 130, 142, 143, 145, 146, 230, 231, 233, 241, 243, 245, 247, 252, 312, 321, 322}
    for group, entries in parts.items():
        for xyz, faces, color, node in entries:
            if node in omit: continue
            if group == 'wheel':
                out[group].append((xyz, faces, color))
                continue
            v = xyz.copy()
            x, y, z = v.T
            # Above the waist the roof ends sooner. Below it the quarter panel reaches
            # the new boot shoulder. Keep a continuous belt at the sill of the window.
            rear = np.clip((-z-.90)/.92, 0, 1)
            upper = np.clip((y-.854)/.049, 0, 1)
            if node in {90, 92, 94, 96}:
                upper = np.ones(len(y))
            back = np.maximum(0, -z-1.53)
            z += upper * rear * .366 - (1-upper) * back * .414
            if node in {90, 92, 94, 96}:
                z += .042 * rear
            # The first-generation nose has a higher, straighter leading edge.
            nose = np.clip((z-1.27)/.71, 0, 1)
            y += nose * np.clip((y-.53)/.13, 0, 1) * .055
            z -= nose * .023
            out[group].append((v, faces, color))

    # Rear glazing and C-pillars. Rings use Y-up, +Z forward.
    def window(z, y, half):
        return [(half*u, y+.023*(1-u*u), z-.033*(1-u*u)) for u in (-1, -.5, 0, .5, 1)]
    band('glass', 'glass', [window(-1.029, 1.306, .581), window(-1.543, .941, .671)])
    band('paint', 'white', [window(-.989, 1.362, .592), window(-1.04, 1.30, .589)])
    band('trim', 'black', [window(-1.020, 1.315, .583), window(-1.035, 1.302, .586)])
    for side in (-1, 1):
        def q(x, y, z): return (x * side, y, z)
        band('paint', 'white', [
            [q(.559, 1.337, -1.004), q(.596, 1.297, -.973), q(.644, 1.223, -.982)],
            [q(.584, 1.308, -1.027), q(.619, 1.293, -1.056), q(.664, 1.201, -1.042)],
            [q(.674, .94, -1.548), q(.734, .931, -1.537), q(.765, .875, -1.398)],
        ])
        panel('paint', 'white', [q(.739, .898, -1.356), q(.766, .856, -1.375), q(.82, .784, -2.044),
                                  q(.762, .851, -2.077), q(.714, .938, -1.546)])
        panel('paint', 'white', [q(.795, .766, -1.347), q(.773, .90, -1.386), q(.751, .94, -1.55),
                                  q(.803, .839, -2.08), q(.806, .552, -2.108), q(.796, .55, -1.671)])
    band('paint', 'white', [window(-1.519, .941, .732), window(-1.61, .915, .747),
                             window(-2.057, .864, .76), window(-2.105, .824, .765),
                             window(-2.118, .736, .769), window(-2.118, .503, .787)])
    box('trim', 'black', (0, .63, -2.129), (1.56, .199, .035))
    bumper(-1, 2.19, 1.664)
    box('trim', 'black', (0, .795, -2.142), (.057, .036, .022))
    # Flat rectangular headlamps and a narrow, horizontally slatted grille.
    box('trim', 'black', (0, .634, 1.924), (1.535, .172, .081))
    bumper(1, 2.015, 1.603)
    for i in range(4):
        box('trim', 'darksteel', (0, .587 + i*.031, 1.968), (.66, .012, .014))
    box('trim', 'steel', (0, .644, 1.98), (.055, .049, .01))
    for side in (-1, 1):
        box('trim', 'light', (side*.505, .641, 1.975), (.304, .132, .035))
        box('trim', 'amber', (side*.713, .641, 1.959), (.10, .132, .060))
        box('brake', 'red', (side*.535, .636, -2.147), (.318, .15, .021))
        box('trim', 'amber', (side*.73, .636, -2.147), (.078, .15, .021))
        box('trim', 'light', (side*.403, .643, -2.161), (.056, .107, .011))
        # The square early indicators sit forward of the rounded hatch fender.
        # Bridge this corner down to the lens instead of exposing its black backing.
        band('paint','white',[
            [(side*.617,.755,1.79),(side*.711,.736,1.77),(side*.759,.685,1.745)],
            [(side*.61,.737,1.907),(side*.697,.734,1.91),(side*.764,.67,1.84)],
            [(side*.609,.717,1.964),(side*.704,.719,1.967),(side*.765,.693,1.94)],
        ])
        box('trim', 'amber', (side*.756, .641, 1.9), (.025, .124, .13))
        box('trim', 'black', (side*.77, .614, 1.814), (.026, .104, .128))
        box('trim', 'black', (side*.801, .553, -.018), (.018, .032, 1.747))
    return out
