import * as T from 'three';
import type { StationVector } from '../world/station-corridor';
import { StationMesh } from './station-mesh';

export function bankTube(mesh: StationMesh,a: StationVector,b: StationVector,radius:number,color:number,sides=6) {
  const axis=new T.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
  if(axis.lengthSq()<1e-9)return;
  axis.normalize();
  const ref=Math.abs(axis.y)<.92?new T.Vector3(0,1,0):new T.Vector3(1,0,0);
  const u=new T.Vector3().crossVectors(axis,ref).normalize(), v=new T.Vector3().crossVectors(axis,u);
  const points = Array.from({ length:sides },(_,i)=>{
    const t=i/sides*Math.PI*2;
    return u.clone().multiplyScalar(Math.cos(t)*radius).addScaledVector(v,Math.sin(t)*radius);
  });
  const position = (p:StationVector, offset:T.Vector3):StationVector =>
    [p[0]+offset.x,p[1]+offset.y,p[2]+offset.z];
  for(let i=0;i<sides;i++){
    const p=points[i],q=points[(i+1)%sides];
    mesh.face([position(a,p),position(a,q),position(b,q),position(b,p)],color);
  }
}
