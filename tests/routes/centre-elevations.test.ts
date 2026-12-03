import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import test from 'node:test';
import * as T from 'three';
import {makeSquarePerimeter} from '../../packages/render/square-perimeter';
import {makePodorozhnik} from '../../packages/render/podorozhnik-kiosk';
import {podorozhnikKiosk,kioskCollisionBoxes,touchesPodorozhnik} from '../../packages/world/centre-kiosk';
import {bankConnectorEave} from '../../packages/render/bank-roofs';

test('centre elevations occupy the surveyed buildings and eight individual oak leaves occupy the bank entrances',()=>{
 const world=JSON.parse(readFileSync('apps/web/public/world/lenin-square.json','utf8'));
 const west=JSON.parse(readFileSync('apps/web/public/world/p2/cells/c-1_-1.json','utf8'));
 const indexed=new Map(world.buildings.map((b:{id:string})=>[b.id,b]));west.buildings.forEach((b:{id:string})=>indexed.set(b.id,b));
 const paths:string[]=[];
 const loader={load:(name:string)=>{paths.push(name);const map=new T.Texture();map.name=name;return map;}} as T.TextureLoader;
 const groups=makeSquarePerimeter({...world,buildings:[...indexed.values()]},loader);
 const owners:Record<string,string>={bank:'77790917','coop-square':'29110441','coop-avenue':'29110441','university-end':'29110443',
   'university-front':'29110443','hall-front':'29160127','hall-side':'29160127',telecom:'61733444','arcade-sign':'164581843'};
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

test('the kiosk fits the northern platform and native obstacles follow its chamfer',()=>{
 const {x,z}=podorozhnikKiosk,loader={load:()=>new T.Texture()} as T.TextureLoader;
 const model=makePodorozhnik(loader),bounds=new T.Box3().setFromObject(model);
 assert.ok(bounds.max.y>3 && bounds.max.y<4);
 assert.ok(touchesPodorozhnik(x,z,0));assert.ok(!touchesPodorozhnik(-108.25,-225.82,.35));
 for(const box of kioskCollisionBoxes)assert.ok(touchesPodorozhnik(box.x,box.z,0));
});
