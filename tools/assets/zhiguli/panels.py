"""Panel-specific retopology in the same Y-up, axle-centred metres as the source parts."""
import numpy as np
from scipy.interpolate import PchipInterpolator


def bonnet(saloon, lod):
    # Measured upper skin of node 251. The lower reinforcing sheet is not visible.
    # Tabulate along the centreline and carry the fender seam around each headlamp.
    z = np.array([.84, .92, 1, 1.1, 1.2, 1.4, 1.6, 1.8, 1.85, 1.90, 1.93, 1.95, 1.97, 1.98])
    h = np.array([.97, .94, .927, .916, .9025, .8734, .8349, .7795, .7622, .7412, .725, .7099, .686, .653])
    crown = PchipInterpolator(z, h)
    seam = PchipInterpolator([0, .29, .36, .50, .58, .633, .66],
                             [1.979, 1.967, 1.932, 1.892, 1.867, 1.824, 1.798])
    nx = 10 if lod else 18
    stations = np.array([0, .045, .13, .24, .38, .54, .68, .78, .86, .92, .96, .98, .993, 1])
    if lod: stations = stations[[0, 2, 4, 6, 8, 10, 11, 12, 13]]
    if saloon: stations = np.linspace(0, 1, 7 if lod else 11)
    pts = []
    for t in stations:
        for u in np.linspace(-1, 1, 2*nx+1):
            a = abs(u)
            x = u * (.699 - .062*t)
            rear = .899 - .025*a*a
            front = 1.954 - .052*a**4 if saloon else float(seam(abs(u*.637)))
            depth = rear + t*(front-rear)
            if saloon:
                y = .945 - .178*(depth-.88) - .026*x*x
            else:
                shoulder = np.clip((a - .79 + t*.145)/.21, 0, 1)
                y = float(crown(depth)) - .012*x*x - (.009+.013*t)*shoulder
                if depth > 1.79 and a > .43:
                    y = max(y, .721 - .009*a - .025*(depth-1.86))
            pts.append([x, y, depth])
    pts = np.array(pts)
    # Fold the front lip under the top without area-weighting its normals into the crown.
    edge = pts[-(2*nx+1):].copy()
    edge[:,1] = (.71 if saloon else .643) + (.014 if saloon else .044) * np.clip((np.abs(edge[:,0])-.268)/.06, 0, 1)
    edge[:,2] -= .003
    pts = np.vstack([pts, edge])
    step = 2*nx+1
    indices = []
    for j in range(len(stations)):
        for i in range(2*nx):
            k = j*step + i
            indices.extend([[k,k+step,k+1], [k+1,k+step,k+step+1]])
    return pts, np.array(indices, dtype=np.int32), 'white'


def radiator():
    def strip(y, height, z, width, color):
        x = np.linspace(-width, width, 9)
        pts = np.array([(s, v, z-.11*s*s) for v in (y, y+height) for s in x])
        indices = [[i,i+1,i+9] for i in range(8)] + [[i+1,i+10,i+9] for i in range(8)]
        return pts, np.array(indices), color
    return [strip(.598,.068,1.972,.301,'black'),
            strip(.621,.006,1.982,.293,'darksteel'),strip(.642,.006,1.982,.293,'darksteel')]


def split_normals(points, faces):
    # Corner-angle weighting and crease separation prevent the underside, material
    # returns and neighbouring narrow bevels from denting broad smooth panels.
    points = np.asarray(points)
    faces = np.asarray(faces).astype(np.int32)
    a,b,c = points[faces].transpose(1,0,2)
    raw = np.cross(b-a, c-a)
    size = np.linalg.norm(raw,axis=1)
    keep = size > 1.e-10
    faces = faces[keep]
    normal = raw[keep] / size[keep,None]
    corners = points[faces]
    u = np.roll(corners,1,axis=1)-corners
    v = np.roll(corners,-1,axis=1)-corners
    angle = np.arctan2(np.linalg.norm(np.cross(u,v),axis=2),np.sum(u*v,axis=2)).ravel()
    verts = faces.ravel()
    face_n = np.repeat(normal,3,axis=0)
    # Sort once and only compare corners that really share a vertex.
    order = np.argsort(verts,kind='stable')
    groups = np.bincount(verts,minlength=len(points))
    starts = np.cumsum(groups)-groups
    n = np.zeros_like(face_n)
    for j in range(int(groups.max(initial=0))):
        candidates = np.flatnonzero(groups[verts]>j)
        other = order[starts[verts[candidates]]+j]
        use = (face_n[candidates]*face_n[other]).sum(1) > .66
        n[candidates[use]] += face_n[other[use]] * angle[other[use],None]
    n /= np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1.e-10)
    _, index, remap = np.unique(np.column_stack([verts,np.rint(n*4096)]).astype(np.int32),
                                axis=0, return_index=True, return_inverse=True)
    return points[verts[index]], remap.reshape(-1,3), n[index]


