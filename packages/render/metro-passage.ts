import type * as T from 'three';
import { stationFloor, type MetroPortal } from '../simulation/passenger';
import { metroLayout as L } from '../world/metro-layout';
import { MetroMesh } from './metro-mesh';

/** Union the passenger corridors before adding walls: branch junctions remain open. */
export function addMetroPassages(m:MetroMesh,portals:readonly MetroPortal[],base:number,
  stone:T.Material,ceiling:T.Material,metal:T.Material,light:T.Material,fixtures?:{dark:T.Material;indicator:T.Material}) {
  const paths=portals.length?portals.map(p=>p.corridor):[[[0,.2,0],[0,1.2,0],[0,13,-3.25],[0,14,-3.25]]];
  const hw=L.passageWidth/2;
  const rects:{x0:number;x1:number;z0:number;z1:number}[]=[];
  const xs=new Set<number>(),zs=new Set<number>();
  for(const path of paths)for(let i=1;i<path.length;i++){
    const [x,z]=path[i-1],[xx,zz]=path[i],along=Math.abs(xx-x)>Math.abs(zz-z);
    const r={x0:Math.min(x,xx)-(along?0:hw),x1:Math.max(x,xx)+(along?0:hw),
      z0:Math.min(z,zz)-(along?hw:0),z1:Math.max(z,zz)+(along?hw:0)};
    rects.push(r);xs.add(r.x0);xs.add(r.x1);zs.add(r.z0);zs.add(r.z1);
    const span=Math.hypot(xx-x,zz-z),n=Math.max(1,Math.ceil(span/.23));
    if(Math.abs(stationFloor(zz,xx,portals)-stationFloor(z,x,portals))>.01)for(let j=1;j<n;j++)
      (along?xs:zs).add(along?x+(xx-x)*j/n:z+(zz-z)*j/n);
  }
  for(const path of paths)for(let i=1;i<path.length-1;i++){
    const [x,z]=path[i],prev=path[i-1],next=path[i+1];
    if(Math.abs((x-prev[0])*(next[1]-z)-(z-prev[1])*(next[0]-x))<.01)continue;
    rects.push({x0:x-hw,x1:x+hw,z0:z-hw,z1:z+hw});
    xs.add(x-hw);xs.add(x+hw);zs.add(z-hw);zs.add(z+hw);
  }
  zs.add(L.hallStart);zs.add(L.hallEnd);
  const X=[...xs].sort((a,b)=>a-b),Z=[...zs].sort((a,b)=>a-b);
  // The outer corners of a bend lie outside the capsule corridor. Sample their
  // supporting landing on the corresponding centreline, including its grade.
  const level=(x:number,z:number)=>{
    let nearest=Infinity,sampleX=x,sampleZ=z;
    for(const path of paths)for(let i=1;i<path.length;i++){
      const [ax,az]=path[i-1],[bx,bz]=path[i],dx=bx-ax,dz=bz-az;
      const fraction=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz||1)));
      const px=ax+fraction*dx,pz=az+fraction*dz,distance=(px-x)**2+(pz-z)**2;
      if(distance<nearest){nearest=distance;sampleX=px;sampleZ=pz;}
    }
    return stationFloor(sampleZ,sampleX,portals)-base;
  };
  const cells=new Map<string,number>();
  for(let i=0;i<X.length-1;i++)for(let j=0;j<Z.length-1;j++){
    const x=(X[i]+X[i+1])/2,z=(Z[j]+Z[j+1])/2;
    if(z>L.hallStart&&z<L.hallEnd)continue;
    if(rects.some(r=>x>r.x0&&x<r.x1&&z>r.z0&&z<r.z1))cells.set(i+','+j,level(x,z));
  }
  for(const [key,y] of cells){
    const [i,j]=key.split(',').map(Number),x0=X[i],x1=X[i+1],z0=Z[j],z1=Z[j+1];
    const x=(x0+x1)/2,z=(z0+z1)/2,w=x1-x0,d=z1-z0;
    m.box(stone,x,y-.12,z,w,.24,d);
    m.box(ceiling,x,y+3.61,z,w,.13,d);
    for(const [di,dj] of [[-1,0],[1,0],[0,-1],[0,1]]) {
      const adjacent=cells.get((i+di)+','+(j+dj));
      if(adjacent!==undefined){
        if(adjacent>y+.001){
          const rise=adjacent-y;
          m.box(ceiling,x+di*w/2,y+3.61+rise/2,z+dj*d/2,di?.05:w,rise+.13,dj?.05:d);
          m.box(stone,x+di*w/2,y+rise/2-.08,z+dj*d/2,di?.05:w,rise+.14,dj?.05:d);
        }
        continue;
      }
      if((dj===1&&Math.abs(z1-L.hallStart)<.03)||(dj===-1&&Math.abs(z0-L.hallEnd)<.03))continue;
      const xx=x+di*w/2,zz=z+dj*d/2;
      const portalOpening = paths.some((path) => {
        const [[originX, originZ], [innerX, innerZ]] = path;
        const alongX = Math.abs(innerX - originX) > Math.abs(innerZ - originZ);
        return alongX
          ? di !== 0 && di * (innerX - originX) < 0 && Math.abs(xx - originX) < .01 && Math.abs(zz - originZ) < hw
          : dj !== 0 && dj * (innerZ - originZ) < 0 && Math.abs(zz - originZ) < .01 && Math.abs(xx - originX) < hw;
      });
      if (portalOpening) continue;
      m.box(stone,xx,y+1.69,zz,di?.12:w,3.68,dj?.12:d);
      if(d>1 || w>1)m.box(metal,xx-di*.08,y+.88,zz-dj*.08,di?.048:w,.055,dj?.048:d);
    }
  }
  const placedLights=new Set<string>();
  for(const p of paths){
    for(let i=1;i<p.length;i++){
      const [x,z]=p[i-1],[xx,zz]=p[i],len=Math.hypot(xx-x,zz-z);
      if(len<2.5)continue;
      for(let k=1,last=Math.ceil(len/4.2);k<=last;k++){
        const t=(k-.5)/last,a=x+(xx-x)*t,b=z+(zz-z)*t;
        const key=a.toFixed(3)+','+b.toFixed(3);
        if(!placedLights.has(key)){
          m.box(light,a,level(a,b)+3.49,b,1.46,.070,.27);
          placedLights.add(key);
        }
      }
    }
  }
  if(fixtures){
    for(const side of [-1,1]){
      const x=side*1.24,z=4.30,y=level(x,z);
      m.box(metal,x,y+.58,z,.19,1.14,.87);
      m.box(fixtures.dark,x,y+.63,z+.45,.17,.89,.044);
      m.box(fixtures.indicator,x,y+1.16,z,.12,.023,.24);
    }
    // Three narrow passenger lanes with sloping metal balustrades near the mural opening.
    for(const x of [-2.02,-.68,.68,2.02]){
      const a=9.05,b=12.85,ay=level(x,a),by=level(x,b);
      m.quad(metal,[x,ay+.09,a],[x,by+.09,b],[x,by+.79,b],[x,ay+.79,a]);
      m.strip(fixtures.dark,[x,ay+.80,a],[x,by+.80,b],.091,.08);
    }
  }
}
