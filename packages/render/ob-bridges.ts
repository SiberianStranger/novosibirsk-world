import * as T from 'three';
import { obBridgeBounds, obBridgeLength, obBridgeProbe, obBridgeSamples, obBridgeSection, obBridgeUnderside, obBridges, obRampHeight, obSideOpening,
  type BridgeRoad, type BridgeSection } from '../world/ob-bridges';
import { finish, MetroMesh, stone, type V3 } from './metro-mesh';

const face=(p:BridgeSection,x:number,y=0):V3=>[p.x+p.nx*x,p.y+y,p.z+p.nz*x];
const gap=(x:number,z:number,b:ReturnType<typeof obBridgeBounds>)=>
  Math.hypot(Math.max(b.minX-x,0,x-b.maxX),Math.max(b.minZ-z,0,z-b.maxZ));
const relative=(a:V3,b:V3,f:number):V3=>[a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f,a[2]+(b[2]-a[2])*f];

function ribbon(m:MetroMesh,material:T.Material,a:BridgeSection,b:BridgeSection,left:number,right:number,y=0,ramp=false) {
  const uv=[left/4,a.s/4,right/4,a.s/4,right/4,b.s/4,left/4,b.s/4];
  const point=(section:BridgeSection,offset:number):V3=>{
    const result=face(section,offset,y);
    if(ramp)result[1]=obRampHeight(result[0],result[2],section.y)+y;
    return result;
  };
  m.quad(material,point(a,left),point(a,right),point(b,right),point(b,left),uv);
}

function column(m:MetroMesh,p:BridgeSection,width:number,depth:number,bottom:number,top:number,material:T.Material,
  chamfer=.95) {
  const tx=p.nz,tz=-p.nx;
  const corners=[
    [-width/2+chamfer,-depth/2],[width/2-chamfer,-depth/2],[width/2,-depth/2+chamfer],
    [width/2,depth/2-chamfer],[width/2-chamfer,depth/2],[-width/2+chamfer,depth/2],
    [-width/2,depth/2-chamfer],[-width/2,-depth/2+chamfer],
  ];
  const at=([u,v]:number[],y:number,scale:number):V3=>[p.x+(u*p.nx+v*tx)*scale,y,p.z+(u*p.nz+v*tz)*scale];
  for(let i=0;i<corners.length;i++){
    const a=corners[i],b=corners[(i+1)%corners.length],length=Math.hypot(a[0]-b[0],a[1]-b[1]);
    m.quad(material,at(a,bottom,1.12),at(b,bottom,1.12),at(b,top,.89),at(a,top,.89),
      [0,0,length/3,0,length/3,(top-bottom)/3,0,(top-bottom)/3]);
  }
  m.quad(material,at(corners[0],top,.90),at(corners[1],top,.90),at(corners[4],top,.90),at(corners[5],top,.90));
}

function arc(m:MetroMesh,bridge:BridgeRoad,metal:T.Material,stay:T.Material) {
  if(!bridge.arch)return;
  const [a,b]=bridge.arch, span=b-a;
  function bow(t:number,side:number):V3 {
    const p=obBridgeSection(bridge,a+t*span), rise=4*t*(1-t),lane=bridge.carriageway/2+.17-3.42*rise;
    return face(p,side*lane,.34+rise*70);
  }
  for(let i=0;i<80;i++)for(const side of [-1,1]){
    m.strip(metal,bow(i/80,side),bow((i+1)/80,side),1.67,2.07);
  }
  for(let i=4;i<=32;i+=4)m.strip(metal,bow(i/36,-1),bow(i/36,1),.68,.76);
  for(let i=0;i<28;i++)for(const dir of [-1,1]){
    const base=obBridgeSection(bridge,a+span*(i+1)/29);
    for(const lean of [-1,1]){
      const t=(i+1+lean*2.7)/29;
      if(t<.02||t>.98)continue;
      m.strip(stay,face(base,dir*(bridge.carriageway/2+.17),.32),bow(t,dir),.068,.069);
    }
    m.box(metal,...face(base,dir*(bridge.carriageway/2+.17),.30),.52,.51,.57,Math.atan2(-base.nz,base.nx));
  }
}

