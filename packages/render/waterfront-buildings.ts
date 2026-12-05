import * as T from 'three';
import { insideSurface, type Building, type Point, type Square, type StreetMap } from '../world/area';
import { waterfrontBuildingIds } from '../world/waterfront';
import { facadeProject, type FaceProject, StationLettering, StationMesh, wallRect,stationGrain } from './station-mesh';
import { bankTube } from './waterfront-mesh';

const glass=[0x536d73,0x789392,0x2d474e,0x45595d,0x52686d,0x8ca3a2,0x476168];
const offwhite=0xd9d6c6, metal=0x657471, paleBlue=0x3d6777;
type Landmark = { name:string; walls:number; belt:number; roof:number; width:number; floors:number; mode:'brick'|'glass'|'stage'|'wheel'|'quay'|'hotel' };
const styles = new Map<string,Landmark>([
  ['way/79522685',{name:'Museum on the waterfront',walls:0x9e5a4b,belt:0xd1baa4,roof:0x526d61,width:2.85,floors:2,mode:'brick'}],
  ['way/29187156',{name:'River Terminal 2013 frontage',walls:0x9caaa7,belt:0xc6cbc2,roof:0x6b827e,width:3.96,floors:3,mode:'glass'}],
  ['way/25673032',{name:'River Park hotel',walls:0xc3c1ad,belt:0xacb7b9,roof:0x637477,width:3.23,floors:12,mode:'hotel'}],
  ['way/1057054426',{name:'Observation wheel base',walls:0xcfc8b8,belt:0x9baaab,roof:0x555f60,width:3.35,floors:2,mode:'wheel'}],
  ['way/1057054428',{name:'Main concert stage',walls:0x475454,belt:0x526260,roof:0x566565,width:5.4,floors:1,mode:'stage'}],
  ['way/92905238',{name:'River fleet ticket office',walls:0x879e9c,belt:0xc8d2c5,roof:0x637b79,width:3.1,floors:2,mode:'quay'}],
  ['way/411126271',{name:'Pier 54 pavilion',walls:0x809995,belt:0xb0c4ba,roof:0x728680,width:3.4,floors:2,mode:'quay'}],
]);

function shellRoof(mesh:StationMesh,site:Building,y:number,color:number) {
  const rings=site.rings.map(r=>r.slice(0,-1).map(([x,z])=>new T.Vector2(x,z)));
  const p=rings.flat();
  for(const triangle of T.ShapeUtils.triangulateShape(rings[0],rings.slice(1)))
    mesh.face(triangle.slice().reverse().map(i=>[p[i].x,y,p[i].y]),color);
}

function faceWindow(mesh:StationMesh,p:FaceProject,u:number,y:number,w:number,h:number,color:number,code:number, depth=.015) {
  wallRect(mesh,p,u-w/2,y,u+w/2,y+h,depth,color);
  wallRect(mesh,p,u-w/2+.074,y+.092,u+w/2-.074,y+h-.087,depth+.009,glass[code%glass.length]);
  wallRect(mesh,p,u-.026,y+.085,u+.026,y+h-.085,depth+.02,color);
  if(h>1.55)wallRect(mesh,p,u-w*.47,y+h*.68,u+w*.47,y+h*.68+.048,depth+.023,color);
}

function frontFor(a:Point,b:Point,site:Building) {
  const f=facadeProject(a,b),len=Math.hypot(b[0]-a[0],b[1]-a[1]);
  const [x,,z]=f(len/2,0,.2);
  return insideSurface(x,z,site)?facadeProject(a,b,-1):f;
}

