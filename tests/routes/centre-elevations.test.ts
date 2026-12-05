import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import test from 'node:test';
import * as T from 'three';
import {makeSquarePerimeter,perimeterCoverage} from '../../packages/render/square-perimeter';
import {stationArchitectureIds} from '../../packages/render/station-architecture';
import {makePodorozhnik} from '../../packages/render/podorozhnik-kiosk';
import {podorozhnikKiosk,kioskCollisionBoxes,touchesPodorozhnik} from '../../packages/world/centre-kiosk';
import Rapier from 'rapier-rigid';
import {StreetMap} from '../../packages/world/area';
import {CityRigidPhysics} from '../../packages/simulation/city-rigid-physics';
import {initRigidPhysics} from '../../packages/simulation/rigid-world';
import {bankConnectorEave} from '../../packages/world/bank-structure';

test('the three Bulgarian House wings have one authored renderer and keep both arcade signs',()=>{
 const owned=new Set(perimeterCoverage.map(record=>record.id));
 const ids=['way/164581838','way/164581843','way/164581840'];
 for(const id of ids){
   assert.ok(owned.has(id),id);
   assert.ok(!stationArchitectureIds.has(id),id);
 }
 for(const id of stationArchitectureIds)assert.ok(!owned.has(id),`${id} belongs to both architectural registries`);
});