function lamps(m:MetroMesh,bridge:BridgeRoad,start:number,end:number,iron:T.Material,light:T.Material) {
  const interval=bridge.id==='oktyabrsky'?25.6:33;
  for(let s=Math.ceil((start-6)/interval)*interval+6;s<end;s+=interval)for(const dir of [-1,1]){
    const p=obBridgeSection(bridge,s),edge=dir*(bridge.width/2-.63);
    const h=bridge.id==='oktyabrsky'?6.6:8.7;
    const foot=face(p,edge,.15), shaft=face(p,edge,h-.8),tip=face(p,edge-dir*1.72,h+.02);
    const yaw=Math.atan2(-p.nz,p.nx);
    m.add(iron,new T.CylinderGeometry(.15,.24,.92,8),relative(foot,face(p,edge,1.07),.5),yaw);
    m.strip(iron,face(p,edge,1),shaft,.095,.097);
    m.strip(iron,shaft,tip,.078,.079);
    m.box(iron,...tip,.72,.13,.36,yaw);
    m.box(light,...face(p,edge-dir*1.74,h-.061),.39,.052,.25,yaw);
  }
}

function archHaunch(m:MetroMesh,bridge:BridgeRoad,a:BridgeSection,b:BridgeSection,metal:T.Material) {
  const [start,end]=bridge.abutments;
  if(a.s<start||b.s>end)return;
  const lower=(p:BridgeSection)=>-obBridgeUnderside(bridge,p.s);
  for(const side of [-1,1]){
    const x=side*(bridge.width/2-1.46);
    const al=face(a,x,lower(a)),bl=face(b,x,lower(b));
    m.strip(metal,al,bl,.34,.29);
    m.strip(metal,al,face(b,x,-.57),.22,.23);
    m.strip(metal,face(a,x,-.60),bl,.17,.18);
    m.strip(metal,bl,face(b,x,-.50),.27,.25);
  }
}

function gallery(m:MetroMesh,a:BridgeSection,b:BridgeSection,steel:T.Material,roof:T.Material,shade:T.Material) {
  for(const side of [-1,1]){
    const x=side*5.14;
    m.quad(steel,face(a,x,-.38),face(b,x,-.38),face(b,x,3.3),face(a,x,3.3));
    const w=x+side*.015;
    m.quad(shade,face(a,w,1.42),face(b,w,1.42),face(b,w,2.46),face(a,w,2.46));
    m.strip(steel,face(a,w,2.50),face(b,w,2.50),.13,.12);
  }
  const mids:readonly [number,number][]=[[-5.16,3.3],[-4.2,3.66],[-2.2,3.98],[2.2,3.98],[4.2,3.66],[5.16,3.3]];
  for(let i=1;i<mids.length;i++){
    const [x,y]=mids[i-1],[xx,yy]=mids[i];
    m.quad(roof,face(a,x,y),face(a,xx,yy),face(b,xx,yy),face(b,x,y));
  }
  for(const side of [-1,1]){
    const p=face(a,side*5.17,1.42);
    m.strip(steel,p,face(a,side*5.17,2.47),.092,.1);
  }
}

function track(mesh:MetroMesh,a:BridgeSection,b:BridgeSection,offset:number,base:T.Material,steel:T.Material) {
  ribbon(mesh,base,a,b,offset-1.31,offset+1.31,.022);
  for(const side of [-1,1]) {
    const rail=offset+side*.76;
    mesh.strip(steel,face(a,rail,.17),face(b,rail,.17),.074,.105);
  }
}

function transsibTrusses(mesh:MetroMesh,bridge:BridgeRoad,steel:T.Material) {
  const [start,end]=bridge.abutments;
  const supports=[start,...bridge.piers.map(p=>p.s).filter(s=>s>start+1&&s<end-1),end];
  for(let i=1;i<supports.length;i++){
    const first=supports[i-1],length=supports[i]-first;
    const bays=Math.max(6,Math.round(length/9.8));
    const rise=Math.min(12,length*.134);
    const section=(j:number)=>obBridgeSection(bridge,first+length*j/bays);
    for(let j=0;j<=bays;j++){
      const a=section(j);
      const h=j===0||j===bays?2.8:rise;
      const b=j<bays?section(j+1):a;
      const next=j+1===bays?2.8:rise;
      for(const side of [-1,1]){
        const x=side*2.68;
        mesh.strip(steel,face(a,x,.12),face(a,x,h),.27,.34);
        if(j===bays)continue;
        mesh.strip(steel,face(a,x,-.34),face(b,x,-.34),.51,.68);
        mesh.strip(steel,face(a,x,h),face(b,x,next),.36,.48);
        const fromTop=j<bays/2;
        mesh.strip(steel,face(a,x,fromTop?h:.12),face(b,x,fromTop?.12:next),.32,.34);
      }
      if(j>0&&j<bays) mesh.strip(steel,face(a,-2.68,h),face(a,2.68,h),.27,.31);
      if(j>0&&j<bays-1)
        mesh.strip(steel,face(a,(j%2?1:-1)*2.68,h),face(b,(j%2?-1:1)*2.68,next),.17,.21);
    }
  }
}

