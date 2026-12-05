import * as T from 'three';
import { type Point, type Square, type StreetMap } from '../world/area';
import { streetLevels } from '../world/street-levels';
import { DetailBatch } from './district-batch';

// The hotel entrance and the two crossings are visible together in the dated
// 2017 reference. Rail endpoints approximate the frontage openings in it.
const crossings = ['way/350621290','way/350621300'];
const rails: [Point,Point][] = [
  [[231.3,-240.1],[245.1,-242.4]],
  [[259.4,-245.2],[272.8,-247.4]],
];
const bollards: Point[] = [[224.5,-264.4],[226.3,-264.7],[228.1,-265.0],[229.9,-265.4]];

export function makeOperaStreetDetails(world: Square, map: StreetMap) {
  const batch=new DetailBatch();
  const steel=new T.MeshStandardMaterial({color:0x828b8a,roughness:.80});
  const lens=new T.MeshStandardMaterial({color:0x34383a,roughness:.62});
  const enamel=new T.MeshStandardMaterial({color:0x345c90,roughness:.73});
  const cream=new T.MeshStandardMaterial({color:0xe0e1d6,roughness:.86});
  const paint=new T.MeshStandardMaterial({color:0xd6d3c6,roughness:.98});
  const surface=(x:number,z:number)=>map.elevation(x,z);
  const box=(m:T.Material,x:number,y:number,z:number,size:[number,number,number],yaw=0)=>
    batch.box(m,[x,surface(x,z)+y,z],size,yaw);

  for(const [[ax,az],[bx,bz]] of rails){
    const dx=bx-ax,dz=bz-az,length=Math.hypot(dx,dz),yaw=Math.atan2(-dz,dx);
    const x=(ax+bx)/2,z=(az+bz)/2;
    if(!map.open(x,z,.12)||map.ground(x,z)==='asphalt')continue;
    for(const height of [.34,.73])box(steel,x,height,z,[length,.036,.052],yaw);
    const count=Math.ceil(length/2.15);
    for(let i=0;i<=count;i++){
      const t=i/count;
      box(steel,ax+t*dx,.39,az+t*dz,[.068,.78,.066],yaw);
    }
  }
  for(const [x,z] of bollards){
    if(!map.open(x,z,.15)||map.ground(x,z)==='asphalt')continue;
    batch.add(lens,new T.CylinderGeometry(.073,.088,.71,8),[x,surface(x,z)+.355,z]);
    batch.add(steel,new T.CylinderGeometry(.075,.075,.065,8),[x,surface(x,z)+.665,z]);
  }
  for(const way of world.paths.filter(p=>crossings.includes(p.id))){
    const [ax,az]=way.points[0], [bx,bz]=way.points.at(-1)!;
    const dx=bx-ax,dz=bz-az,length=Math.hypot(dx,dz),yaw=Math.atan2(dx,dz);
    const eligible=(x:number,z:number)=>map.ground(x,z)==='asphalt'&&surface(x,z)>=streetLevels.road-.005;
    for(let run=.6;run<length-.45;run+=.73){
      const x=ax+(run/length)*dx,z=az+(run/length)*dz;
      const sideX=dz/length*1.32,sideZ=-dx/length*1.32;
      if(!eligible(x,z)||!eligible(x+sideX,z+sideZ)||!eligible(x-sideX,z-sideZ))continue;
      box(paint,x,.012,z,[2.65,.004,.39],yaw);
    }
    for(const [x,z,y] of [[ax+dz/length*1.8,az-dx/length*1.8,yaw],[bx-dz/length*1.8,bz+dx/length*1.8,yaw+Math.PI]]){
      if(!map.open(x,z,.12)||map.ground(x,z)==='asphalt')continue;
      box(steel,x,1.45,z,[.055,2.9,.055]);
      box(enamel,x,2.67,z,[.59,.59,.052],y);
      const triangle=new T.Shape([new T.Vector2(-.223,-.173),new T.Vector2(.223,-.173),new T.Vector2(0,.234)]);
      const at=(d:number,h:number)=>[x+Math.sin(y)*d,surface(x,z)+2.67+h,z+Math.cos(y)*d] as [number,number,number];
      batch.add(cream,new T.ShapeGeometry(triangle),at(.030,0),y);
      // A dark walking figure and a striped base belong to the blue plate.
      batch.add(lens,new T.CircleGeometry(.035,8),at(.034,.066),y);
      batch.add(lens,new T.PlaneGeometry(.036,.107),at(.033,-.021),y+.02);
      batch.box(lens,at(.034,-.107),[.123,.024,.014],y);
      for(const step of [-.117,0,.117]){
        const stripe=at(.034,-.145);
        stripe[0]+=Math.cos(y)*step; stripe[2]-=Math.sin(y)*step;
        batch.box(lens,stripe,[.054,.014,.016],y);
      }
    }
  }
  const group=batch.finish('Opera perimeter period street fittings');
  for(const child of group.children){
    if((child as T.Mesh).material===paint)child.castShadow=false;
  }
  return group;
}
