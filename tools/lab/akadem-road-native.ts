import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { insideRing, StreetMap, type Point } from '../../packages/world/area';
import { rebuiltObSpan } from '../../packages/world/ob-bridges';
import { regionalGroundWays, roadContext, roadFaces } from '../../packages/world/regional-road';
import { attachCityRailBridge } from '../../packages/world/city-rail-infrastructure';
import { RailInfrastructure, type RailNetworkData } from '../../packages/world/rail-infrastructure';
import { RegionalWorld, type RegionalManifest } from '../../packages/world/regional-world';
import { roadBridgeSections } from '../../packages/world/physical-terrain';
import { loadStreamedSquare } from '../../packages/world/streamed-square';
import { CityRigidPhysics } from '../../packages/simulation/city-rigid-physics';
import { createDrivingGround } from '../../packages/simulation/city-session';
import { initRigidPhysics } from '../../packages/simulation/rigid-world';
import { isVazModel } from '../../packages/simulation/vaz-profiles';

const [direction = 'akademgorodok', requestedModel = '0', requestedStart = '3', requestedEnd] = process.argv.slice(2);
const model = Number(requestedModel);
assert.ok(isVazModel(model), 'Model index must select a production VAZ');
const routes = JSON.parse(await readFile('tests/fixtures/regional-akadem-routes.json','utf8')) as
  Record<string, { points: Point[] }>;
const { points } = routes[direction];
assert.ok(points.length > 100);
const base = new URL('https://offline.test/world/');
const fetchWorld: typeof fetch = async (input, init) => {
  init?.signal?.throwIfAborted();
  const url = new URL(input instanceof Request ? input.url : input);
  return new Response(await readFile('apps/web/public' + url.pathname));
};
const manifest = await (await fetchWorld(new URL('region/manifest.json',base))).json() as RegionalManifest;
const old = await loadStreamedSquare(new URL('p2/manifest.json',base),{fetch:fetchWorld});
const map = new StreetMap(old.world);
const region = new RegionalWorld(manifest,new URL('region/manifest.json',base),map,fetchWorld);
map.regional = region;
const railwayData=JSON.parse(gunzipSync(await readFile('apps/web/public/world/rail-058/network.json.gz')).toString()) as RailNetworkData;
map.railway=attachCityRailBridge(new RailInfrastructure(railwayData,(x,z)=>map.legacyCovered(x,z)
  ? map.terrainElevation(x,z) : region.tileAt(x,z)?.terrain(x,z) ?? NaN));
const ground = createDrivingGround(map,old.runtimeRoads ?? []);
await initRigidPhysics();
const physics = new CityRigidPhysics(map,(x,z)=>map.legacyCovered(x,z),region,ground.surfaceAt);
const meshes = new Map<number,{vertices:Float32Array;indices:Uint32Array}>();
const addTerrain=physics.engine.addTerrain.bind(physics.engine);
const removeTerrain=physics.engine.removeTerrain.bind(physics.engine);
physics.engine.addTerrain=(vertices,indices,origin,grip,smoothInternalEdges)=>{
  const collider=addTerrain(vertices,indices,origin,grip,smoothInternalEdges);
  if(collider)meshes.set(collider.handle,{vertices,indices});
  return collider;
};
physics.engine.removeTerrain=collider=>{
  meshes.delete(collider.handle);
  return removeTerrain(collider);
};