def door_skin(xyz, triangles):
    # Exterior transverse sections through the four original door stampings. Keep
    # the rolled waist, pressed rub strip and recessed lower return distinct.
    v = xyz.copy()
    x,y,z = v.T
    section = PchipInterpolator(
        [.294,.31,.34,.39,.42,.46,.50,.516,.53,.54,.56,.577,.63,.68,.75,.81,.85,.884,.905],
        [.766,.772,.782,.798,.810,.816,.821,.823,.834,.834,.831,.828,.830,.829,.818,.800,.787,.769,.759])
    outer = (np.abs(x)>.738) & (y>.299) & (y<.885)
    width = section(np.clip(y,.294,.905)) - .022*(z-.04)**2 - .005*np.maximum(0,z)
    skin = outer & (np.abs(x)>width-.022)
    x[skin] = np.sign(x[skin])*width[skin]
    return v, triangles


def soft_door_normals(xyz, normals):
    # Long thin triangles around the stampings should not weight the outer
    # panel's shading. Fit the tangent of the measured section continuously.
    x,y,z = xyz.T
    mask = (np.abs(x)>.75)&(y>.315)&(y<.88)&(z>-.986)&(z<.739)&(np.abs(normals[:,0])>.62)
    gy = np.interp(y[mask], [.31,.375,.41,.44,.492,.516,.53,.538,.566,.59,.63,.69,.75,.81,.88],
                  [.31,.35,.38,.16,.11,.12,.16,-.1,-.12,.04,0,-.07,-.23,-.29,-.38])
    slope = np.column_stack((np.sign(x[mask]),-gy,.044*(z[mask]-.04)))
    slope *= np.sign((normals[mask]*slope).sum(axis=1))[:,None]
    normals[mask] = slope / np.maximum(np.linalg.norm(slope,axis=1,keepdims=True),1.e-10)


def clear_window_apertures(xyz, faces, classic):
    # QEM may bridge an open boundary with one large face. Discard only triangles
    # that intrude into the glass spans. Keep pillars, headrests and short edge trim.
    tri = xyz[faces]
    centre = tri.mean(1)
    x,y,z = centre.T
    span = np.ptp(tri,axis=1)
    large = (span[:,0]>.215)|(span[:,2]>.275)
    if classic:
        front = (z>.265)&(z<.8)&(y>1.015)&(np.abs(x)<.54)
        rear = (z<-.945)&(z>-1.64)&(y>.963)&(np.abs(x)<.565)
        side = (np.abs(x)>.54)&(z>-.974)&(z<.47)&(y>.958)
    else:
        front = (z>.245)&(z<.91)&(y>.983)&(np.abs(x)<.555)
        rear = (z<-1.12)&(z>-1.833)&(y>.985)&(np.abs(x)<.548)
        side = (np.abs(x)>.535)&(z>-1.405)&(z<.595)&(y>.96)
    cut = large & (front|rear|side) & (y<1.294) & (span[:,1]>.095)
    return faces[~cut]


def door_handles():
    # Two small cast pull handles per side, following the door crown and fore/aft taper.
    for sign in (-1, 1):
        for z in (-.91, -.127):
            w = .807 - .022*(z-.04)**2
            rows = []
            for u, depth in [(-.081, .001),(-.069,.017),(.062,.018),(.081,.003)]:
                rows.extend([(sign*(w+depth+dx), .777+dy, z+u)
                             for dx,dy in [(0,-.013),(.004,.006),(-.003,.015),(-.015,.011),(-.015,-.013)]])
            faces = []
            for i in range(3):
                for j in range(4):
                    k=5*i+j
                    faces.extend([[k,k+1,k+5],[k+5,k+1,k+6]])
            yield np.array(rows),np.array(faces),'darksteel'
