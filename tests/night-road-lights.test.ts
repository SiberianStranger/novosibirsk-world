import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createRoadLighting,lightFrame} from '../packages/render/weather/road-lighting';
import {createNightLights} from '../packages/render/weather/night-lights';
import {createWeatherSky} from '../packages/render/weather/sky';
import {withLanePaint} from '../packages/render/street-ground-material';
import {CityRigidPhysics} from '../packages/simulation/city-rigid-physics';
import {initRigidPhysics} from '../packages/simulation/rigid-world';
import {StreetMap} from '../packages/world/area';
import {readFileSync} from 'node:fs';

const pose={x:0,y:0,z:0,id:'starter',focus:true,speed:8,yaw:0};
const camera=new T.Vector3(0,2,-6);
test('headlamp anchors follow the axle-centred body, independent of camera, wheel steer and spin',()=>{
  for(const [model,sep] of [[0,1.128],[1,.928],[2,.916],[3,1.70]] as const){
    const q=new T.Quaternion().setFromEuler(new T.Euler(.09,.8,-.13,'YXZ'));
    const p={...pose,model:model===3?undefined:model,bus:model===3,rotation:q,centerHeight:.51,bodyPosition:{x:4,y:3,z:8}};
    const a=lightFrame(p), b=lightFrame({...p,yaw:2.9});
    assert.deepEqual(a,b);
    assert.ok(Math.abs(new T.Vector3().copy(a.left).distanceTo(a.right)-sep)<1e-6);
    assert.ok(a.left.y<a.right.y);
    assert.ok(a.forward.x>.7&&a.forward.y<0);
  }
});
test('road pass clips a finite wall, stays on the world grid and turns completely off for A/B',()=>{
  let block=false,rays=0;
  const road=createRoadLighting(new T.Scene(),{ground:()=>0,ray:(p,d,r,id)=>{
    rays++;return block&&id&&d.z>0?Math.max(0,Math.min(r,(11-p.z)/d.z)):r;
  }});
  const lamp={x:14,y:8,z:0};
  const update=(eye=camera,quality='high',night=1)=>road.update(eye,[pose],[lamp],[],1,night,1,.65,quality);
  const sample=(x:number,z:number,c=0)=>road.field.image.data[4*(Math.floor((z+72)/.75)*192+Math.floor((x+72)/.75))+c];
  update(new T.Vector3());
  assert.ok(sample(0,17)>0&&sample(0,-5)===0&&sample(14,0,1)>0);
  assert.equal(road.stats().beams,2);assert.ok(road.stats().fogTriangles>0);
  assert.equal(rays,51);
  const first=road.stats();
  update(new T.Vector3(1,4,1));
  assert.deepEqual(first.left,road.stats().left);assert.equal(road.stats().updates,1);
  block=true;update(new T.Vector3());
  assert.equal(sample(0,17),0);assert.ok(sample(0,7)>0);assert.ok(road.stats().range<10);
  update(new T.Vector3(),'low');assert.equal(road.stats().fogTriangles,0);
  road.setEnabled(false);update();assert.ok(!road.stats().active);assert.equal(road.stats().beams,0);
  road.setEnabled(true);update(camera,'medium',0);assert.equal(road.stats().pools,0);
});
test('physical lamp density and per-tier caps share one field, one scatter batch and existing shadow slots',()=>{
  const scene=new T.Scene(),lights=createNightLights(scene,{ground:()=>0,ray:(_p,_d,r)=>r});
  for(let i=0;i<80;i++) lights.addLamp({position:[(i%10)*8-40,8,Math.floor(i/10)*9-34]});
  const cars=Array.from({length:8},(_,i)=>({...pose,x:i*3,id:'car/'+i,focus:i===0}));
  for(const [quality,spots,maps,pools] of [['low',2,0,12],['medium',3,1,24],['high',4,2,36]] as const){
    lights.update(camera,cars,.02,1,quality,true,1,613,.7);
    const state=lights.road.stats();
    assert.equal(state.pools,pools);
    assert.ok(state.beams<=(quality==='low'?2:4)&&state.fogTriangles<=192);
    assert.ok(lights.stats().active<=spots&&lights.stats().shadowed<=maps);
    assert.equal(scene.children.filter(m=>m.name==='Clipped headlamp scattering').length,1);
  }
  lights.update(new T.Vector3(1000,3,3000),[],.02,1,'high',true,.5,613);
  assert.equal(lights.road.stats().pools,0);
  assert.equal(lights.road.stats().beams,0);
});
test('road projection keeps textured lanes and dynamic cloud shading in one program',()=>{
  const m=withLanePaint(new T.MeshLambertMaterial(),new T.Texture());m.userData.wetDarkening=.26;
  const scene=new T.Scene(),sky=createWeatherSky(scene),road=createRoadLighting(scene);
  sky.cloudShadows(m);road.register(m);road.register(m);
  const shader={uniforms:{},vertexShader:T.ShaderLib.lambert.vertexShader,fragmentShader:T.ShaderLib.lambert.fragmentShader};
  m.onBeforeCompile(shader as any,{} as T.WebGLRenderer);
  for(const token of ['cloudDensity','lanePaint','roadField','outgoingLight+=pool'])assert.ok(shader.fragmentShader.includes(token),token);
  assert.equal(shader.fragmentShader.match(/uniform sampler2D roadField/g)?.length,1);
});
test('under-bridge streetlamps stay lit when map elevation reports the upper bridge deck',()=>{
  const upperDeckY=24.6,lowerRoadY=0.065;
  const road=createRoadLighting(new T.Scene(),{
    ground:()=>upperDeckY,
    ray:(p,d,r)=>d.y<-.95&&d.x===0&&d.z===0?Math.min(r,Math.max(0,p.y-lowerRoadY)):r,
  });
  const underBridgeLamp={x:6,y:8.25,z:4};
  road.update(new T.Vector3(0,2.1,0),[],[underBridgeLamp],[],1,1,.4,.3,'medium');
  assert.equal(road.stats().pools,1);
  const idx=4*(Math.floor((4+72)/.75)*192+Math.floor((6+72)/.75));
  const lampIrradiance=road.field.image.data[idx+1];
  const encodedHeight=road.field.image.data[idx+3];
  assert.ok(lampIrradiance>40,'expected under-bridge lamp pool irradiance, got '+lampIrradiance);
  const decodedY=(encodedHeight/255-.5)*40;
  assert.ok(Math.abs(decodedY-lowerRoadY)<.35,'expected lower street elevation in BA channel, got '+decodedY);
});
test('optical rays use the actual rebased Rapier geometry without stepping the simulation',async()=>{
  await initRigidPhysics();
  const data=JSON.parse(readFileSync('apps/web/public/world/lenin-square.json','utf8'));
  const map=new StreetMap(data),physics=new CityRigidPhysics(map,(x,z)=>map.legacyCovered(x,z),undefined,()=> 'asphalt');
  try{
    physics.begin({x:-39.5,z:-195});physics.step(1/60);
    const before=physics.engine.ticks;
    const hit=physics.lightRay({x:-39.5,y:4,z:-195},{x:0,y:0,z:-1},42,'test');
    assert.ok(hit>20&&hit<31,'expected front wall, got '+hit);
    assert.equal(physics.engine.ticks,before);
  }finally{physics.engine.dispose();}
});

