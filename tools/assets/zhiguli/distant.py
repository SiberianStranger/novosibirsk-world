"""Closed distant car envelopes measured from the near meshes, in axle coordinates."""
from collections import defaultdict
import numpy as np


def shell(model, wheel):
    classic = model == '2101'
    hatch = model == '2114'
    width = .802 if classic else .819
    axle = 1.212 if classic else 1.232
    # Independent overhang, waist, roof and pillar samples preserve all three silhouettes.
    # Each column describes matching points on the window sill and roof gutter.
    if classic:
        belt = [(-2.19,.79),(-1.95,.853),(-1.51,.898),(.76,.932),(1.56,.855),(1.73,.795)]
        columns = [(-1.51,-1.15,1.286),(-1.39,-1.065,1.347),
                   (-.32,-.32,1.412),(-.26,-.26,1.412),(.55,.27,1.386),(.76,.385,1.336)]
        bumpers = (-2.25,1.805)
    elif hatch:
        belt = [(-1.96,.81),(-1.81,.947),(-1.3,.917),(.89,.93),(1.50,.837),(1.966,.704)]
        columns = [(-1.81,-1.213,1.31),(-1.55,-1.125,1.35),(-1.025,-.953,1.368),
                   (-.972,-.903,1.37),(-.292,-.266,1.378),(-.224,-.199,1.377),(.702,.265,1.348),(.89,.35,1.327)]
        bumpers = (-2.046,2.07)
    else:
        # Calibrated 87-Motors nodes 114, 152, 216, 215, 147 and 85.
        # Heights include the crown added by loft() below.
        belt = [(-2.09,.885),(-1.8,.930),(-1.63,.95),(-1.3,.914),(.89,.925),
                (1.12,.896),(1.43,.8515),(1.75,.7875),(1.83,.7657),(1.89,.705)]
        columns = [(-1.63,-1.13,1.321),(-1.354,-1.02,1.356),(-1.02,-.94,1.358),
                   (-.966,-.89,1.36),(-.292,-.266,1.375),(-.224,-.199,1.375),(.702,.25,1.361),(.89,.33,1.327)]
        bumpers = (-2.19,2.015)
    out = defaultdict(list)
    out['wheel'] = wheel
    def quad(a, b, c, d, color='white', group='paint'):
        v = np.array([a, b, c, d], float)
        normal = np.cross(v[1]-v[0], v[2]-v[0])
        if np.dot(normal, v.mean(0)-[0,.68,0]) < 0:
            v = v[::-1]
        out[group].append((v, np.array([[0,1,2],[0,2,3]],np.int32), color))

    def strip(row0, row1, color='white', group='paint'):
        for i in range(len(row0)-1):
            quad(row0[i],row0[i+1],row1[i+1],row1[i],color,group)

    def box(x, y, z, w, h, length, color, group='trim'):
        x0,x1 = x-w/2, x+w/2
        z0,z1 = z-length/2, z+length/2
        rings = [[(x0,v,z0),(x1,v,z0),(x1,v,z1),(x0,v,z1)] for v in (y-h/2,y+h/2)]
        strip(rings[0]+rings[0][:1], rings[1]+rings[1][:1], color, group)
        for ring in rings: quad(*ring,color,group)

    def waist(z): return np.interp(z, *zip(*belt))
    def side(z):
        return width - .058*max(0, (belt[0][0]+.39-z)/.39, (z-belt[-1][0]+.39)/.39)
    def sill(z): return side(z)-.046, waist(z), z
    def loft(w, h, z, rise):
        return [(w*u,h+rise*(1-u*u),z) for u in (-1,-.85,-.46,0,.46,.85,1)]

    # Cut the two arches directly into the outer wall and return the edge into the wheel well.
    stations = {z:.299 for z, _ in belt}
    stations.update({z:.299 for z, _, _ in columns})
    for centre in [-axle, axle]:
        for angle in np.linspace(0, np.pi, 13):
            stations[centre+.345*np.cos(angle)] = .299+.354*np.sin(angle)
    for z in stations:
        dz = abs(abs(z)-axle)
        if dz < .345:
            stations[z] = .299+.354*np.sqrt(1-(dz/.345)**2)
    rings = []
    for z, base in sorted(stations.items()):
        w = side(z)
        rim = [(w-.034,base,z),(w-.009,max(base+.016,.47),z),(w,max(base+.03,.675),z),sill(z)]
        rings.append(([(-x,y,z) for x,y,z in rim[::-1]],rim))
    for (a,b),(c,d) in zip(rings,rings[1:]):
        strip(a,c)
        strip(b,d)
        for p,q in [(a[-1],c[-1]),(b[0],d[0])]:
            quad(p,q,(q[0]*.65,q[1],q[2]),(p[0]*.65,p[1],p[2]),'black','trim')
            if max(p[1],q[1]) > .3:
                quad((p[0]*.65,p[1],p[2]),(q[0]*.65,q[1],q[2]),
                     (q[0]*.65,.296,q[2]),(p[0]*.65,.296,p[2]),'black','trim')
        quad((a[-1][0]*.65,.299,a[0][2]),(b[0][0]*.65,.299,b[0][2]),
             (d[0][0]*.65,.299,d[0][2]),(c[-1][0]*.65,.299,c[0][2]),'black','trim')
    # Continuous window columns. No independently simplified glass or unpaired pillar edge.
    roof = [loft(.568 if classic else .574, y, z, .024) for _,z,y in columns]
    for i, (a,b) in enumerate(zip(roof,roof[1:])):
        strip(a,b)
        glass = i % 2 == 1
        for k in (0,-1):
            p = np.array(sill(columns[i][0]))
            q = np.array(sill(columns[i+1][0]))
            if k == 0:
                p[0] *= -1
                q[0] *= -1
            quad(p,q,b[k],a[k], *(['glass','glass'] if glass else ['white','paint']))
    for i,left in [(0,rings[0][0]),(-1,rings[-1][0])]:
        z = belt[i][0]
        cap = loft(*sill(z),.012)
        for a,b in zip(left,left[1:]):
            strip(loft(abs(a[0]),a[1],z,.012 if a == left[0] else 0),loft(abs(b[0]),b[1],z,0))
        limits = sorted({z,columns[i][0]} | {x for x in stations if min(z,columns[i][0]) < x < max(z,columns[i][0])})
        if i == -1: limits.reverse()
        for x in limits[1:]:
            row = loft(*sill(x),.012)
            strip(cap,row)
            cap = row
        for j in range(len(cap)-1):
            pane = 0 < j < len(cap)-2
            quad(cap[j],cap[j+1],roof[i][j+1],roof[i][j], *(['glass','glass'] if pane else ['white','paint']))
        sign = -1 if i == 0 else 1
        edge = bumpers[i]
        box(0,.423,edge-sign*.076,1.585,.117 if classic else .188,.152,
            'steel' if classic else 'black' if not hatch else 'white', 'paint' if hatch else 'trim')
        box(0,.444,edge+sign*.004,.48,.098,.012,'light')
    if hatch:
        box(0,.944,-1.836,1.39,.044,.157,'white','paint')
    front,rear = belt[-1][0],belt[0][0]
    if hatch:
        # The 2114 has a narrow upper slot and a painted bridge to the bumper.
        box(0,.561,front+.018,1.429,.105,.07,'white','paint')
        box(0,.633,front+.025,.594,.037,.043,'black')
        box(0,.47,front+.109,.73,.05,.018,'black')
    else:
        box(0,.625,front+.012,1.435,.183,.034,'black')
    for side_sign in (-1,1):
        if classic:
            for a,b in zip(np.linspace(0,np.pi*2,13)[:-1],np.linspace(0,np.pi*2,13)[1:]):
                def lamp(t,r):return (side_sign*.564+np.cos(t)*r,.633+np.sin(t)*r,front+.039)
                quad(lamp(a,.102),lamp(b,.102),lamp(b,.001),lamp(a,.001),'light','trim')
        elif hatch:
            def lens(x,y): return (side_sign*x,y,front+.053-.077*(x-.28))
            quad(lens(.29,.613),lens(.345,.708),lens(.618,.697),lens(.65,.613),'light','trim')
        else:
            def lens99(x,y): return (side_sign*x,y,1.955-.045*(x-.29)-.10*(y-.59))
            quad(lens99(.29,.59),lens99(.29,.751),lens99(.63,.746),lens99(.63,.59),'light','trim')
        box(side_sign*.687,.625,front+.035,.077,.118,.016,'amber')
        box(side_sign*.54,.63,rear-.018,.333,.149,.038,'red','brake')
        box(side_sign*.713,.63,rear-.018,.056,.149,.039,'amber')
        for z in (-.97,-.21):
            box(side_sign*(width-.015),.784,z,.034,.024,.126,'steel')
    for y in (() if hatch else (.568,.603,.638,.673)):
        box(0,y,front+.034,.91 if classic else .582,.012,.015,'steel' if classic else 'darksteel')
    return out
