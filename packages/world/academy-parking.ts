import type {Point,Surface} from './area';

export const academyParkingId='way/25657567';
export const academyIslandWidth=1.32, academyIslandTop=.16;
export function academyParking(surfaces:readonly { id?: Surface['id']; rings: Surface['rings'] }[]){
  const ring=surfaces.find(s=>s.id===academyParkingId)?.rings[0];
  if(!ring)return;
  // Use the actual short end edges, including the earlier P1 clipped end.
  const ends=ring.slice(1).flatMap((b,i)=>{
    const a=ring[i],dx=b[0]-a[0],dz=b[1]-a[1];
    return Math.abs(dx)>7 && Math.abs(dz)<5 ? [{x:(a[0]+b[0])/2,z:(a[1]+b[1])/2,width:Math.hypot(dx,dz)}]:[];
  }).sort((a,b)=>b.z-a.z);
  if(ends.length!==2)return;
  const [south,north]=ends,length=Math.hypot(north.x-south.x,north.z-south.z);
  const dx=(north.x-south.x)/length,dz=(north.z-south.z)/length;
  const at=(along:number,lateral:number):Point=>[south.x+along*dx+lateral*dz,south.z+along*dz-lateral*dx];
  const halfWidth=Math.min(south.width,north.width)/2, start=6, end=length-6;
  const onIsland=(x:number,z:number)=>{
    const u=x-south.x,v=z-south.z,station=u*dx+v*dz;
    return station>=start&&station<=end&&Math.abs(u*dz-v*dx)<=academyIslandWidth/2;
  };
  return {at,onIsland,halfWidth,start,end,yaw:Math.atan2(dx,dz)};
}
