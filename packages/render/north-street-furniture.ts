import type { StreetLamp } from './weather/night-lights';
import * as T from 'three';
import { insideSurface, polyBounds, segmentDistance, type Building, type Point, type Surface, type Way } from '../world/area';
import { route13OwnsTrack } from '../world/tram-track';

type Road = Way & {tags?:Record<string,string>;osmId?:string};
export interface NorthCorridor {
  roads:Road[];
  paths?:Way[];
  surfaces?:Surface[];
  buildings?:Building[];
  rail?:Road[];
  points:{kind:string;position:Point;tags?:Record<string,string>}[];
  utilities:{id:string;points:Point[];tags?:Record<string,string>}[];
}
type Piece='paint'|'pole'|'cable'|'lamp'|'trunk'|'foliage'|'pine'|'fence'|'rail';
type V3=[number,number,number];
type Part={kind:Piece;a:V3;b:V3;w:number;d:number};
const cell=120;
const ringIds=new Set(['23337115','97949090','97949094','97949095','157849285','157868757','157868758','309970150']);
const woodedParks = new Set(['way/51871592','way/51871600','way/53145463','way/1563869702','way/207538552']);
const parksWithFence = new Set(['way/51871592','way/51871600']);
const railJunction = { minX: 2110, maxX: 3290, minZ: -6190, maxZ: -5340 };
const district = (x: number, z: number) => x >= railJunction.minX && x <= railJunction.maxX &&
  z >= railJunction.minZ && z <= railJunction.maxZ;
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

