import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import * as T from 'three';
import {StreetMap} from '../../packages/world/area';
import {makeKalininaIsland,makeKalininaLandmarks} from '../../packages/render/kalinina-landmarks';
import {northStreetFurniture} from '../../packages/render/north-street-furniture';
import {kalininaIsland,kalininaMoundHeight} from '../../packages/world/kalinina-island';

test('Kalinina source footprints render five landmarks and licensed crop files',()=>{
  const world=JSON.parse(readFileSync('apps/web/public/world/p2/packs/north-kalinina.json','utf8')).features;
  const paths:string[]=[];
  const loader={load:(url:string)=>{paths.push(url);return new T.Texture();}} as T.TextureLoader;
  const buildings=makeKalininaLandmarks(world,loader);
  assert.equal(buildings.length,5);
  assert.equal(new Set(paths).size,4);
  for(const p of paths)assert.ok(existsSync('apps/web/public/'+p.replace(/^\.\//,'')),p);
  const map=new StreetMap({...world,bounds:{minX:-800,minZ:-3700,maxX:-200,maxZ:-3100}});
  const before=new StreetMap({...map.data,surfaces:world.surfaces.filter((s:{id:string})=>s.id!=='way/220039302')});
  assert.equal(map.elevation(-583.13,-3320.18),before.elevation(-583.13,-3320.18));
  const model=makeKalininaIsland(world)!;
  assert.equal(new T.Box3().setFromObject(model).max.y,34.5);
  assert.equal(kalininaMoundHeight(kalininaIsland.x,kalininaIsland.z),4);
  assert.equal(kalininaMoundHeight(kalininaIsland.x+25,kalininaIsland.z),0);
});
test('mapped tram track emits twin rail heads and single contact and excludes subway',()=>{
  const points:[number,number][]=[[-566,-3364],[-526,-3364]];
  const rail=['tram','subway'].map(kind=>({id:kind,kind,width:1.524,points,tags:{electrified:'contact_line'}}));
  const furniture=northStreetFurniture({roads:[],points:[],utilities:[],rail});
  furniture.update(-566,-3364,()=>0);
  assert.deepEqual(furniture.stats(),{instances:3,draws:2});
  furniture.update(4000,-8000,()=>0);
  assert.deepEqual(furniture.stats(),{instances:0,draws:0});
});
