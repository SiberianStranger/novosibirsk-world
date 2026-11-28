"""Periodic square plaza pavers. Four quarter-fans share one corner.
Each 512px atlas contains four complete circles, sixteen nominal 0.5m pavers.
The actual panorama stays in the local visual-reference collection.
"""
from pathlib import Path
import math
import random
from PIL import Image, ImageDraw

root=Path(__file__).resolve().parents[2]
folder=root/'apps/web/public/scenery'
rng=random.Random(8317)
size, cell=512,128
surface=Image.new('RGB',(size,size))
pix=surface.load()
tones=[[rng.uniform(-6,5) for _ in range(4)] for _ in range(4)]
for y in range(size):
    for x in range(size):
        # The centre is at one common junction of four square slabs.
        lx=x%256-128+.5
        ly=y%256-128+.5
        radius=math.hypot(lx,ly)
        ring=math.floor(radius/14)
        arc=abs((radius+7)%14-7)
        theta=math.atan2(abs(ly),abs(lx))
        count=max(1,ring*2+1)
        radial_joint=abs((theta/(math.pi/2)*count+.5*(ring%2)+.5)%1-.5)*radius*(math.pi/2)/count
        groove=min(arc,radial_joint)
        stamp=min(1,max(0,1-groove/1.35))
        seam=min(x%cell,cell-1-x%cell,y%cell,cell-1-y%cell)
        joint=max(0,1-seam/1.55)
        variation=3*math.cos(2*math.pi*x/size)*math.sin(4*math.pi*y/size)
        v=143+tones[y//cell][x//cell]+variation+rng.gauss(0,4.2)-12*stamp-22*joint
        if 1.5<arc<2.4:v+=2.5
        v=max(0,min(253,round(v)))
        pix[x,y]=(v,v+1,v+2)
draw=ImageDraw.Draw(surface,'RGBA')
# Sparse hairlines and grit remain subdued at a normal walking distance.
for ix,iy in [(0,1),(3,3)]:
    x=ix*cell+rng.randint(26,100);y=iy*cell+5
    for _ in range(8):
        nx=x+rng.randint(-4,5);ny=y+rng.randint(4,9)
        draw.line((x,y,nx,ny),fill=(69,67,62,115),width=1);x,y=nx,ny
for _ in range(22):
    x=rng.randrange(size);y=rng.randrange(4)*cell+rng.randint(-1,1)
    draw.ellipse((x,y,x+3,y+1),fill=(87,81,62,100))
surface.save(folder/'square-stone.jpg',quality=88,optimize=True)