function tunnelHeadwall(mesh:MetroMesh,p:BridgeSection,concrete:T.Material) {
  for(const side of [-1,1]){
    const outer=side*6.92,inner=side*5.06;
    mesh.quad(concrete,face(p,outer,-.41),face(p,inner,-.41),face(p,inner,3.44),face(p,outer,4.65));
    mesh.quad(concrete,face(p,outer,4.65),face(p,inner,3.44),face(p,inner*.57,4.1),face(p,outer*.57,4.86));
  }
  mesh.quad(concrete,face(p,-3.9444,4.86),face(p,-2.8842,4.1),face(p,2.8842,4.1),face(p,3.9444,4.86));
}

export function makeObBridges(asphaltTexture:T.Texture) {
  const root=new T.Group();root.name='Ob crossings before February 2022';
  const asphalt=new T.MeshLambertMaterial({color:0xaaa7a1,map:asphaltTexture,side:T.DoubleSide});
  const farAsphalt=finish(0x4c4a49,.035),concrete=stone('Bridge precast concrete',[162,159,146],1.15,true);
  const iron=finish(0x5f6664,.06,.57,.26),rail=finish(0x9ba19b,.04,.53,.32),
    red=finish(0xb32f2b,.05,.48,.45),stay=finish(0x827d75,.06,.46,.31),glaze=finish(0x425052,.06,.39,.26);
  const metro=finish(0xc6c9c2,.065,.63,.13),bolt=finish(0x76736b,.08,.58),line=finish(0xece8d5,.08),
    yellow=finish(0xc4a653,.06),light=finish(0xffecc1,.36);
  const truss=finish(0x5c6668,.048,.60,.39),ballast=finish(0x665e52,.075),sleeper=finish(0x756d63,.05);
  const embankment=stone('Railway embankment material',[128,116,93],1.85,true);
  const lods:{near?:T.Group;far:T.Group;parent:T.Group;detail:()=>T.Group;bounds:ReturnType<typeof obBridgeBounds>}[]=[];
  for(const bridge of obBridges) {
    const group=new T.Group();group.name=bridge.name;root.add(group);
    const main=new MetroMesh();
    for(const pier of bridge.piers) {
      const p=obBridgeSection(bridge,pier.s),top=p.y-.7;
      column(main,p,pier.width,pier.depth,pier.foot,top,concrete,Math.min(pier.depth/3,2.05));
      main.box(concrete,p.x,top-.18,p.z,pier.width+.72,.74,pier.depth+.87,Math.atan2(-p.nz,p.nx));
      for(const side of [-1,1])main.box(bolt,...face(p,side*(pier.width*.36),-.51),1.95,.28,1.27,Math.atan2(-p.nz,p.nx));
    }
    arc(main,bridge,red,stay);
    if(bridge.id==='transsib')transsibTrusses(main,bridge,truss);
    if(bridge.id==='metro')for(const index of [1,15]){
      const [x,z]=bridge.line[index],p=obBridgeProbe(bridge,x,z);
      if(p)tunnelHeadwall(main,obBridgeSection(bridge,p.s),concrete);
    }
    group.add(main.finish(bridge.name+' supports'));
    const span=obBridgeLength(bridge);
    for(let start=0;start<span;start+=224) {
      const first=start,end=Math.min(span,first+224);
      // Both detail levels follow the same vertical samples. The distant mesh
      // uses open silhouettes without the small fixtures and lattice members.
      const sections=obBridgeSamples(bridge,first,end,bridge.ramp?6:9);
      function build(detailed:boolean) {
        const mesh=new MetroMesh(),[from,to]=bridge.abutments;
        const edge=bridge.width/2,road=bridge.carriageway/2;
        for(let i=1;i<sections.length;i++){
          const a=sections[i-1],b=sections[i],shaft=(a.s+b.s)/2;
          if(bridge.surfaceRange&&(shaft<bridge.surfaceRange[0]||shaft>bridge.surfaceRange[1]))continue;
          const bridgeBody=shaft>=from&&shaft<=to;
          const depth=bridgeBody?bridge.girderDepth:.77;
          if(bridge.lanes){
            ribbon(mesh,detailed?asphalt:farAsphalt,a,b,-road,road,0,bridge.ramp);
            if(bridge.ramp) {
              for(const side of [-1,1]){
                const u=side*edge;
                const lower=(p:BridgeSection,y:number):V3=>{
                  const at=face(p,u,y);
                  return [at[0],obRampHeight(at[0],at[2],p.y)+y,at[2]];
                };
                mesh.quad(concrete,lower(a,0),lower(a,-.72),lower(b,-.72),lower(b,0));
              }
              continue;
            }
            if(a.s<first||b.s>end)continue;
            for(const side of [-1,1]){
              if(bridge.ramp||obSideOpening(bridge,a,side)||obSideOpening(bridge,b,side))continue;
              ribbon(mesh,concrete,a,b,side<0?-edge:road,side<0?-road:edge,.115);
              const x=side*edge;
              mesh.quad(concrete,face(a,x,.095),face(a,x,-.59),face(b,x,-.59),face(b,x,.095));
              if(detailed)mesh.quad(concrete,face(a,side*road,.116),face(a,side*road,0),face(b,side*road,0),face(b,side*road,.116));
            }
          }else if(bridge.id==='metro'){
            gallery(mesh,a,b,metro,metro,glaze);
            ribbon(mesh,concrete,a,b,-edge,edge);
          }else{
            ribbon(mesh,iron,a,b,-edge,edge);
            for(const side of [-1,1])ribbon(mesh,concrete,a,b,side*1.4,side*edge,.02);
            if(!bridgeBody)for(const side of [-1,1]){
              const leftBank=shaft<from;
              const rise=(p:BridgeSection)=>leftBank?7+13*Math.min(1,p.s/from):Math.max(.15,p.y+.13);
              const run=(p:BridgeSection)=>side*(edge+rise(p)*1.42);
              mesh.quad(embankment,face(a,side*edge,-.28),face(a,run(a),-rise(a)),
                face(b,run(b),-rise(b)),face(b,side*edge,-.28));
            }
          }
          if(!bridge.lanes){
            const centers=bridge.id==='metro'?[-1.865,1.865]:[0];
            for(const offset of centers)track(mesh,a,b,offset,ballast,rail);
            if(bridge.id==='transsib'){
              mesh.strip(truss,face(a,0,5.55),face(b,0,5.55),.034,.031);
              const wire=(p:BridgeSection)=>face(p,0,6.15+Math.cos(p.s*Math.PI/16)*.38);
              mesh.strip(truss,wire(a),wire(b),.027,.027);
            }
          }
          const drop=bridge.id==='oktyabrsky'?1.13:depth;
          mesh.quad(iron,face(a,-edge+.74,-drop),face(a,edge-.74,-drop),
            face(b,edge-.74,-drop),face(b,-edge+.74,-drop));
          for(const side of [-1,1]){
            const x=side*(edge-.73), y=bridge.id==='metro'?-.35:-.49;
            mesh.quad(iron,face(a,x,y),face(a,x,-drop),face(b,x,-drop),face(b,x,y));
            if(bridge.lanes&&!bridge.ramp&&!obSideOpening(bridge,a,side)&&!obSideOpening(bridge,b,side)){
              const r=side*(edge-.18);
              if(detailed){
                mesh.strip(rail,face(a,r,1.16),face(b,r,1.16),.075,.075);
                mesh.strip(rail,face(a,r,.52),face(b,r,.52),.045,.053);
              }else mesh.quad(rail,face(a,r,1.10),face(b,r,1.10),face(b,r,1.25),face(a,r,1.25));
            }
          }
          if(bridge.id==='oktyabrsky'&&bridgeBody){
            if(detailed)archHaunch(mesh,bridge,a,b,iron);
            else for(const side of [-1,1]){
              const x=side*(edge-1.46);
              mesh.quad(iron,face(a,x,-1.10),face(b,x,-1.10),face(b,x,-obBridgeUnderside(bridge,b.s)),
                face(a,x,-obBridgeUnderside(bridge,a.s)));
            }
          }
          if(!detailed||!bridge.lanes||bridge.ramp)continue;
          ribbon(mesh,line,a,b,-road+.18,-road+.285,.017);
          ribbon(mesh,line,a,b,road-.285,road-.18,.017);
          if(bridge.median) {
            ribbon(mesh,concrete,a,b,-bridge.median/2,bridge.median/2,.063);
            const x=bridge.median/2-.17;
            for(const side of [-1,1])mesh.strip(iron,face(a,side*x,.39),face(b,side*x,.39),.13,.21);
          }else for(const side of [-1,1])ribbon(mesh,yellow,a,b,side*.09-.046,side*.09+.046,.018);
        }
        if(detailed&&!bridge.lanes) {
          const centers=bridge.id==='metro'?[-1.865,1.865]:[0];
          for(let s=Math.ceil(first/.64)*.64;s<end;s+=.64) {
            const point=obBridgeSection(bridge,s);
            for(const offset of centers)
              mesh.box(sleeper,...face(point,offset,.071),2.48,.12,.23,Math.atan2(-point.nz,point.nx));
          }
        }
        if(detailed&&bridge.lanes&&!bridge.ramp) {
          const median=(bridge.median??0)/2,lane=(road-median)/3;
          for(let s=Math.ceil(first/12)*12;s<end;s+=12) {
            const a=obBridgeSection(bridge,s),b=obBridgeSection(bridge,Math.min(end,s+4.28));
            for(const side of [-1,1])for(const division of [1,2]) {
              const x=side*(median+division*lane);
              ribbon(mesh,line,a,b,x-.056,x+.056,.019);
            }
          }
          for(let s=Math.ceil(first/2.75)*2.75;s<end;s+=2.75)for(const side of [-1,1]){
            const p=obBridgeSection(bridge,s),x=side*(edge-.18);
            if(obSideOpening(bridge,p,side))continue;
            mesh.strip(iron,face(p,x,.135),face(p,x,1.14),.055,.078);
            if(bridge.id==='oktyabrsky'&&s+1.28<end){
              const next=obBridgeSection(bridge,s+1.28);
              mesh.strip(rail,face(p,x,.53),face(next,x,.894),.034,.039);
            }
          }
          lamps(mesh,bridge,first,end,iron,light);
        }
        return mesh.finish(bridge.name+(detailed?' close section':' distant section'));
      }
      const farGroup=build(false);
      const pad=bridge.width;
      const bounds={minX:Math.min(...sections.map(p=>p.x))-pad,maxX:Math.max(...sections.map(p=>p.x))+pad,
        minZ:Math.min(...sections.map(p=>p.z))-pad,maxZ:Math.max(...sections.map(p=>p.z))+pad};
      group.add(farGroup);
      lods.push({far:farGroup,bounds,parent:group,detail:()=>build(true)});
    }
  }
  function update(x:number,y:number,z:number) {
    obBridges.forEach((bridge,i)=>{
      root.children[i].visible=gap(x,z,obBridgeBounds(bridge))<(Math.max(0,y)*3+1600)*2.6;
    });
    for(const lod of lods){
      const horizontal=gap(x,z,lod.bounds);
      const scale=Math.hypot(horizontal,Math.max(0,y-18)*1.3);
      const close=lod.parent.visible&&scale<(lod.near?.visible?278:244);
      if(close&&!lod.near) {
        lod.near=lod.detail();
        lod.parent.add(lod.near);
      }
      if(lod.near){
        lod.near.visible=close;
        if(scale>440) {
          lod.near.traverse(object=>{if(object instanceof T.Mesh)object.geometry.dispose();});
          lod.parent.remove(lod.near);
          lod.near=undefined;
        }
      }
      lod.far.visible=!close;
    }
  }
  return {root,update};
}
