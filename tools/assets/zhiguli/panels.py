"""Panel-specific retopology in the same Y-up, axle-centred metres as the source parts."""
import numpy as np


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
