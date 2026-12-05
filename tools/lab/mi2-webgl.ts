import {createMaturePedestrian} from '../../packages/render/mature-pedestrian';
import * as T from 'three';
import {makeMi2} from '../../packages/render/mi2';
import {parkedMi2,helicopter,neutralFlight} from '../../packages/simulation/aircraft';
(async()=>{
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
renderer.setSize(900,560);
const scene=new T.Scene(),camera=new T.PerspectiveCamera(34,900/560,.05,120);
scene.background=new T.Color(0xb9cddd);
const sky=new T.HemisphereLight(0xffffff,0x96938c,2.0),sun=new T.DirectionalLight(0xfff7ee,2.35);scene.add(sky,sun);
const a=makeMi2();scene.add(a.root);
const actor=await createMaturePedestrian();scene.add(actor.root);actor.root.updateMatrixWorld(true);

const s={...parkedMi2(120),x:0,z:0,yaw:0,running:true,occupied:true,grounded:false,rpm:1,velocityZ:27};
const air=helicopter(s,{ready:()=>true,blocked:()=>false,floor:()=>0,landable:()=>true});
const views=[[9,2,1,0,1.55,.5],[-9,2,1,0,1.55,.5],[2,2.4,7.6,0,1.55,1.92],[0,1.7,.4,0,1.5,2.45],[10,3,12,0,1.8,-1],[12,4,-10,0,1.8,-1],[-13,6,-8,0,1.6,-1],[8,5,12,0,1.7,-1],[6,4,14,0,1.8,-1]];
for(let i=0;i<views.length;i++){
 if(i>3)for(let k=0;k<45;k++){air.step(1/60,{...neutralFlight,cyclicRight:1,collective:1});a.update(s,1/60);}
 else a.update(s,0);
 const [x,y,z,tx,ty,tz]=views[i],center=new T.Vector3(s.x,s.y,s.z);
 sun.position.set(4*Math.cos(i*1.1),5,4*Math.sin(i*1.1));
 camera.position.set(x,y,z).add(center);camera.lookAt(new T.Vector3(tx,ty,tz).add(center));
 a.root.updateMatrixWorld(true);
 actor.update(1/60,0,0,0,false,undefined,undefined,{...a.pilotSeat,carrier:a.root.matrixWorld});
 const pelvis=actor.root.getObjectByName('Pelvis')!.getWorldPosition(new T.Vector3());
 const error=pelvis.distanceTo(a.pilotSeat.hip.clone().applyMatrix4(a.root.matrixWorld));
 if(error>.002)throw Error('pilot left seat at frame '+i+' by '+error+' m');
 renderer.render(scene,camera);
 const res=await fetch('/frame/'+i,{method:'POST',body:await new Promise<Blob>((resolve,reject)=>renderer.domElement.toBlob(b=>b?resolve(b):reject(Error('PNG encoding failed'))))});
 if(!res.ok)throw Error('capture failed');
}
await fetch('/done',{method:'POST',body:JSON.stringify(renderer.info.render)});
})().catch(e=>fetch('/done',{method:'POST',body:'FAILED '+e.stack}));