function concertStage(mesh:StationMesh,lettering:StationLettering,site:Building,base:number) {
  const ring=site.rings[0];
  let front:{p:FaceProject;length:number;score:number}|undefined;
  for(let i=1;i<ring.length;i++){
    const a=ring[i-1],b=ring[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(length<7)continue;
    const p=frontFor(a,b,site),[x,,z]=p(length/2,0,0),[u,,v]=p(length/2,0,1);
    const towardAudience=((1205.8-x)*(u-x)+(2536.9-z)*(v-z))/Math.hypot(1205.8-x,2536.9-z);
    const score=towardAudience*length;
    if(!front||score>front.score)front={p,length,score};
  }
  if(!front)return;
  const {p,length}=front,[x,,z]=p(0,0,0),[u,,v]=p(0,0,1);
  const depth=Math.max(4.6,Math.min(13,Math.max(...ring.map(([a,b])=>(x-a)*(u-x)+(z-b)*(v-z)))));
  const floor=base+1.04, roofDepth=depth+.46;
  const crown=(t:number)=>base+6.10+1.62*Math.sin(t*Math.PI);
  mesh.box(p,length/2,base+.49,-depth/2,length,.99,depth,0x555a58);
  mesh.box(p,length/2,floor,-depth/2-.03,length,.16,depth+.18,0x4a514f);
  wallRect(mesh,p,.24,floor+.05,length-.24,base+6.28,-depth+.16,0x263137);
  for(let i=0;i<14;i++){
    const a=i/14,b=(i+1)/14,ax=length*a,bx=length*b,ay=crown(a),by=crown(b);
    mesh.face([p(ax,ay,.9),p(bx,by,.9),p(bx,by,-roofDepth),p(ax,ay,-roofDepth)],0x545b5b);
    mesh.face([p(ax,ay-.20,.9),p(bx,by-.20,.9),p(bx,by,.9),p(ax,ay,.9)],0x353d41);
    if(i%2===0)bankTube(mesh,p(ax,ay-.09,.64),p(ax,ay-.09,-depth-.23),.048,0x767975,4);
  }
  for(const side of [-1,1]){
    const x=side<0?.2:length-.2;
    for(const v of [.44,-depth+.26]){
      bankTube(mesh,p(x,base,v),p(x,crown(.018)-.11,v),.124,0x6c7370,5);
    }
    mesh.face([p(x,floor,-depth),p(x,floor,-.85),p(x,base+5.75,-.85),p(x,base+5.75,-depth)],0x414a4c);
    mesh.box(p,x+side*.39,base+3.71,.24,.63,2.78,.56,0x313c40);
    for(let i=0;i<5;i++)mesh.box(p,x+side*.39,base+2.57+i*.51,.537,.49,.38,.048,0x252d2f);
    mesh.box(p,x+side*1.17,base+2.78,.14,.98,2.21,.21,0x394547);
  }
  for(let i=0;i<4;i++)mesh.box(p,.92,base+.115*(i+1),.78-i*.178,1.54,.21,1.27-i*.21,0x807d73);
  lettering.place('МИХАЙЛОВСКАЯ НАБЕРЕЖНАЯ','#d5d7d0',p,length/2,base+5.72,length*.69,.55,-depth+.19);
}

function building(shell:StationMesh,art:StationMesh,lettering:StationLettering,site:Building,
  style:Landmark,base:number,map:StreetMap) {
  if(style.mode==='stage'){concertStage(art,lettering,site,base);return;}
  const height=site.height, floor=height/style.floors;
  let signPlaced=false;
  for(const ring of site.rings) for(let i=1;i<ring.length;i++) {
    const a=ring[i-1],b=ring[i],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(len<.13)continue;
    const p=frontFor(a,b,site),[x,,z]=p(len/2,0,0),[qx,,qz]=p(len/2,0,1);
    const riverFacing=qx-x<-.18&&qz-z>.18;
    shell.face([p(0,Math.min(base,map.terrainElevation(...a))-.21,0),p(len,Math.min(base,map.terrainElevation(...b))-.21,0),
      p(len,base+height,0),p(0,base+height,0)],style.walls,
      [[0,0],[len/2.8,0],[len/2.8,height/2.8],[0,height/2.8]]);
    if(len<1.1)continue;
    wallRect(art,p,0,base-.06,len,base+Math.min(.65,height/3),.036,0x696d68);
    art.box(p,len/2,base+height-.20,.14,len,.31,.32,style.belt);
    const count=Math.max(1,Math.round(len/style.width)), gap=len/count;
    const large=style.mode==='glass'||style.mode==='quay'||style.mode==='wheel';
    for(let level=0;level<style.floors;level++){
      if(style.mode==='brick'&&len<2.25)continue;
      const y=base+floor*(level+.18), high=floor*(large?.69:style.mode==='brick'?.56:.49);
      for(let j=0;j<count;j++) {
        const s=(j+.5)*gap;
        const width=gap*(large?.87:.56);
        faceWindow(art,p,s,y,width,high,style.belt,(i+j*7+level*3)%glass.length);
        if(style.mode==='brick'){
          art.box(p,s,y-.078,.12,width+.22,.087,.23,0xc9ad92);
          wallRect(art,p,s-width*.56,y+high+.08,s+width*.56,y+high+.165,.051,0xd7bda5);
        }
        if(large&&j>0)art.box(p,s-gap*.5,y+high*.5,.15,.088,high+.14,.22,style.belt);
      }
      if(large||style.mode==='brick')art.box(p,len/2,base+floor*(level+.04),.10,len,.12,.24,style.belt);
    }
    if(style.mode==='brick'){
      art.box(p,len/2,base+height-.51,.23,len,.29,.31,0x6a5e49);
      for(let u=.17;u<len;u+=.266)art.box(p,u,base+height-.54,.397,.062,.19,.035,0xa78c70);
      if(len>7&&riverFacing){
        art.box(p,len*.53,base+3.66,.56,4.3,.23,1.26,0x856d55);
        for(let k=-4;k<=4;k++)art.box(p,len*.53+k*.46,base+4.23,1.16,.046,.96,.046,0x484f49);
        art.box(p,len*.53,base+4.73,1.16,4.22,.065,.074,0x525149);
      }
    }
    if(!signPlaced && ((riverFacing&&len>22&&style.mode==='glass') || (len>20&&style.mode==='wheel') || (len>22&&style.mode==='hotel') || (len>7&&style.mode==='quay'))){
      const text=style.mode==='glass'?'РЕЧНОЙ ВОКЗАЛ':style.mode==='wheel'?'ДОМ С КОЛЕСОМ':style.mode==='hotel'?'RIVER PARK':
        site.id==='way/92905238'?'РЕЧФЛОТ':'ПРИЧАЛ 54';
      const signHeight=style.mode==='hotel'?base+height+.57:base+height-.74;
      lettering.place(text,style.mode==='wheel'?'#584736':'#e5e7e1',p,len*.5,signHeight,Math.min(21,len*.77),1.08,.32);
      signPlaced=true;
    }
  }
  shellRoof(shell,site,base+height,style.roof);
  if(style.mode==='brick'){
    const ring=site.rings[0];
    const long=ring.slice(1).map((b,i)=>({a:ring[i],b,d:Math.hypot(b[0]-ring[i][0],b[1]-ring[i][1])})).sort((a,b)=>b.d-a.d)[0];
    const cue=frontFor(long.a,long.b,site);
    const p:FaceProject=(x,y,v)=>cue(x+long.d*.54,y,v-5.0);
    return roof(art,p,long.d+1.5,11.4,base+height,2.72,style.roof);
  }
}

function roof(mesh:StationMesh,p:FaceProject,w:number,d:number,y:number,rise:number,material:number) {
  const a=p(-w/2,y,-d/2),b=p(w/2,y,-d/2),c=p(w/2,y,d/2),e=p(-w/2,y,d/2);
  const q=p(-w*.34,y+rise,0),r=p(w*.34,y+rise,0);
  mesh.face([a,b,r,q],material);
  mesh.face([e,q,r,c],material);
  mesh.face([a,q,e],material);
  mesh.face([b,c,r],material);
}

function wheel(mesh:StationMesh, site:Building, base:number) {
  const ring=site.rings[0],unique=ring.slice(0,-1);
  const x=unique.reduce((s,p)=>s+p[0]/unique.length,0),z=unique.reduce((s,p)=>s+p[1]/unique.length,0);
  const f:FaceProject=facadeProject([x,z],[x+.565,z-.825]);
  const height=base+37.7,radius=29.3,n=60,rim=0xa26040,bar=0x977158;
  const at=(i:number,d:number,r=radius)=>{
    const angle=i*2*Math.PI/n;
    return f(Math.cos(angle)*r,height+Math.sin(angle)*r,d);
  };
  for(const plane of [-2.08,2.08]){
    for(let i=0;i<n;i++){
      bankTube(mesh,at(i,plane),at(i+1,plane),.195,rim,5);
      bankTube(mesh,at(i,plane,radius-1.18),at(i+1,plane,radius-1.18),.093,bar,4);
      if(i%2===0)bankTube(mesh,f(0,height,plane*.37),at(i,plane),.047,0x8f7a67,4);
    }
    bankTube(mesh,f(-13.8,base+site.height,plane*1.55),f(0,height,plane),.57,0x926345,8);
    bankTube(mesh,f(13.8,base+site.height,plane*1.55),f(0,height,plane),.57,0x926345,8);
  }
  bankTube(mesh,f(0,height,-3.15),f(0,height,3.15),1.6,0x786450,10);
  for(let i=0;i<n;i+=2){
    bankTube(mesh,at(i,-2.08),at(i,2.08),.08,bar,4);
    const angle=i*2*Math.PI/n,u=Math.cos(angle)*radius,y=height+Math.sin(angle)*radius;
    mesh.box(f,u,y-1.36,0,1.86,1.99,1.66,0x9cabad);
    mesh.box(f,u,y-2.37,0,1.86,.27,1.67,0xad6e46);
    for(const side of [-1,1]){
      wallRect(mesh,f,u-.773,y-1.97,u+.773,y-.71,side*.84,0x4d666b);
      wallRect(mesh,f,u-.035,y-1.97,u+.035,y-.70,side*.851,0xaeb7aa);
    }
  }
}

export function makeWaterfrontBuildings(world:Square,map:StreetMap) {
  const root=new T.Group(),lettering=new StationLettering();
  root.name='Historic Mikhailovskaya Embankment landmarks';
  if(!map.waterfront)return root;
  const plaster=stationGrain('plaster'),brick=stationGrain('brick');
  for(const site of world.buildings) {
    if(!waterfrontBuildingIds.has(site.id))continue;
    const style=styles.get(site.id)!;
    const shell=new StationMesh(),art=new StationMesh(),base=map.terrainElevation(...site.rings[0][0]);
    building(shell,art,lettering,site,style,base,map);
    if(style.mode==='wheel')wheel(art,site,base);
    if(style.mode!=='stage'){
      const solid=shell.finish(style.name,style.mode==='brick'?brick:plaster);
      solid.castShadow=true;
      root.add(solid);
    }
    root.add(art.finish(style.name+' trim, fixtures and glazing'));
  }
  root.add(lettering.finish('Waterfront lettering'));
  return root;
}
