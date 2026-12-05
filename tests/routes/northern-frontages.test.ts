import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import * as T from 'three';
import {StreetMap} from '../../packages/world/area';
import {makeKalininaIsland,makeKalininaLandmarks} from '../../packages/render/kalinina-landmarks';
import {makeDistrictDetail} from '../../packages/render/district-detail';
import {northArchitecture} from '../../packages/render/north-architecture';
import {neptuneFins, neptuneRails, palaceArches, palaceWindows, schoolWindows} from '../../packages/render/north-measurements';
import {northStreetFurniture} from '../../packages/render/north-street-furniture';
import {kalininaIsland} from '../../packages/world/kalinina-island';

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
  assert.ok(new T.Box3().setFromObject(model).max.y < .3);
  assert.ok(map.elevation(kalininaIsland.x,kalininaIsland.z) < .3);
  assert.ok(map.walkingOpen(kalininaIsland.x,kalininaIsland.z,Infinity,.25));
  const district = makeDistrictDetail(world, loader);
  assert.ok(district.replacedIds.has('way/52498754'));
  assert.ok(district.root.getObjectByName('Northern frontage way/52498754'));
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

test('the Book east glazing stays in front of masonry at both sides of the mapped bend',()=>{
  const world=JSON.parse(readFileSync('apps/web/public/world/p2/packs/north-kalinina.json','utf8')).features;
  const loader={load:()=>new T.Texture()} as T.TextureLoader;
  const mass=makeKalininaLandmarks(world,loader).find(b=>b.id==='way/53163510')!.mass;
  mass.updateMatrixWorld();
  const edges=[[[-517.52,-3476.71],[-507.18,-3460.65]],[[-507.18,-3460.65],[-504.30,-3456.46]]];
  for(const [a,b] of edges){
    const dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);
    const normal=new T.Vector3(-dz/length,0,dx/length);
    for(const y of [4.9,16.94,31.99])for(let i=1;i<=24;i++){
      const t=i/25,origin=new T.Vector3(a[0]+dx*t,y,a[1]+dz*t).addScaledVector(normal,2);
      const hit=new T.Raycaster(origin,normal.clone().negate(),0,3).intersectObject(mass)[0];
      const material=(hit?.object as T.Mesh<T.BufferGeometry,T.Material>)?.material;
      assert.equal(material?.name,'kalinina-book-east.jpg');
    }
  }
});

test('northern landmarks are grounded to published footprint data with bounded geometry', () => {
  const survey = JSON.parse(readFileSync('apps/web/public/world/transit/north-corridor.json', 'utf8'));
  const required = ['way/52498754', 'way/48119781', 'way/53145573', 'way/48119768', 'way/53454472', 'way/48119780', 'way/51871646'];
  for (const id of required) {
    const site = survey.buildings.find((building: { id: string }) => building.id === id);
    assert.ok(site, id);
    const model = northArchitecture(site, 150, [2048, -8192], () => 150);
    assert.ok(model, id);
    const bounds = new T.Box3().setFromObject(model);
    const first = site.rings[0][0];
    assert.ok(bounds.containsPoint(new T.Vector3(first[0] - 2048 + .001, 150.45, first[1] + 8192 - .001)), id);
    assert.ok(bounds.max.y > 150 + site.height, id);
    const triangles = model.children.reduce((total, object) => total +
      (object instanceof T.Mesh ? (object.geometry.index?.count ?? 0) / 3 : 0), 0);
    assert.ok(triangles > 500 && triangles < 16_000, id + ': ' + triangles);
  }
  assert.equal(neptuneFins.length - 1, 9);
  assert.equal(neptuneRails.length, 8);
  assert.equal(palaceArches.length, 3);
  assert.deepEqual([...new Set(palaceWindows.map(([,y])=>y))].map(y=>palaceWindows.filter(([,z])=>y===z).length), [4,4]);
  assert.equal(new Set(schoolWindows.map(([,y])=>y)).size, 4);

  const pool = survey.buildings.find((b: {id:string}) => b.id === 'way/53145573');
  const poolModel = northArchitecture(pool, 0, [0,0], () => 0)!;
  const curtainWall = poolModel.children.find(object => (object as T.Mesh).material &&
    ((object as T.Mesh).material as T.Material).name === 'Neptune historic curtain wall') as T.Mesh;
  assert.equal(curtainWall.geometry.index?.count, 9 * 36);
  const furniture = northStreetFurniture(survey);
  furniture.update(2257, -5535, () => 0);
  assert.ok(furniture.stats().instances < 2300, JSON.stringify(furniture.stats()));
  assert.ok(furniture.group.children.some(object => object.visible && object.name === 'fence'));
  furniture.update(2630, -5980, () => 0);
  for (const kind of ['pine', 'rail', 'cable']) {
    assert.ok(furniture.group.children.some(object => object.visible && object.name === kind), kind);
  }
  const shelterViews = [[1950,-5170],[2300,-5500]] as const;
  for (const [x,z] of shelterViews) {
    furniture.update(x,z,()=>0);
    assert.ok(furniture.group.children.some(object=>object.visible && object.name==='stop-roof'), 'mapped shelter near '+x);
    assert.ok(furniture.stats().instances < 2300, 'furniture budget near '+x);
  }
  furniture.update(2740,-5890,()=>0);
  assert.ok(furniture.stats().instances < 2300, JSON.stringify(furniture.stats()));
  furniture.update(4900, -8400, () => 0);
  assert.deepEqual(furniture.stats(), { instances: 0, draws: 0 });
});