import {gunzipSync} from 'node:zlib';
import {RegionalTile} from '../packages/world/regional-tile';
import {createSouthernLamps,datedLightWay,southernSupports} from '../packages/render/weather/southern-lamps';
test('dated southern lighting rows stay on shoulders, clear unloaded tiles and keep a two-draw ceiling',()=>{
  const path='apps/web/public/world/region/';
  const manifest=JSON.parse(readFileSync(path+'manifest.json','utf8'));
  const row=manifest.tiles.find((r:{id:string})=>r.id==='r5_9');
  const data=JSON.parse(gunzipSync(readFileSync(path+row.url)).toString());
  const values=new Uint16Array(Uint8Array.from(gunzipSync(readFileSync(path+row.terrainUrl))).buffer);
  const tile=new RegionalTile(data,values,manifest.referenceHeightM,()=>1);
  const road=data.roads.find((w:{osmId:string})=>w.osmId==='way/23328568');
  assert.ok(datedLightWay(road));
  assert.equal(datedLightWay({...road,bridge:true}),false);
  assert.equal(datedLightWay({...road,osmId:'way/1'}),false);
  const supports=southernSupports(tile);
  assert.ok(supports.length>0);
  for(const p of supports){
    assert.notEqual(tile.ground(p.x,p.z),'asphalt');
    assert.ok(tile.open(p.x,p.z,.48));
  }
  const world={resident:new Map([[tile.id,tile]]),revision:1};
  const scene=createSouthernLamps(world as any,()=>{});
  const x=11816.240717,z=18679.729776;
  const lights=scene.update(x,z,2)!;
  assert.ok(lights.length<=40&&lights.filter(l=>Math.hypot(l.position[0]-x,l.position[2]-z)<72).length>=3);
  assert.equal(scene.group.children.length,2);
  assert.ok(scene.group.visible);
  assert.equal(scene.update(x,z,2),undefined);
  world.resident.clear();world.revision++;
  assert.deepEqual(scene.update(x,z,2),[]);
  assert.equal(scene.group.visible,false);
});
