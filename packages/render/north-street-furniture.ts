import * as T from 'three';
import type { Point, Way } from '../world/area';

type Road = Way & {tags?:Record<string,string>;osmId?:string};
export interface NorthCorridor {
  roads:Road[];
  paths?:Way[];
  rail?:Road[];
  points:{kind:string;position:Point;tags?:Record<string,string>}[];
  utilities:{id:string;points:Point[];tags?:Record<string,string>}[];
}
type Piece='paint'|'pole'|'cable'|'lamp'|'trunk'|'foliage';
type V3=[number,number,number];
type Part={kind:Piece;a:V3;b:V3;w:number;d:number};
const cell=120;
const ringIds=new Set(['23337115','97949090','97949094','97949095','157849285','157868757','157868758','309970150']);
const axisY=new T.Vector3(0,1,0);

function sample(points:Point[],step:number,visit:(x:number,z:number,dx:number,dz:number)=>void){
  let ahead=step/2;
  for(let i=1;i<points.length;i++){
    const [x,z]=points[i-1],[bx,bz]=points[i],len=Math.hypot(bx-x,bz-z);
    if(len<.01)continue;
    const dx=(bx-x)/len,dz=(bz-z)/len;
    for(;ahead<len;ahead+=step)visit(x+dx*ahead,z+dz*ahead,dx,dz);
    ahead-=len;
  }
}

