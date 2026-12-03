import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {academyParking,academyParkingId,academyIslandTop} from '../../packages/world/academy-parking';
import {StreetMap,insideSurface,segmentDistance,type Square} from '../../packages/world/area';
import {makeRoadscape} from '../../packages/render/roadscape';
import {northStreetFurniture} from '../../packages/render/north-street-furniture';

test('the academy median holds two diagonal rows and leaves the adjacent avenue lanes open',()=>{
  const square:Square=JSON.parse(readFileSync('apps/web/public/world/p2/cells/c-1_-1.json','utf8'));
  const cells=['c-1_-1','c-1_-2','c0_-1','c0_-2'].map(id=>JSON.parse(readFileSync('apps/web/public/world/p2/cells/'+id+'.json','utf8')));
  square.bounds=JSON.parse(readFileSync('apps/web/public/world/p2/manifest.json','utf8')).bounds;
  for(const key of ['roads','paths','surfaces','buildings','points'] as const){
    Object.assign(square,{[key]:[...new Map(cells.flatMap(c=>c[key]).map((f:{id:string})=>[f.id,f])).values()]});
  }
  const area=square.surfaces.find(s=>s.id===academyParkingId)!,a=academyParking(square.surfaces)!;
  const map=new StreetMap(square),roads=square.roads.filter(r=>r.kind==='primary'&&r.name==='Красный проспект');
  const vertices=(makeRoadscape(square).getObjectByName('Academy angled parking bays') as T.Mesh).geometry.getAttribute('position');
  assert.ok(vertices.count>500);
  for(let i=0;i<vertices.count;i++){
    const x=vertices.getX(i),z=vertices.getZ(i);
    assert.ok(insideSurface(x,z,area));assert.ok(!a.onIsland(x,z));
    for(const road of roads)for(let j=1;j<road.points.length;j++)assert.ok(segmentDistance(x,z,road.points[j-1],road.points[j])>road.width/2);
  }
  for(const station of [16,52,94,147]){
    const [x,z]=a.at(station,0);assert.equal(map.elevation(x,z),academyIslandTop);
    for(const side of [-1,1]){
      const [px,pz]=a.at(station,side*3);assert.ok(map.elevation(px,pz)<academyIslandTop);
      assert.ok(map.open(px,pz,.9));
    }
  }
});

test('only six inferred stands disappear near Potaninskaya; contact supports and mapped lamps still render',()=>{
  const data=JSON.parse(readFileSync('apps/web/public/world/transit/north-corridor.json','utf8'));
  const furniture=northStreetFurniture(data);furniture.update(-52,-570,()=>0);
  const post=furniture.group.getObjectByName('pole') as T.InstancedMesh;
  const matrix=new T.Matrix4(),p=new T.Vector3(),q=new T.Quaternion(),s=new T.Vector3(),stands:number[][]=[];
  for(let i=0;i<post.count;i++){post.getMatrixAt(i,matrix);matrix.decompose(p,q,s);stands.push([p.x,p.z,s.y]);}
  const expected=[[-40.35,-537.09],[-48.95,-584.31],[-57.53,-631.48],[-57.59,-544.59],[-66.13,-591.82],[-74.95,-639.17]];
  for(const [x,z] of expected)assert.ok(!stands.some(([px,pz,h])=>Math.abs(h-8.2)<.01&&Math.hypot(px-x,pz-z)<.4));
  assert.ok(stands.some(([x,z,h])=>Math.hypot(x+39.40,z+532.18)<.5&&Math.abs(h-6.85)<.01));
  assert.ok(stands.some(([x,z,h])=>z< -660&&Math.abs(h-8.2)<.01));
  const withPoint=northStreetFurniture({...data,points:[...data.points,{kind:'street-lamp',position:expected[0]}]});
  withPoint.update(-52,-570,()=>0);assert.equal(withPoint.stats().instances,furniture.stats().instances+2);
});
