import * as T from 'three';
import { DetailBatch } from './district-batch';

export type V3 = [number,number,number];
export const finish = (color:number, ambient=.14, roughness=.78, metalness=.03) =>
  new T.MeshStandardMaterial({color,roughness,metalness,emissive:color,emissiveIntensity:ambient,side:T.DoubleSide});

export function stone(name:string, rgb:V3, size:number, darkSeams=false) {
  const n=darkSeams?256:128, texels=new Uint8Array(n*n*4);
  let seed=137;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const a=Math.sin(2*Math.PI*(3*x/n+y/n)+1.7*Math.sin(2*Math.PI*y/n));
    const vein=Math.pow(Math.max(0,1-Math.abs(a)),6);
    const tile=64, iTile=Math.floor(x/tile),jTile=Math.floor(y/tile);
    const shade=(((iTile*17+jTile*11+iTile*jTile*5)%17)-8)*1.15;
    const joint=(x%tile===0||y%tile===0) ? -16 : 0;
    const grain=(seed/4294967296-.5)*18+(darkSeams ? shade+joint : 8*Math.sin(2*Math.PI*(x/n+2*y/n))-21*vein);
    const i=(y*n+x)*4;
    for(let k=0;k<3;k++)texels[i+k]=Math.max(0,Math.min(255,rgb[k]+grain));
    texels[i+3]=255;
  }
  const map=new T.DataTexture(texels,n,n);
  map.wrapS=map.wrapT=T.RepeatWrapping;map.colorSpace=T.SRGBColorSpace;
  map.generateMipmaps=true;map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;map.anisotropy=4;map.needsUpdate=true;
  const m=finish(0xffffff,.07,.65);m.name=name;m.map=map;m.emissiveMap=map;m.userData.metres=darkSeams?size*4:size;return m;
}

export class MetroMesh {
  private batch=new DetailBatch();
  add(m:T.Material,g:T.BufferGeometry,center:V3,yaw=0){this.batch.add(m,g,center,yaw);}
  box(m:T.Material,x:number,y:number,z:number,w:number,h:number,d:number,yaw=0){
    const g=new T.BoxGeometry(w,h,d);
    const repeat=m.userData.metres;
    if(repeat){
      const p=g.attributes.position,normal=g.attributes.normal,uv=g.attributes.uv;
      for(let i=0;i<p.count;i++){
        const up=Math.abs(normal.getY(i))>.5, side=Math.abs(normal.getX(i))>.5;
        uv.setXY(i,(side?p.getZ(i)+z:p.getX(i)+x)/repeat,(up?p.getZ(i)+z:p.getY(i)+y)/repeat);
      }
    }
    this.add(m,g,[x,y,z],yaw);
  }
  strip(m:T.Material,a:V3,b:V3,width:number,depth:number){
    const from=new T.Vector3(...a),to=new T.Vector3(...b),delta=to.clone().sub(from);
    const g=new T.BoxGeometry(width,delta.length(),depth);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize()));
    this.add(m,g,from.lerp(to,.5).toArray() as V3);
  }
  quad(m:T.Material,a:V3,b:V3,c:V3,d:V3,uv=[0,0,1,0,1,1,0,1]){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute([...a,...b,...c,...d],3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    g.setIndex([0,1,2,0,2,3]);g.computeVertexNormals();this.add(m,g,[0,0,0]);
  }
  finish(name:string){return this.batch.finish(name);}
}

export function graphic(name:string,width:number,height:number,draw:(c:CanvasRenderingContext2D,w:number,h:number)=>void) {
  const material=finish(0xffffff,.34,.72);
  material.name=name;
  if(typeof document==='undefined')return material;
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d')!;draw(ctx,width,height);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  material.map=map;material.emissiveMap=map;return material;
}

export function lettering(name:string,label:string,background:string,ink:string,wide=1024) {
  return graphic(name,wide,112,(ctx,w,h)=>{
    ctx.fillStyle=background;ctx.fillRect(0,0,w,h);ctx.fillStyle=ink;ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.font='bold 73px Arial, sans-serif';ctx.fillText(label,w/2,h*.54,w*.94);
  });
}
