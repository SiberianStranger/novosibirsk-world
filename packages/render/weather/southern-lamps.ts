import * as T from 'three';
import type { RegionalTile, RegionWay } from '../../world/regional-tile';
import type { RegionalWorld } from '../../world/regional-world';
import type { StreetLamp } from './night-lights';

// OSM way IDs with lit=yes in the dated southern transit archive. The
// attribute establishes a lit road, not surveyed individual pole locations.
// See docs/research/road-lighting-058.md for the source epoch and limits.
const litWays=new Set([
  23328178,23328567,23328568,23328570,23336050,23364290,23364291,26175432,27475288,
  27478484,35861283,35861284,35861285,35861286,39622547,48385445,49425124,49425127,
  50076417,50076421,50077023,50728060,51270413,51272618,51272633,54478306,59719873,
  59719874,59719876,59719877,59719878,59719880,59719881,59719882,59719883,69043718,
  69043732,69043776,72107992,72107997,86296553,86371390,92409486,92409488,92409490,
  92409491,92409494,92409495,92409497,92409498,92409500,92409502,92409504,92409506,
  92409508,92409510,92409511,92409513,93057736,93057737,93057739,93057741,93057742,
  93057744,93057745,93057746,95949158,95949167,96596501,96596502,124186698,124186701,
  124196348,124196349,124196350,164455503,178936599,178936600,178936601,309631702,353878757,
  353878763,377269901,377932187,377932197,377932341,382418363,385943782,386120158,386887146,
  425321301,425322544,485053283,485053286,491762732,491762736,491762738,491762742,521700738,
  521700739,521700740,521700741,559505745,559505746,559505781,561078022,745074948,831144375,
  845110746,932384166,932384167,977540436,1026459819,
]);

interface Support {x:number; y:number; z:number; dx:number; dz:number; h:number}
export function datedLightWay(road:RegionWay){
  const id=(road as RegionWay & {osmId?:string}).osmId??road.id.split('@')[0];
  return id.startsWith('way/')&&litWays.has(Number(id.slice(4)))&&!road.tunnel&&!road.bridge&&!(road.layer??0);
}

export function southernSupports(tile:RegionalTile):Support[]{
  const rows:Support[]=[];
  for(const road of tile.data.roads){
    if(!datedLightWay(road))continue;
    const major=road.kind==='trunk';
    const separation=major?49:42;
    let next=separation*.5,along=0;
    for(let i=1;i<road.points.length;i++){
      const [x0,z0]=road.points[i-1],[x1,z1]=road.points[i];
      const length=Math.hypot(x1-x0,z1-z0);
      if(length<.01)continue;
      const tx=(x1-x0)/length,tz=(z1-z0)/length;
      for(;next<along+length;next+=separation){
        const centerX=x0+tx*(next-along),centerZ=z0+tz*(next-along);
        // Keep an actual shoulder between the support and moving vehicles.
        for(const side of [1,-1]){
          const dx=tz*side,dz=-tx*side;
          const x=centerX-dx*(road.width/2+1.28),z=centerZ-dz*(road.width/2+1.28);
          if(!tile.covers(x,z)||tile.ground(x,z)==='asphalt'||!tile.open(x,z,.48))continue;
          if(rows.some(p=>Math.abs(p.x-x)<18&&Math.hypot(p.x-x,p.z-z)<18))continue;
          rows.push({x,y:tile.terrain(x,z),z,dx,dz,h:major?9.55:8.25});
          break;
        }
      }
      along+=length;
    }
  }
  return rows;
}

export function createSouthernLamps(region:RegionalWorld,register:(m:T.Material)=>void){
  const group=new T.Group(),capacity=40;
  group.name='Dated southern road lamps';
  const steel=new T.MeshLambertMaterial({color:0x777b7c});
  const lens=new T.MeshLambertMaterial({color:0xf4e9d4,emissive:0xffc482,emissiveIntensity:0,userData:{nightEmission:1.6}});
  register(steel);register(lens);
  const housing=new T.InstancedMesh(new T.BoxGeometry(),steel,capacity*3);
  const glass=new T.InstancedMesh(new T.BoxGeometry(),lens,capacity);
  housing.count=glass.count=0;group.add(housing,glass);group.visible=false;
  const cache=new WeakMap<RegionalTile,Support[]>();
  let last='';
  const matrix=new T.Matrix4(),axis=new T.Vector3(0,1,0),rotation=new T.Quaternion(),point=new T.Vector3(),scale=new T.Vector3();
  const put=(m:T.InstancedMesh,x:number,y:number,z:number,yaw:number,w:number,h:number,d:number)=>{
    matrix.compose(point.set(x,y,z),rotation.setFromAxisAngle(axis,yaw),scale.set(w,h,d));m.setMatrixAt(m.count++,matrix);
  };
  function update(x:number,z:number,y:number):StreetLamp[]|undefined{
    const south=z>1500&&z<23500&&x>-1500&&x<14500;
    const key=south&&y<350?Math.floor(x/48)+'/'+Math.floor(z/48)+'/'+region.revision:'';
    if(key===last)return;
    last=key;housing.count=glass.count=0;group.visible=false;
    if(!south)return [];
    const nearby:Support[]=[];
    for(const tile of region.resident.values()){
      const b=tile.data.bounds;
      if(x<b.minX-300||x>b.maxX+300||z<b.minZ-300||z>b.maxZ+300)continue;
      let supports=cache.get(tile);
      if(!supports){supports=southernSupports(tile);cache.set(tile,supports);}
      for(const p of supports)if(Math.hypot(p.x-x,p.z-z,p.y-y)<290)nearby.push(p);
    }
    nearby.sort((a,b)=>(a.x-x)**2+(a.z-z)**2-(b.x-x)**2-(b.z-z)**2);
    const lights:StreetLamp[]=[];
    for(const p of nearby.slice(0,capacity)){
      const yaw=Math.atan2(p.dx,p.dz),top=p.y+p.h;
      put(housing,p.x,p.y+p.h/2,p.z,yaw,.135,p.h,.135);
      put(housing,p.x+p.dx*1.05,top,p.z+p.dz*1.05,yaw,.095,.095,2.18);
      const lx=p.x+p.dx*2.12,lz=p.z+p.dz*2.12;
      put(housing,lx,top-.06,lz,yaw,.37,.14,.81);
      put(glass,lx,top-.147,lz,yaw,.32,.05,.72);
      lights.push({position:[lx,top-.20,lz],aim:[lx+p.dx*1.5,p.y,lz+p.dz*1.5]});
    }
    group.visible=lights.length>0;
    if(group.visible)for(const m of [housing,glass]){m.instanceMatrix.needsUpdate=true;m.computeBoundingSphere();}
    return lights;
  }
  return {group,update};
}
