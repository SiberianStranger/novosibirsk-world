"""Build a reproducible rectilinear game-camera URL from a documented pose."""
import argparse
from math import atan, degrees, radians, tan
from urllib.parse import urlencode
from pyproj import Proj, Transformer

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for option in ('lon','lat','heading','pitch','hfov','height'):
        parser.add_argument('--'+option, type=float, required=True)
    parser.add_argument('--width',type=int,required=True)
    parser.add_argument('--pixels-high',type=int,required=True)
    parser.add_argument('--base',default='http://localhost:5174/play/')
    args=parser.parse_args()
    if args.width<1 or args.pixels_high<1 or not 10<=args.hfov<=150:
        parser.error('Invalid rectilinear viewport')
    project=Transformer.from_crs('EPSG:4326','EPSG:32644',always_xy=True)
    easting,northing=project.transform(args.lon,args.lat)
    convergence=Proj('EPSG:32644').get_factors(args.lon,args.lat).meridian_convergence
    params={'survey':1,'x':round(easting-622720,4),'z':round(6099712-northing,4),
        'height':args.height,'heading':round((args.heading-convergence)%360,7),
        'pitch':args.pitch,'hfov':args.hfov}
    print(args.base+'?'+urlencode(params))
    vfov=degrees(2*atan(tan(radians(args.hfov)/2)*args.pixels_high/args.width))
    print(f'Viewport {args.width} x {args.pixels_high}, vertical FOV {vfov:.4f} deg, grid convergence {convergence:.5f} deg')
if __name__=='__main__':
    main()