export function northStreetFurniture(data:NorthCorridor,hasAuthoredLanePaint:(osmWayId:string)=>boolean=()=>false){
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
    if(lanes>=2 && !hasAuthoredLanePaint('way/'+rid)){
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
  const trackedWays = (data.rail ?? []).filter(way => way.kind === 'tram' && Number(way.tags?.layer ?? 0) >= 0);
  const occupied = [...data.roads, ...(data.paths ?? []), ...trackedWays];
  const walkways = data.paths ?? [];
  const buildings = (data.buildings ?? []).map(site => ({ site, bounds: polyBounds(site.rings[0]) }));
  const mappedTrees = data.points.filter(point => point.kind === 'tree');
  const localWays = (bounds: ReturnType<typeof polyBounds>) => occupied.filter(way => {
    const b = polyBounds(way.points);
    return b.minX <= bounds.maxX + 8 && b.maxX >= bounds.minX - 8 &&
      b.minZ <= bounds.maxZ + 8 && b.maxZ >= bounds.minZ - 8;
  });
  const clear = (ways: readonly Way[], x: number, z: number, radius: number) =>
    !ways.some(way => way.points.slice(1).some((end, i) =>
      segmentDistance(x, z, way.points[i], end) < way.width / 2 + radius)) &&
    !buildings.some(({site,bounds:b}) => x >= b.minX && x <= b.maxX &&
      z >= b.minZ && z <= b.maxZ && insideSurface(x,z,site));
  const plant = (x: number, z: number, height: number, pine: boolean, crown: number) => {
    add('trunk', [x, .02, z], [x, height * .75, z], height * .031);
    if (pine) {
      add('pine', [x, height * .41, z], [x, height * .87, z], crown);
      add('pine', [x, height * .58, z], [x, height, z], crown * .74);
    } else {
      add('foliage', [x, height * .32, z], [x, height, z], crown);
    }
  };
  const streetTrees: Point[] = [];
  for (const road of data.roads) {
    if (!['primary','secondary'].includes(road.kind) || !road.points.some(([x,z]) =>
      x > -390 && x < 690 && z < -3460 && z > -4350)) continue;
    const nearby = localWays(polyBounds(road.points));
    sample(road.points, 15, (x,z,dx,dz) => {
      if (x <= -390 || x >= 690 || z >= -3460 || z <= -4350) return;
      for (const side of [-1,1]) {
        const gap = road.width / 2 + 3.6;
        const tx = x + side * dz * gap, tz = z - side * dx * gap;
        if (!clear(nearby,tx,tz,1.35) || streetTrees.some(([a,b]) => Math.hypot(a-tx,b-tz) < 9) ||
          mappedTrees.some(p => Math.hypot(tx-p.position[0],tz-p.position[1]) < 6)) continue;
        streetTrees.push([tx,tz]);
        const variance = Math.abs(Math.sin(tx * 1.7 + tz));
        plant(tx,tz,13 + variance * 5.5,false,5.1 + variance * 1.65);
      }
    });
  }
  for (const surface of data.surfaces ?? []) {
    const id = surface.id.split('@')[0];
    if (!woodedParks.has(id)) continue;
    const bounds = polyBounds(surface.rings[0]), nearby = localWays(bounds);
    const forest = !parksWithFence.has(id), stride = forest ? 16 : 11;
    for (let ix = Math.ceil(bounds.minX / stride); ix * stride < bounds.maxX; ix++) {
      for (let iz = Math.ceil(bounds.minZ / stride); iz * stride < bounds.maxZ; iz++) {
        const seed = Math.abs(Math.sin(ix * 5.817 + iz * 2.444));
        const x = (ix + .42 * Math.sin(iz)) * stride, z = (iz + .41 * Math.cos(ix)) * stride;
        if (!insideSurface(x,z,surface) || !clear(nearby,x,z,1.5) ||
          mappedTrees.some(p => Math.hypot(x-p.position[0],z-p.position[1]) < 5)) continue;
        plant(x,z, forest ? 13 + seed * 10 : 12 + seed * 7, forest ? seed > .27 : seed > .87,
          forest ? 4.2 + seed * 1.9 : 4.8 + seed * 2.4);
      }
    }
    if (!forest) sample(surface.rings[0],3.25,(x,z,dx,dz) => {
      const a: Point = [x-dx*1.5,z-dz*1.5], b: Point = [x+dx*1.5,z+dz*1.5];
      if (![a,b].every(([px,pz]) => clear(nearby,px,pz,.5)) ||
        !walkways.some(way => way.points.slice(1).some((end,i) =>
          segmentDistance(x,z,way.points[i],end) < 10))) return;
      add('fence',[a[0],.14,a[1]],[a[0],1.10,a[1]],.075);
      for (const h of [.24,.95]) add('fence',[a[0],h,a[1]],[b[0],h,b[1]],.055);
      for (const t of [.25,.50,.75]) {
        const px=a[0]+(b[0]-a[0])*t,pz=a[1]+(b[1]-a[1])*t;
        add('fence',[px,.23,pz],[px,.96,pz],.038);
      }
    });
  }
  const railMasts: Point[] = [];
  for(const way of trackedWays){
    if (route13OwnsTrack(way.osmId ?? way.id)) continue;
    for(let i=1;i<way.points.length;i++){
      const [x,z]=way.points[i-1],[bx,bz]=way.points[i];
      const mx=(x+bx)/2,mz=(z+bz)/2, separated=district(mx,mz);
      if(Math.hypot(mx+565,mz+3365)>305 && !separated)continue;
      const length=Math.hypot(bx-x,bz-z);
      if(length<.05)continue;
      const nx=(bz-z)/length,nz=(x-bx)/length;
      for(const offset of [-.762,.762])add(separated?'rail':'pole',[x+nx*offset,.087,z+nz*offset],[bx+nx*offset,.087,bz+nz*offset],.069);
      if(way.tags?.electrified==='contact_line')add('cable',[x,5.76,z],[bx,5.76,bz],.043);
    }
    if (way.tags?.electrified === 'contact_line' && way.points.some(([x,z]) => district(x,z))) {
      const nearby = localWays(polyBounds(way.points));
      sample(way.points,46,(x,z,dx,dz) => {
        if (!district(x,z) || railMasts.some(([px,pz]) => Math.hypot(px-x,pz-z) < 33)) return;
        for (const side of [-1,1]) {
          const px=x+dz*2.85*side,pz=z-dx*2.85*side;
          if (!clear(nearby,px,pz,.32)) continue;
          railMasts.push([px,pz]);
          add('pole',[px,.03,pz],[px,7.0,pz],.19);
          add('cable',[px,6.6,pz],[x,5.76,z],.04);
          break;
        }
      });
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
    trunk:new T.CylinderGeometry(.4,.55,1,6),foliage:new T.IcosahedronGeometry(.5,1),
    pine:new T.CylinderGeometry(.025,.50,1,7),fence:new T.BoxGeometry(1,1,1),rail:new T.BoxGeometry(1,1,1)};
  const color={paint:0xe1ddd0,pole:0x707373,cable:0x383c3c,lamp:0xe2dbc4,trunk:0x796954,foliage:0x688259,pine:0x465d3f,fence:0x5a6160,rail:0x75675b};
  const materials=new Map(Object.entries(color).map(([key,c])=>[key,new T.MeshStandardMaterial({color:c,roughness:.9})]));
  const lampMaterial=materials.get('lamp')!;
  lampMaterial.emissive.setHex(0xffba74);
  lampMaterial.emissiveIntensity=0;
  const lightPositions: StreetLamp[]=[];
  const meshes=new Map<Piece,T.InstancedMesh>();
  const ground=new Map<string,number>();
  let last='',count=0;
  function update(x:number,z:number,height:(x:number,z:number)=>number,terrainRevision=0) {
    const cx=Math.floor(x/cell),cz=Math.floor(z/cell),key=cx+','+cz+','+terrainRevision;
    if(last===key)return;
    last=key;count=0; ground.clear(); lightPositions.length=0;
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
        if(kind==='lamp')lightPositions.push({position:[position.x,position.y-(Math.abs(by-ay)<.1?d:length)/2-.07,position.z]});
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
    return lightPositions;
  }
  return {group,update,lampMaterial,stats:()=>({instances:count,draws:[...meshes.values()].filter(m=>m.visible).length})};
}