export function northStreetFurniture(data:NorthCorridor){
  const bins=new Map<string,Part[]>();
  function add(kind:Piece,a:V3,b:V3,w:number,d=w){
    const key=Math.floor((a[0]+b[0])/(2*cell))+','+Math.floor((a[2]+b[2])/(2*cell));
    let bin=bins.get(key);
    if(!bin)bins.set(key,bin=[]);
    bin.push({kind,a,b,w,d});
  }
  const roadsByShape=new Map<string,Road>();
  for(const r of data.roads){
    if(!r.points.length || r.points.every(p=>p[1]>-340))continue;
    if(!['primary','secondary','tertiary','trunk'].includes(r.kind))continue;
    const rid=(r.osmId??r.id).match(/\d+/)?.[0]??'';
    roadsByShape.set(rid,r);
    const lanes=Math.min(8,Number.parseInt(r.tags?.lanes??r.lanes??'0',10));
    if(lanes>=2){
      sample(r.points,9,(x,z,dx,dz)=>{
        for(let i=1;i<lanes;i++){
          const offset=r.width*(i/lanes-.5);
          const ax=x+dz*offset,az=z-dx*offset;
          add('paint',[ax-dx*1.55,.048,az-dz*1.55],[ax+dx*1.55,.048,az+dz*1.55],.13,.023);
        }
      });
    }
    if(r.tags?.lit==='yes' || ringIds.has(rid)){
      sample(r.points,48,(x,z,dx,dz)=>{
        const side=r.width/2+1.05,ax=x+dz*side,az=z-dx*side;
        // Ref 77: these opposing one-way axes generated six unrecorded median lamp stands.
        // Explicit street-lamp nodes and the independent trolley support records remain active.
        if((rid==='378307480'||rid==='91833465') && ax>=-112 && ax<=5 && az>=-660 && az<=-500)return;
        add('pole',[ax,0,az],[ax,8.2,az],.14);
        add('pole',[ax,7.75,az],[ax-dz*2.48,8.52,az+dx*2.48],.08);
        add('lamp',[ax-dz*2.12,8.49,az+dx*2.12],[ax-dz*2.96,8.49,az+dx*2.96],.28,.12);
      });
    }
  }
  for(const u of data.utilities){
    if(u.tags?.trolley_wire!=='yes'||u.points.every(p=>p[1]>-340))continue;
    const road=roadsByShape.get(u.id.match(/\d+/)?.[0]??'');
    const width=road?.width??9;
    for(let i=1;i<u.points.length;i++){
      const [x,z]=u.points[i-1],[bx,bz]=u.points[i],len=Math.hypot(bx-x,bz-z);
      if(len<.1)continue;
      const dx=(bx-x)/len,dz=(bz-z)/len,n=Math.ceil(len/25);
      for(let j=0;j<n;j++)for(const offset of [-.31,.31]){
        const ax=x+(bx-x)*j/n+dz*offset,az=z+(bz-z)*j/n-dx*offset;
        add('cable',[ax,5.75,az],[ax+(bx-x)/n,5.75,az+(bz-z)/n],.038);
      }
    }
    sample(u.points,46,(x,z,dx,dz)=>{
      const gap=width/2+1.0;
      for(const side of [-1,1]){
        const ax=x+side*dz*gap,az=z-side*dx*gap;
        add('pole',[ax,0,az],[ax,6.85,az],.14);
        add('cable',[ax,6.57,az],[x,6.02,z],.032);
      }
      add('cable',[x,6.02,z],[x,5.75,z],.034);
    });
  }
  for(const way of data.rail??[]){
    if(way.kind!=='tram' || Number(way.tags?.layer??0)<0)continue;
    for(let i=1;i<way.points.length;i++){
      const [x,z]=way.points[i-1],[bx,bz]=way.points[i];
      if(Math.hypot((x+bx)/2+565,(z+bz)/2+3365)>305)continue;
      const length=Math.hypot(bx-x,bz-z);
      if(length<.05)continue;
      const nx=(bz-z)/length,nz=(x-bx)/length;
      for(const offset of [-.762,.762])add('pole',[x+nx*offset,.087,z+nz*offset],[bx+nx*offset,.087,bz+nz*offset],.069);
      if(way.tags?.electrified==='contact_line')add('cable',[x,5.76,z],[bx,5.76,bz],.043);
    }
  }
  for(const p of data.points){
    const [x,z]=p.position;
    if(z>-340)continue;
    if(p.kind==='crossing' && p.tags?.['crossing:markings']!=='no' && p.tags?.crossing!=='unmarked'){
      let best=4, match:{dx:number;dz:number;width:number;px:number;pz:number}|undefined;
      for(const r of roadsByShape.values())for(let i=1;i<r.points.length;i++){
        const [ax,az]=r.points[i-1],[bx,bz]=r.points[i],length=Math.hypot(bx-ax,bz-az);
        if(length<.02)continue;
        const dx=(bx-ax)/length,dz=(bz-az)/length;
        const t=Math.min(length,Math.max(0,(x-ax)*dx+(z-az)*dz));
        const px=ax+t*dx,pz=az+t*dz,dist=Math.hypot(x-px,z-pz);
        if(dist<best){best=dist;match={dx,dz,width:r.width,px,pz};}
      }
      if(match){
        const {dx,dz,width,px,pz}=match;
        for(let off=-width/2+.5;off<width/2-.2;off+=.94){
          const ax=px+dz*off,az=pz-dx*off;
          add('paint',[ax-1.64*dx,.062,az-1.64*dz],[ax+1.64*dx,.062,az+1.64*dz],.42,.021);
        }
      }
    }
    if(p.kind==='tree'){
      add('trunk',[x,.05,z],[x,3.14,z],.30);
      add('foliage',[x,2.3,z],[x,7.2,z],3.85);
    }
    if(p.kind==='street-lamp'){
      add('pole',[x,0,z],[x,7.35,z],.13);
      add('lamp',[x,7.35,z],[x,7.58,z],.44);
    }
  }
  const group=new T.Group();
  group.name='Northern corridor markings, lights, overhead and vegetation';
  const geo={paint:new T.BoxGeometry(1,1,1),pole:new T.CylinderGeometry(.5,.55,1,6),
    cable:new T.CylinderGeometry(.5,.5,1,4),lamp:new T.BoxGeometry(1,1,1),
    trunk:new T.CylinderGeometry(.4,.55,1,6),foliage:new T.IcosahedronGeometry(.5,1)};
  const color={paint:0xe1ddd0,pole:0x707373,cable:0x383c3c,lamp:0xe2dbc4,trunk:0x796954,foliage:0x688259};
  const materials=new Map(Object.entries(color).map(([key,c])=>[key,new T.MeshStandardMaterial({color:c,roughness:.9})]));
  const meshes=new Map<Piece,T.InstancedMesh>();
  const ground=new Map<string,number>();
  let last='',count=0;
  function update(x:number,z:number,height:(x:number,z:number)=>number,terrainRevision=0){
    const cx=Math.floor(x/cell),cz=Math.floor(z/cell),key=cx+','+cz+','+terrainRevision;
    if(last===key)return;
    last=key;count=0; ground.clear();
    const nearby=new Map<Piece,Part[]>();
    for(let ix=cx-2;ix<=cx+2;ix++)for(let iz=cz-2;iz<=cz+2;iz++){
      for(const part of bins.get(ix+','+iz)??[]){
        let list=nearby.get(part.kind);
        if(!list)nearby.set(part.kind,list=[]);
        list.push(part);
      }
    }
    const position=new T.Vector3(),direction=new T.Vector3(),rotation=new T.Quaternion(),scale=new T.Vector3(),matrix=new T.Matrix4();
    const elevation=(px:number,pz:number)=>{
      const k=px.toFixed(2)+','+pz.toFixed(2);
      let h=ground.get(k);
      if(h===undefined){h=height(px,pz);ground.set(k,h);}
      return h;
    };
    for(const kind of Object.keys(geo) as Piece[]){
      const list=nearby.get(kind)??[];
      let mesh=meshes.get(kind);
      if(!list.length){if(mesh)mesh.visible=false;continue}
      if(!mesh || mesh.instanceMatrix.count<list.length){
        if(mesh){group.remove(mesh);mesh.dispose();}
        mesh=new T.InstancedMesh(geo[kind],materials.get(kind)!,2**Math.ceil(Math.log2(list.length)));
        mesh.name=kind;meshes.set(kind,mesh);group.add(mesh);
      }
      mesh.visible=true;mesh.count=list.length;
      list.forEach(({a,b,w,d},i)=>{
        const ay=a[1]+elevation(a[0],a[2]),by=b[1]+elevation(b[0],b[2]);
        direction.set(b[0]-a[0],by-ay,b[2]-a[2]);
        const length=direction.length();
        position.set((a[0]+b[0])/2,(ay+by)/2,(a[2]+b[2])/2);
        if(kind==='paint'||kind==='lamp'&&Math.abs(by-ay)<.1){
          rotation.setFromAxisAngle(axisY,Math.atan2(direction.x,direction.z));
          scale.set(w,d,length);
        }else{
          rotation.setFromUnitVectors(axisY,direction.normalize());
          scale.set(w,length,d);
        }
        mesh!.setMatrixAt(i,matrix.compose(position,rotation,scale));
      });
      mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();count+=list.length;
    }
  }
  return {group,update,stats:()=>({instances:count,draws:[...meshes.values()].filter(m=>m.visible).length})};
}
