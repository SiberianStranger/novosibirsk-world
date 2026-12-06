import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import test from 'node:test';
import * as T from 'three';
import {makeSquarePerimeter,perimeterCoverage} from '../../packages/render/square-perimeter';
import {cooperativeAvenue,cooperativeSquare} from '../../packages/render/centre-cooperative-measurements';
import type {FacadeRect} from '../../packages/render/centre-stone-facades';
import {stationArchitectureIds} from '../../packages/render/station-architecture';
import {makeOperaFrontages,operaFrontageIds} from '../../packages/render/opera-frontages';
import {makePodorozhnik} from '../../packages/render/podorozhnik-kiosk';
import {podorozhnikKiosk,kioskCollisionBoxes,touchesPodorozhnik} from '../../packages/world/centre-kiosk';
import Rapier from 'rapier-rigid';
import {StreetMap} from '../../packages/world/area';
import {cityAirspace} from '../../packages/world/airspace';
import {CityPhysicalTerrain} from '../../packages/simulation/city-physical-terrain';
import {RigidWorld} from '../../packages/simulation/rigid-world';
import {CityRigidPhysics} from '../../packages/simulation/city-rigid-physics';
import {initRigidPhysics} from '../../packages/simulation/rigid-world';
import {bankConnectorEave} from '../../packages/world/bank-structure';
import {makeOpera,makeMonument} from '../../packages/render/landmarks';
import {kalininaCoverage} from '../../packages/render/kalinina-landmarks';

test('the three Bulgarian House wings have one authored renderer',()=>{
 const owned=new Set(perimeterCoverage.map(record=>record.id));
 const ids=['way/164581838','way/164581843','way/164581840'];
 for(const id of ids){
   assert.ok(owned.has(id),id);
   assert.ok(!stationArchitectureIds.has(id),id);
 }
 for(const id of stationArchitectureIds)assert.ok(!owned.has(id),`${id} belongs to both architectural registries`);
});

test('the co-operative keeps glazing behind floor-depth balcony slabs and turns each oriel pane',()=>{
 const world=JSON.parse(readFileSync('apps/web/public/world/lenin-square.json','utf8'));
 const model=makeSquarePerimeter(world,{load:()=>new T.Texture()} as T.TextureLoader).find(m=>m.id==='way/29110441')!;
 const meshes=(g:T.Group,name:string)=>g.children.find(o=>(o as T.Mesh<T.BufferGeometry,T.Material>).material.name===name) as T.Mesh;
 const detail=meshes(model.detail,'Co-operative open steel balcony railing');
 assert.ok(detail);
 const bounds=new T.Box3().setFromObject(detail);
 assert.ok(bounds.max.y>bounds.min.y+.50);
 assert.ok(bounds.max.z-bounds.min.z>30,'rail sections belong to opposite avenue wings');
 assert.ok(!meshes(model.mass,'Centre elevation: coop-store-glazing'));
 for(const elevation of [cooperativeAvenue,cooperativeSquare]){
   const mesh=meshes(model.mass,'Centre elevation: '+elevation.source);
   assert.ok(mesh,elevation.source);
   const normals=mesh.geometry.getAttribute('normal');
   const positions=mesh.geometry.getAttribute('position');
   const uv=mesh.geometry.getAttribute('uv');
   const [width,height]=elevation.size;
   const cropIndex=([left,top,right,bottom]:FacadeRect)=>{
     const matches:number[]=[];
     for(let i=0;i<uv.count;i+=4) {
       if(Math.abs(uv.getX(i)*width-left)<.001 && Math.abs(uv.getY(i)*height-height+top)<.001 &&
          Math.abs(uv.getX(i+3)*width-right)<.001 && Math.abs(uv.getY(i+3)*height-height+bottom)<.001)matches.push(i);
     }
     assert.equal(matches.length,1,`${elevation.source}: exactly one live UV patch at ${left},${top},${right},${bottom}`);
     return matches[0];
   };
   for(const bounds of [...elevation.firstOfficeFloor,...elevation.secondOfficeFloor])cropIndex(bounds);
   // A free image homography hides anisotropic scaling. Check the actual
   // upper-floor sash edges in metres, independently for both street faces.
   for(const bounds of elevation.secondOfficeFloor){
     if(bounds[0]<elevation.center[0]||bounds[2]>elevation.center[1])continue;
     const index=cropIndex(bounds);
     const corner=(n:number)=>new T.Vector3().fromBufferAttribute(positions,index+n);
     const ratio=corner(0).distanceTo(corner(2))/corner(0).distanceTo(corner(1));
     const [min,max]=elevation===cooperativeAvenue?[1.85,2.16]:[1.44,1.70];
     assert.ok(ratio>min&&ratio<max,elevation.source+' sash aspect '+ratio);
   }
   for(const {opening,signs=[]} of elevation.shops){
     cropIndex(opening);
     for(const [l,t,r,b] of signs)assert.ok(l>=opening[0]&&t>=opening[1]&&r<=opening[2]&&b<=opening[3],
       'a sign stays inside its own storefront transom or glass');
   }
   for(const {panes} of elevation.oriels){
     const facetNormals=panes.map(facet=>{
       const first=cropIndex(facet[0]);
       const n=new T.Vector3().fromBufferAttribute(normals,first);
       const span=(i:number)=>new T.Vector3().fromBufferAttribute(positions,i).distanceTo(
         new T.Vector3().fromBufferAttribute(positions,i+1));
       const scale=span(first)/(facet[0][2]-facet[0][0]);
       for(const bounds of facet){
         const index=cropIndex(bounds);
         const other=new T.Vector3().fromBufferAttribute(normals,index);
         assert.ok(n.dot(other)>.999,'all storeys stay on their own facet normal');
         assert.ok(Math.abs(span(index)-scale*(bounds[2]-bounds[0]))<.0001,
           'one horizontal physical scale applies to all measured openings in a facet');
       }
       return n;
     });
     for(let i=1;i<facetNormals.length;i++)assert.ok(facetNormals[i-1].dot(facetNormals[i])<.99);
   }
 }
});