let length = 0;
const segments = points.slice(1).map(([x,z],i)=>{
  const [a,b] = points[i], size = Math.hypot(x-a,z-b), start = length;
  length += size;
  return { x:a,z:b,dx:(x-a)/size,dz:(z-b)/size,size,start };
});
const clamp = (value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
function at(distance:number, hint:number) {
  let index = hint;
  while (index > 0 && segments[index].start > distance) index--;
  while (index+1 < segments.length && segments[index+1].start < distance) index++;
  const {x,z,dx,dz,size,start} = segments[index], d = clamp(distance-start,0,size);
  return {x:x+dx*d,z:z+dz*d};
}
const ang = (a:number)=>Math.atan2(Math.sin(a),Math.cos(a));
const start = Number(requestedStart), finish = requestedEnd===undefined ? length-4 : Number(requestedEnd);
assert.ok(start>=0 && start<finish && finish<length);
const seedIndex=segments.findIndex(s=>s.start+s.size>=start);
const seed = {...at(start,seedIndex),yaw:Math.atan2(segments[seedIndex].dx,segments[seedIndex].dz),speed:0,model,occupied:true};
let current = seedIndex, progress = start, lastProgress = start, nextRefresh = 0, stalled = 0;
let maxDeviation = 0, leastUp = 1, topSpeed = 0, priorTile = '', nextReport = (Math.floor(start/2000)+1)*2000, allUnplanted = 0;
const seams: unknown[] = [], grip = { asphalt:0,paving:0,loose:0 };
const contactRuns = [0,0,0,0], maxContactLoss = [0,0,0,0];
const probeFaces = new Map<string,Point[][]>();
const round = (value:number)=>Number(value.toFixed(4));

function covered(x:number,z:number) {
  if(map.legacyCovered(x,z))return null;
  const tile = region.tileAt(x,z);
  if(!tile)return false;
  if(!probeFaces.has(tile.id)){
    const faces:Point[][] = [];
    const neighbors=roadContext(tile,region.resident);
    const ways = regionalGroundWays(tile,neighbors);
    for(const way of ways.roads)roadFaces(tile,way,polygon=>faces.push(polygon));
    // Bridge meshes extend across tile edges by their real half-width.
    for(const owner of [tile,...neighbors])for(const way of owner.data.roads)
      if(way.bridge && way.deckHeightsM && !rebuiltObSpan(way.id)){
        let previous:Point[]=[];
        roadBridgeSections(way,owner.data.bounds,(x,z)=>owner.terrain(x,z),(i,t,x,z)=>owner.deckAt(way,i,t,x,z),(row,i)=>{
          const points=row.map(([x,,z]):Point=>[x,z]);
          if(i)for(let j=1;j<points.length;j++)faces.push([previous[j-1],points[j-1],points[j],previous[j]]);
          previous=points;
        },owner.data.roads);
      }
    probeFaces.set(tile.id,faces);
  }
  return probeFaces.get(tile.id)!.some(ring=>insideRing(x,z,ring));
}

try {
  for(let tick=0;tick<(finish-start)*19 && progress<finish;tick++){
    const frame = physics.frame('akadem'), p = frame?.position ?? seed;
    const speed = frame?.speed ?? 0;
    let best = Infinity, bestIndex = current, distance = progress;
    for(let i=Math.max(0,current-3);i<=Math.min(segments.length-1,current+8);i++){
      const s = segments[i], along = clamp((p.x-s.x)*s.dx+(p.z-s.z)*s.dz,0,s.size);
      const error = Math.hypot(p.x-s.x-along*s.dx,p.z-s.z-along*s.dz);
      if(error<best){best=error;bestIndex=i;distance=s.start+along;}
    }
    current=bestIndex;
    progress=distance;
    if(distance>=nextRefresh){
      region.update(p.x,p.z);
      await region.settled();
      nextRefresh=distance+64;
      probeFaces.clear();
    }
    const site = {direction,model,tick,distance:round(distance),segment:current,x:round(p.x),z:round(p.z),speed:round(speed)};
    if(best>6 || stalled>480 || (frame?.upright??1)<.6){
      const vehicle=physics.engine.vehicles[0];
      const body=vehicle?.body;
      const collisions:unknown[]=[];
      for(let i=0;body && i<body.numColliders();i++){
        const shell=body.collider(i);
        physics.engine.world.contactPairsWith(shell,other=>{
          physics.engine.world.contactPair(shell,other,manifold=>{
            if(!manifold.numContacts())return;
            const bodyPosition=body.translation();
            const offset={x:p.x-bodyPosition.x,y:(frame?.position.y??0)-bodyPosition.y,z:p.z-bodyPosition.z};
            const absolute=(position:{x:number;y:number;z:number})=>
              [round(position.x+offset.x),round(position.y+offset.y),round(position.z+offset.z)];
            const normal=manifold.normal(), mesh=meshes.get(other.handle);
            const triangles:unknown[]=[];
            if(mesh && Math.abs(normal.y)<.65){
              const {x,y,z}=other.translation();
              for(let k=0;k<mesh.indices.length && triangles.length<15;k+=3){
                const triangle=Array.from(mesh.indices.subarray(k,k+3),vertex=>absolute({
                  x:x+mesh.vertices[vertex*3],y:y+mesh.vertices[vertex*3+1],z:z+mesh.vertices[vertex*3+2]}));
                if(triangle.some(v=>Math.hypot(v[0]-p.x,v[2]-p.z)>12))continue;
                const [a,b,c]=triangle, u=b.map((v,j)=>v-a[j]),v=c.map((v,j)=>v-a[j]);
                const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
                const alignment=Math.abs(n[0]*normal.x+n[1]*normal.y+n[2]*normal.z)/Math.hypot(...n);
                if(alignment>.92)triangles.push({index:k/3,triangle,alignment:round(alignment)});
              }
            }
            collisions.push({part:i,shape:other.shapeType(),handle:other.handle,
              colliderOrigin:absolute(other.translation()),normal,triangles,
              contacts:Array.from({length:manifold.numSolverContacts()},(_,j)=>absolute(manifold.solverContactPoint(j)))});
          });
        });
      }
      throw new Error(JSON.stringify({...site,best,stalled,upright:frame?.upright,y:frame?.position.y,collisions,
        input:vehicle?.input,loads:frame?.wheels.map(w=>w.load)}));
    }
    if(distance>lastProgress+.7){lastProgress=distance;stalled=0;}else stalled++;
    if(distance>=nextReport){console.error(JSON.stringify(site));nextReport+=2000;}
    const target = at(distance+clamp(3.8+speed*.44,4,10),current);
    const preview = at(distance+25,current);
    const turn = ang(Math.atan2(target.x-p.x,target.z-p.z)-(frame?.yaw??seed.yaw));
    const bend = Math.abs(ang(Math.atan2(preview.x-target.x,preview.z-target.z)-Math.atan2(target.x-p.x,target.z-p.z)));
    const goal = clamp(13 - 14*bend - 5*Math.abs(turn),3.4,13);
    physics.begin(p);
    const car = physics.drive('akadem',seed,{steer:clamp(turn*1.55,-1,1),
      throttle:tick>30?clamp((goal-speed)*.43,0,1):0,brake:tick>30?clamp((speed-goal)*.28,0,.75):1});
    physics.step(1/60);
    assert.ok(car,JSON.stringify(site));
    const controller = car.controller;
    let contacts = 0;
    for(let wheel=0;wheel<4;wheel++){
      if(controller.wheelIsInContact(wheel)){contacts++;contactRuns[wheel]=0;}
      else maxContactLoss[wheel]=Math.max(maxContactLoss[wheel],++contactRuns[wheel]);
    }
    if(!contacts)allUnplanted++;
    const tireFrame = physics.frame('akadem')!;
    const tile = region.tileAt(p.x,p.z)?.id ?? '';
    if(priorTile && tile && priorTile!==tile && !map.legacyCovered(p.x,p.z)){
      const body = car.body.translation(), q = tireFrame.position;
      const wheels = Array.from({length:4},(_,i)=>{
        const contact = controller.wheelContactPoint(i), normal = controller.wheelContactNormal(i);
        if(!contact || !normal || !controller.wheelIsInContact(i))return {wheel:i,planted:false};
        const x=contact.x+q.x-body.x,y=contact.y+q.y-body.y,z=contact.z+q.z-body.z;
        const sampleTile=region.tileAt(x,z);
        let groundTriangle:{row:number;column:number;half:0|1}|undefined;
        if(sampleTile && Math.abs(y-sampleTile.terrain(x,z))<.002){
          const gx=(x-sampleTile.data.bounds.minX)/sampleTile.spacing;
          const gz=(z-sampleTile.data.bounds.minZ)/sampleTile.spacing;
          const row=Math.floor(gz),column=Math.floor(gx);
          groundTriangle={row,column,half:gx+gz-row-column<=1?0:1};
        }
        return {wheel:i,planted:true,point:[round(x),round(y),round(z)],
          normal:[round(normal.x),round(normal.y),round(normal.z)],asphaltDrawn:covered(x,z),
          heightResidual:round(y-map.elevation(x,z)),collider:controller.wheelGroundObject(i)?.shapeType(),
          groundTriangle:groundTriangle&&{tile:sampleTile!.id,...groundTriangle}};
      });
      seams.push({...site,from:priorTile,to:tile,wheels});
    }
    priorTile=tile;
    maxDeviation=Math.max(maxDeviation,best);
    leastUp=Math.min(leastUp,tireFrame.upright);
    topSpeed=Math.max(topSpeed,tireFrame.speed);
    grip[ground.surfaceAt(p.x,p.z)]++;
  }
} finally {
  console.log(JSON.stringify({direction,model,length:round(length),progress:round(progress),maxDeviation:round(maxDeviation),
    leastUp:round(leastUp),topSpeed:round(topSpeed),grip,maxContactLoss,allUnplanted,seams},null,2));
  physics.engine.dispose();
}
assert.ok(progress>=finish,`Stopped at ${progress} of ${finish} m`);
