import * as T from 'three';
import {DetailBatch} from './district-batch';
import type {Point} from '../world/area';

const stone=new T.MeshStandardMaterial({color:0xc5c2b4,roughness:.9});
const glass=new T.MeshStandardMaterial({color:0x63808a,roughness:.44});
const steel=new T.MeshStandardMaterial({color:0x657070,roughness:.68});
let letters:T.MeshBasicMaterial|undefined;
function roofLetters(){
  if(letters || typeof document==='undefined')return letters;
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=96;
  const ctx=canvas.getContext('2d')!;
  ctx.font='italic 64px Georgia, serif';ctx.textBaseline='middle';ctx.textAlign='center';
  ctx.fillStyle='#713e36';ctx.fillText('Универмаг   Юбилейный',512,46,1008);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  letters=new T.MeshBasicMaterial({map,transparent:true,alphaTest:.38,depthWrite:false});
  return letters;
}
export function jubileeShopFront(base:number,h:number,origin:Point){
  const a=[2467.62,-7486.64],b=[2547.04,-7533.68];
  const length=Math.hypot(b[0]-a[0],b[1]-a[1]),dx=(b[0]-a[0])/length,dz=(b[1]-a[1])/length;
  const nx=dz,nz=-dx,yaw=Math.atan2(nx,nz);
  const at=(u:number,y:number,d:number):[number,number,number]=>[(a[0]+b[0])/2+u*nz+d*nx-origin[0],base+y,(a[1]+b[1])/2-u*nx+d*nz-origin[1]];
  const batch=new DetailBatch();
  const box=(m:T.Material,u:number,y:number,d:number,w:number,hh:number,t:number)=>batch.box(m,at(u,y,d),[w,hh,t],yaw);
  box(stone,0,h*.51,.07,length-.2,h*.98,.16);
  box(glass,0,h*.48,.20,length-3.1,h*.68,.16);
  const panes=32,pitch=(length-3.2)/panes;
  for(let i=0;i<=panes;i++)box(steel,(i-panes/2)*pitch,h*.48,.32,.12,h*.70,.18);
  for(const level of [.22,.47,.71])box(steel,0,h*level,.32,length-3.2,.11,.18);
  box(stone,0,h*.91,.23,length,.17*h,.50);
  box(steel,0,h+.04,.13,length+.35,.14,.65);
  for(const u of [-length*.34,length*.33]){
    for(let i=0;i<4;i++)box(stone,u,.085*(i+1),2.16-i*.31,6.3,.17*(i+1),.42);
    box(stone,u,.34,.91,6.3,.68,1.44);
    box(steel,u,1.75,.39,2.71,2.18,.18);
    for(const side of [-1,1])box(glass,u+side*.66,1.78,.51,1.15,1.86,.06);
  }
  const sign=roofLetters();
  if(sign){
    for(const u of [-15,-7.5,0,7.5,15])box(steel,u,h+.62,-.35,.08,1.25,.08);
    batch.add(sign,new T.PlaneGeometry(32,2.1),at(0,h+1.04,-.27),yaw);
  }
  return batch.finish('Obyedineniya 80 street elevation');
}
