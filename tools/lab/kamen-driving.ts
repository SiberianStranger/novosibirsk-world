import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createDrivingGround} from '../../packages/simulation/city-session';
import {createDriving,steeringLock} from '../../packages/simulation/driving';
import {vazProfiles} from '../../packages/simulation/vaz-profiles';
import {OblastStream} from '../../packages/world/oblast-stream';
import {RegionalWorld} from '../../packages/world/regional-world';
import {loadStreamedSquare} from '../../packages/world/streamed-square';
import type {Point} from '../../packages/world/area';

const base=pathToFileURL(resolve('apps/web/public/world')+'/');
const json=async(path:string)=>JSON.parse(await readFile(new URL(path,base),'utf8'));
const file:typeof fetch=async(input)=>new Response(await readFile(new URL(String(input))));
const old=await loadStreamedSquare(new URL('p2/manifest.json',base),{fetch:file});
const map=old.streetMap;
const stream=new OblastStream(await json('oblast/catalog.json'),new URL('oblast/catalog.json',base),file);
const region=new RegionalWorld(await json('region/manifest.json'),new URL('region/manifest.json',base),map,file,stream);
map.regional=region;
const route=JSON.parse(await readFile('tests/fixtures/kamen-approach.json','utf8')).points as Point[];
const trail:Point[]=[];
let length=0;
for(let i=1;i<route.length;i++) {
  const a=route[i-1],b=route[i],dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz);
  if(!l)continue;
  length+=l;
  const steps=Math.ceil(l/2);
  for(let j=0;j<steps;j++)trail.push([a[0]+dx*j/steps,a[1]+dz*j/steps]);
}
trail.push(route.at(-1)!);
const [x,z]=trail[0];
region.update(x,z);await region.settled();
const yaw=Math.atan2(trail[1][0]-x,trail[1][1]-z);
const profile=vazProfiles[0];
const car=createDriving({vehicle:{x,z,yaw,vehicleId:'kamen-01k-02',model:profile.model},isBlocked:(a,b,r)=>!map.drivingOpen(a,b,r),
  ...createDrivingGround(map,[])});
assert.ok(car.enter({x:x+1.55*Math.cos(yaw),z:z-1.55*Math.sin(yaw)}));
const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n));
let i=0,elapsed=0,lastAdvance=0,previousBucket='',peakSpeed=0,peakDeviation=0,traveled=0;
let pose=car.snapshot();
const distance=(p:Point)=>Math.hypot(pose.x-p[0],pose.z-p[1]);
while(i<trail.length-2 && elapsed<5400) {
  const bucket=Math.floor(pose.x/32)+','+Math.floor(pose.z/32);
  if(bucket!==previousBucket) {
    previousBucket=bucket; region.update(pose.x,pose.z);await region.settled();
    assert.ok(map.covered(pose.x,pose.z),'missing stream under car at '+bucket);
  }
  let closest=distance(trail[i]);
  for(let j=i+1;j<Math.min(i+12,trail.length);j++) {
    const d=distance(trail[j]);
    if(d<closest){closest=d;i=j;lastAdvance=elapsed;}
  }
  peakDeviation=Math.max(peakDeviation,closest);
  const ahead=Math.max(3,Math.ceil((3+Math.max(0,pose.speed)*.65)/2));
  const target=trail[Math.min(trail.length-1,i+ahead)];
  const dx=target[0]-pose.x,dz=target[1]-pose.z;
  const lateral=dx*Math.cos(pose.yaw)-dz*Math.sin(pose.yaw);
  const curvature=2*lateral/Math.max(1,dx*dx+dz*dz);
  const steer=clamp(-Math.atan(profile.wheelbase*curvature)/steeringLock(pose.speed,profile.lateralDemand,profile),-1,1);
  const speed=clamp(Math.sqrt(2.2/Math.max(.006,Math.abs(curvature))),4,15);
  const previous=pose;
  pose=car.step(1/30,{steer, throttle:clamp((speed-pose.speed)*.48+.055,0,1),brake:clamp((pose.speed-speed)*.3,0,1)});
  traveled+=Math.hypot(pose.x-previous.x,pose.z-previous.z);
  peakSpeed=Math.max(peakSpeed,pose.speed);elapsed+=1/30;
  assert.ok(elapsed-lastAdvance<35,'sedan stalled at '+JSON.stringify({i,pose:[pose.x,pose.z],target,closest,ground:map.ground(pose.x,pose.z),speed:pose.speed}));
}
assert.ok(i>=trail.length-2 && distance(trail.at(-1)!)<6,'did not finish actual Kamen road');
assert.ok(peakDeviation<7,'excessive centerline deviation '+peakDeviation);
assert.ok(region.metrics.peakResident<=4 && region.metrics.failures===0);
console.log(JSON.stringify({road:'01K-02',model:'VAZ-2101',mappedMetres:length,drivenMetres:traveled,seconds:elapsed,peakSpeedMps:peakSpeed,
  maximumDeviationM:peakDeviation,indexes:stream.metrics.indexesFetched,tiles:region.metrics}));