test('centre elevations occupy the surveyed buildings and eight individual oak leaves occupy the bank entrances',()=>{
 const world=JSON.parse(readFileSync('apps/web/public/world/lenin-square.json','utf8'));
 const west=JSON.parse(readFileSync('apps/web/public/world/p2/cells/c-1_-1.json','utf8'));
 const indexed=new Map(world.buildings.map((b:{id:string})=>[b.id,b]));west.buildings.forEach((b:{id:string})=>indexed.set(b.id,b));
 const paths:string[]=[];
 const loader={load:(name:string)=>{paths.push(name);const map=new T.Texture();map.name=name;return map;}} as T.TextureLoader;
 const groups=makeSquarePerimeter({...world,buildings:[...indexed.values()]},loader);
 const owners:Record<string,string>={bank:'77790917','coop-square':'29110441','coop-avenue':'29110441','university-end':'29110443',
   'university-front':'29110443','university-ashlar':'29110443','hall-front':'29160127','hall-side':'29160127',
   'hall-ashlar':'29160127',telecom:'61733444','arcade-clinic-letters.png':'164581843','arcade-studio-letters.png':'164581843'};
 for(const [mat,id] of Object.entries(owners)){
   const owner=groups.find(g=>g.mass.children.some(mesh=>(mesh as T.Mesh<T.BufferGeometry,T.Material>).material.name==='Centre elevation: '+mat));
   assert.equal(owner?.id,'way/'+id,mat);
 }
 const bank=groups.find(g=>g.id==='way/77790917')!;
 const doors=bank.detail.children.find(mesh=>(mesh as T.Mesh<T.BufferGeometry,T.Material>).material.name==='Gosbank four-leaf oak portals') as T.Mesh;
 assert.equal(doors.geometry.index!.count,8*36);
 assert.ok(bankConnectorEave<22.5/2);
 const hall=groups.find(g=>g.id==='way/29160127')!;
 const flag=hall.detail.children.find(mesh=>(mesh as T.Mesh<T.BufferGeometry,T.Material>).material.name==='Centre elevation: oblast-flag.png') as T.Mesh;
 assert.ok(new T.Box3().setFromObject(flag).max.y>27);
 for(const filename of paths)assert.ok(existsSync('apps/web/public/'+filename.replace(/^\.\//,'')),filename);
});

test('central stone frontages have recessed individual windows and open balcony rails',()=>{
 const world=JSON.parse(readFileSync('apps/web/public/world/lenin-square.json','utf8'));
 const groups=makeSquarePerimeter(world,{load:()=>new T.Texture()} as T.TextureLoader);
 const geometry=(group: T.Group, name: string) => group.children.find(mesh =>
   (mesh as T.Mesh<T.BufferGeometry,T.Material>).material.name === 'Centre elevation: '+name) as T.Mesh<T.BufferGeometry,T.Material>;
 const hall=groups.find(g => g.id === 'way/29160127')!;
 const hallPanes=geometry(hall.mass,'hall-front');
 const sidePanes=geometry(hall.mass,'hall-side');
 const stone=geometry(hall.mass,'hall-ashlar');
 for(const [mesh,paneCount] of [[hallPanes,65],[sidePanes,25]] as const){
   const p=mesh.geometry.getAttribute('position'), n=mesh.geometry.getAttribute('normal');
   const uv=mesh.geometry.getAttribute('uv');
   assert.ok(p.count >= paneCount * 4);
   for(let i=0; i<paneCount*4; i+=4){
     assert.ok(Math.abs(uv.getX(i+1)-uv.getX(i)) < .1, 'photography confined to an individual aperture');
     const a=new T.Vector3().fromBufferAttribute(p,i), b=new T.Vector3().fromBufferAttribute(p,i+3);
     const outward=new T.Vector3().fromBufferAttribute(n,i);
     const ray = new T.Raycaster(a.clone().lerp(b,.53).addScaledVector(outward,3),outward.negate());
     const hits=ray.intersectObjects([mesh,stone]);
     // Balcony rails can cross a window from this one angle. The window stays
     // present on the lower plane and never reappears on an offset stone face.
     assert.ok(hits.some(hit=>hit.object===mesh && Math.abs(hit.distance-3)<.001));
   }
 }
 const university=groups.find(g=>g.id==='way/29110443')!;
 const ball=university.detail.children.find(mesh=>(mesh as T.Mesh<T.BufferGeometry,T.Material>).material.name===
   'Carved balcony stone') as T.Mesh;
 assert.ok(ball, 'the university has an indexed balustrade batch');
 const position=ball.geometry.getAttribute('position');
 const ys=Array.from({length:position.count},(_,i)=>position.getY(i));
 assert.ok(ys.some(y=>y>7 && y<8),'baluster bodies project above the balcony floor');
});

test('arcade lettering sits between the cornices on the outward fascia',()=>{
 const world=JSON.parse(readFileSync('apps/web/public/world/lenin-square.json','utf8'));
 const model=makeSquarePerimeter(world,{load:()=>new T.Texture()} as T.TextureLoader).find(g=>g.id==='way/164581843')!;
 for(const [name,width] of [['arcade-clinic-letters.png',11.55],['arcade-studio-letters.png',10.85]] as const){
   const mesh=model.mass.children.find(object=>(object as T.Mesh<T.BufferGeometry,T.Material>).material.name===
     'Centre elevation: '+name) as T.Mesh<T.BufferGeometry,T.Material>;
   assert.ok(mesh);
   const p=mesh.geometry.getAttribute('position'), n=mesh.geometry.getAttribute('normal');
   const a=new T.Vector3().fromBufferAttribute(p,0), b=new T.Vector3().fromBufferAttribute(p,1);
   assert.ok(Math.abs(a.distanceTo(b)-width)<.001);
   assert.ok(a.y<4.65 && p.getY(2)>3.94);
   assert.ok(n.getZ(0)>.9 && n.getX(0)<-.30 && mesh.material.alphaTest>0);
 }
});

test('the kiosk fits the northern platform and native obstacles follow its chamfer',()=>{
 const {x,z}=podorozhnikKiosk,loader={load:()=>new T.Texture()} as T.TextureLoader;
 const model=makePodorozhnik(loader),bounds=new T.Box3().setFromObject(model);
 assert.ok(bounds.max.y>3 && bounds.max.y<4);
 assert.ok(touchesPodorozhnik(x,z,0));assert.ok(!touchesPodorozhnik(-108.25,-225.82,.35));
 for(const box of kioskCollisionBoxes)assert.ok(touchesPodorozhnik(box.x,box.z,0));
});

test('native terrain and the visual roof agree on the bank hall, low connector and open yard',async()=>{
  await initRigidPhysics();
  const square=JSON.parse(readFileSync('apps/web/public/world/lenin-square.json','utf8'));
  const map=new StreetMap(square);
  const model=makeSquarePerimeter(square,{load:()=>new T.Texture()} as T.TextureLoader).find(m=>m.id==='way/77790917')!;
  model.mass.updateMatrixWorld(true);
  const physics=new CityRigidPhysics(map,()=>true,undefined,(x,z)=>map.ground(x,z));
  try{
    physics.begin({x:-99,z:-157});physics.step(1/60);
    const o=physics.report().origin;
    for(const [x,z,expected] of [[-75,-137,22.679],[-99,-157,11.291],[-102,-133,0]]){
      const visual=new T.Raycaster(new T.Vector3(x,60,z),new T.Vector3(0,-1,0)).intersectObject(model.mass,true)[0]?.point.y;
      const ray=new Rapier.Ray({x:x-o.x,y:60-o.y,z:z-o.z},{x:0,y:-1,z:0});
      const hit=physics.engine.world.castRay(ray,70,true,Rapier.QueryFilterFlags.EXCLUDE_DYNAMIC);
      assert.ok(hit);
      const physical=60-hit.timeOfImpact;
      if(expected===0){assert.equal(visual,undefined);assert.ok(Math.abs(physical)<.30);}
      else{assert.ok(visual!==undefined && Math.abs(visual-expected)<.025);assert.ok(Math.abs(physical-visual)<.01);}
    }
  }finally{physics.engine.dispose();}
});