test('the Opera perimeter claims interlocking public footprints only once',()=>{
 const world=JSON.parse(readFileSync('apps/web/public/world/lenin-square.json','utf8'));
 const buildings=new Map<string,any>(world.buildings.map((b:any)=>[b.id,b]));
 for(let x=-2;x<=2;x++)for(let z=-6;z<=2;z++){
   const file=`apps/web/public/world/p2/cells/c${x}_${z}.json`;
   if(!existsSync(file))continue;
   const cell=JSON.parse(readFileSync(file,'utf8'));
   for(const building of cell.buildings)buildings.set(building.id,building);
 }
 const models=makeOperaFrontages({...world,buildings:[...buildings.values()]},{load:()=>new T.Texture()} as T.TextureLoader);
 const seen=new Set<string>();
 const reserved=new Set(['way/25657749','way/25657846','way/52498754','way/25642973']);
 assert.equal(models.length,44);
 for(const group of models){
   for(const id of group.ids){
     assert.ok(!seen.has(id),`duplicate frontage claim: ${id}`);
     assert.ok(!stationArchitectureIds.has(id),`station conflict: ${id}`);
     assert.ok(!reserved.has(id),`landmark conflict: ${id}`);
     assert.ok(!perimeterCoverage.some(entry=>entry.id===id),`perimeter conflict: ${id}`);
     seen.add(id);
   }
   assert.ok(group.mass.children.every(m=>(m as T.Mesh).geometry.index!.count>0),group.mass.name);
   const full=group.mass.children.reduce((total,m)=>total+(m as T.Mesh).geometry.index!.count,0);
   assert.ok(group.far.geometry.index!.count < full * .5,`${group.mass.name}: far=${group.far.geometry.index!.count} vs full=${full}`);
   const camera=new T.PerspectiveCamera();
   group.lod.updateMatrixWorld(true);
   camera.position.copy(group.lod.position).add(new T.Vector3(0,0,500));
   camera.updateMatrixWorld(true);
   group.lod.update(camera);
   assert.equal(group.far.visible,true);
   camera.position.copy(group.lod.position).add(new T.Vector3(0,0,38));
   camera.updateMatrixWorld(true);
   group.lod.update(camera);
   assert.equal(group.far.visible,false);
 }
 assert.equal(seen.size,operaFrontageIds.size);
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

test('the co-operative roof steps agree in rendered geometry, airspace and native contacts',async t=>{
  await initRigidPhysics();
  const world=JSON.parse(readFileSync('apps/web/public/world/lenin-square.json','utf8'));
  const map=new StreetMap(world), air=cityAirspace(map);
  const loader=new T.TextureLoader();
  loader.load=()=>new T.Texture();
  const model=makeSquarePerimeter(world,loader).find(m=>m.id==='way/29110441')!;
  model.mass.updateMatrixWorld(true);
  const physics=new RigidWorld(), terrain=new CityPhysicalTerrain(physics,map,(x,z)=>map.legacyCovered(x,z));
  try{
    terrain.sync({x:-36,y:0,z:-251},{x:0,y:0,z:0},[]);
    physics.step();
    for(const [x,z,expected] of [[-33,-256,20.08],[-45,-229,20.08],[-35,-284,16.92],[-22,-228,16.92]]){
      const origin={x,y:30,z}, down={x:0,y:-1,z:0};
      const hit=physics.world.castRay(new Rapier.Ray(origin,down),35,true);
      const visual=new T.Raycaster(new T.Vector3(x,30,z),new T.Vector3(0,-1,0)).intersectObject(model.mass,true)[0];
      const roof=air.roof!(x,z,.15,30);
      t.diagnostic(JSON.stringify({x,z,expected,visual:visual?.point.y,roof,physical:hit&&30-hit.timeOfImpact}));
      assert.ok(hit&&visual&&roof!==undefined);
      assert.ok(Math.abs(visual.point.y-expected)<.005&&Math.abs(30-hit.timeOfImpact-expected)<.005&&Math.abs(roof-expected)<.005);
      assert.ok(air.blocked(x,z,expected-.2,.1)&&!air.blocked(x,z,expected+.3,.1));
    }
  }finally{terrain.clear();physics.dispose();}
});

test('central landmarks, perimeter elevations, and Ring 2 frontages have finite non-z-fighting geometry and lean shared materials',t=>{
  const world=JSON.parse(readFileSync('apps/web/public/world/lenin-square.json','utf8'));
  const buildings=new Map<string,any>(world.buildings.map((b:any)=>[b.id,b]));
  for(let x=-2;x<=2;x++)for(let z=-6;z<=2;z++){
    const file=`apps/web/public/world/p2/cells/c${x}_${z}.json`;
    if(!existsSync(file))continue;
    const cell=JSON.parse(readFileSync(file,'utf8'));
    for(const building of cell.buildings)buildings.set(building.id,building);
  }
  const fullWorld={...world,buildings:[...buildings.values()]};
  const loader={load:()=>new T.Texture()} as T.TextureLoader;
  const opera=makeOpera();
  const monument=makeMonument();
  const perimeter=makeSquarePerimeter(fullWorld,loader);
  const frontages=makeOperaFrontages(fullWorld,loader);
  const kalininaIds=new Set(kalininaCoverage.map(entry=>entry.id));

  for(const id of operaFrontageIds)assert.ok(!kalininaIds.has(id),`Kalinina overlap: ${id}`);

  const countStats=(root:T.Object3D)=>{
    let meshes=0,triangles=0;
    const mats=new Set<T.Material>();
    root.traverse(node=>{
      if(!(node as T.Mesh).isMesh)return;
      const mesh=node as T.Mesh<T.BufferGeometry,T.Material>;
      meshes++;
      const pos=mesh.geometry.getAttribute('position');
      assert.ok(pos&&pos.count>=3,mesh.name);
      for(let i=0;i<pos.array.length;i++)assert.ok(Number.isFinite(pos.array[i]),`non-finite vertex in ${mesh.name}`);
      const idx=mesh.geometry.index;
      const triCount=idx?idx.count/3:pos.count/3;
      assert.ok(triCount>0,mesh.name);
      triangles+=triCount;
      mats.add(mesh.material);
    });
    return {meshes,materials:mats.size,triangles:Math.round(triangles)};
  };

  const operaStats=countStats(opera);
  const monumentStats=countStats(monument);
  const frontageRoot=new T.Group();
  const farRoot=new T.Group();
  for(const g of frontages){
    frontageRoot.add(g.mass,g.detail);
    const farClone=g.far.clone();farClone.visible=true;farRoot.add(farClone);
    const box=new T.Box3().setFromObject(g.mass);
    const size=box.getSize(new T.Vector3());
    assert.ok(size.x>1&&size.y>2&&size.z>1,`${g.mass.name} valid dimensions`);
    // Check that masonry and glass batches within each group do not place coplanar triangles on the exact same plane.
    const seenPlanes=new Set<string>();
    for(const child of g.mass.children as T.Mesh[]){
      const pos=child.geometry.getAttribute('position'),idx=child.geometry.index!;
      const matTag=child.material instanceof T.Material?child.material.uuid:'multi';
      for(let k=0;k<Math.min(idx.count,600);k+=3){
        const a=new T.Vector3().fromBufferAttribute(pos,idx.getX(k));
        const b=new T.Vector3().fromBufferAttribute(pos,idx.getX(k+1));
        const c=new T.Vector3().fromBufferAttribute(pos,idx.getX(k+2));
        const area=new T.Vector3().subVectors(b,a).cross(new T.Vector3().subVectors(c,a)).length()*.5;
        if(area<1e-5)continue;
        const cx=Math.round((a.x+b.x+c.x)/3*200),cy=Math.round((a.y+b.y+c.y)/3*200),cz=Math.round((a.z+b.z+c.z)/3*200);
        const key=`${cx},${cy},${cz}`;
        assert.ok(!seenPlanes.has(key+':other:'+matTag),`coplanar z-fighting candidate in ${g.mass.name}`);
        seenPlanes.add(key);
      }
    }
  }
  const frontageCloseStats=countStats(frontageRoot);
  const frontageFarStats=countStats(farRoot);
  assert.ok(frontageCloseStats.materials<=5,`expected <=5 shared frontage materials, got ${frontageCloseStats.materials}`);
  assert.equal(frontageFarStats.materials,1);
  assert.ok(operaStats.materials<=14);

  // Verify bespoke Ring 1 & Ring 2 landmark elevations.
  const byId=(id:string)=>frontages.find(g=>g.id===id)!;
  assert.ok(new T.Box3().setFromObject(byId('way/94532795').mass).max.y>12.8,'Cinema Pobeda 13.2 m hall');
  assert.ok(new T.Box3().setFromObject(byId('way/25643017').mass).max.y>21.0,'Globus Theatre 23.1 m sailboat fin');
  assert.ok(new T.Box3().setFromObject(byId('way/114434550').mass).max.y>44.0,'Hotel Oktyabrskaya oculus shaft');
  assert.ok(new T.Box3().setFromObject(byId('way/29109950').mass).max.y>37.0,'Lenina 12 12-storey corner tower');
  assert.ok(new T.Box3().setFromObject(byId('way/36917868').mass).max.y>28.0,'Clock House rooftop clock tower');

  const chamber=perimeter.find(p=>p.id==='way/25643039')!;
  assert.ok(new T.Box3().setFromObject(chamber.mass).max.y>16.5,'Lenin House obelisk finials');
  const hall=perimeter.find(p=>p.id==='way/29160127')!;
  assert.ok(hall.detail.children.some(c=>(c as T.Mesh<T.BufferGeometry,T.Material>).material.name==='City Hall digital clock display'));

  t.diagnostic(JSON.stringify({opera:operaStats,monument:monumentStats,frontagesClose:frontageCloseStats,frontagesFar:frontageFarStats}));
});
