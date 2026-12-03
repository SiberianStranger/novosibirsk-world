import * as T from 'three';
import {DetailBatch} from './district-batch';
import {podorozhnikKiosk as k} from '../world/centre-kiosk';

export function makePodorozhnik(loader:T.TextureLoader){
  const b=new DetailBatch(), yellow=new T.MeshStandardMaterial({color:0xe4ae30,roughness:.72}),
    green=new T.MeshStandardMaterial({color:0x346b47,roughness:.80}),
    sash=new T.MeshStandardMaterial({color:0xe0e4d8,roughness:.71}),
    glass=new T.MeshStandardMaterial({color:0x61787a,roughness:.45});
  const shape=new T.Shape();
  const ring=[[-1.99,1.38],[1.10,1.38],[1.99,.57],[1.99,-1.38],[-1.99,-1.38]];
  ring.forEach(([x,z],i)=>i?shape.lineTo(x,-z):shape.moveTo(x,-z));shape.closePath();
  const body=(m:T.Material,y:number,h:number,scale:number)=>{
    const g=new T.ExtrudeGeometry(shape,{depth:h,bevelEnabled:false}).rotateX(-Math.PI/2).scale(scale,1,scale);
    b.add(m,g,[0,y,0]);
  };
  body(green,.03,.29,1.015);body(yellow,.32,2.29,1);body(yellow,2.61,.43,1.08);
  const box=(m:T.Material,x:number,y:number,z:number,w:number,h:number,d:number,a=0)=>b.box(m,[x,y,z],[w,h,d],a);
  for(const [x,w] of [[-.96,1.03],[.38,.68]]){
    box(sash,x,1.48,1.398,w,1.72,.052);
    box(glass,x,1.48,1.439,w-.11,1.60,.033);
    box(sash,x,1.93,1.46,w-.09,.045,.042);
  }
  box(sash,1.57,1.48,1.00,.76,1.70,.064,.74);
  box(glass,1.60,1.48,1.035,.65,1.58,.044,.74);
  box(sash,2.015,1.46,-.41,.055,1.45,1.20);box(glass,2.05,1.46,-.41,.035,1.34,1.10);
  const map=loader.load((import.meta.env?.BASE_URL??'./')+'scenery/centre/kiosk-roundel.jpg');map.colorSpace=T.SRGBColorSpace;
  const menuMap=loader.load((import.meta.env?.BASE_URL??'./')+'scenery/centre/kiosk-menu.jpg');menuMap.colorSpace=T.SRGBColorSpace;
  const menu=new T.MeshStandardMaterial({name:'Podorozhnik service menu',map:menuMap,roughness:.68});
  b.add(menu,new T.PlaneGeometry(.91,.56),[-.96,1.62,1.467]);
  const artwork=new T.MeshStandardMaterial({name:'Podorozhnik roundel',map,roughness:.80});
  const g=new T.CircleGeometry(.53,28);b.add(artwork,g,[-1.44,3.04,1.54]);
  const group=b.finish('Podorozhnik kiosk at the northbound platform');group.position.set(k.x,0,k.z);group.rotation.y=k.yaw;
  return group;
}
