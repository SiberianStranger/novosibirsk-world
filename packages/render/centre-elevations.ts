import * as T from 'three';
import {DetailBatch} from './district-batch';
import {bankConnectorEave} from '../world/bank-structure';

type Vec=[number,number,number];
export interface CentreFace {span:number;cx:number;cz:number;yaw:number;at(u:number,y:number,d:number):Vec}
type Rect=readonly [number,number,number,number];
type Relief={rect:Rect;depth:number};
export interface CentreWork {mass:DetailBatch;detail:DetailBatch;h:number;m:{
  trim:T.Material;wall:T.Material;steel:T.Material;base:T.Material;glass:T.Material;frame:T.Material;
  universitySign:T.Material;roof:T.Material
};centre:(name:string)=>T.MeshStandardMaterial}

function quad(batch:DetailBatch,mat:T.Material,positions:Vec[],uv=[0,1,1,1,0,0,1,0]){
  const mesh=new T.BufferGeometry();
  mesh.setAttribute('position',new T.Float32BufferAttribute(positions.flat(),3));mesh.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  mesh.setIndex([0,2,1,2,3,1]);mesh.computeVertexNormals();batch.add(mat,mesh,[0,0,0]);
}
function box(w:CentreWork,f:CentreFace,mat:T.Material,u:number,y:number,d:number,width:number,height:number,depth:number){
  w.detail.box(mat,f.at(u,y,d),[width,height,depth],f.yaw);
}
function panel(w:CentreWork,f:CentreFace,mat:T.Material,u:number,y:number,d:number,width:number,height:number){
  w.mass.add(mat,new T.PlaneGeometry(width,height),f.at(u,y,d),f.yaw);
}
// Rectangles are fractions of the rectified source image, measured from the upper left.
// Divide along every physical depth discontinuity instead of printing a raised pier across an opening.
function elevation(w:CentreWork,f:CentreFace,mat:T.Material,relief:Relief[]=[],holes:Rect[]=[],
    section:readonly[number,number]=[0,1],height=w.h,offset=.09){
  const [from,to]=section, bounds=[...relief.map(r=>r.rect),...holes];
  const xs=[...new Set([from,to,...bounds.flatMap(r=>[r[0],r[2]]).filter(x=>x>from&&x<to)])].sort((a,b)=>a-b);
  const ys=[...new Set([0,1,...bounds.flatMap(r=>[r[1],r[3]]).filter(y=>y>0&&y<1)])].sort((a,b)=>a-b);
  const point=(x:number,y:number,d:number)=>f.at(((x-from)/(to-from)-.5)*f.span,(1-y)*height,d);
  const contains=(r:Rect,x:number,y:number)=>x>r[0]&&x<r[2]&&y>r[1]&&y<r[3];
  const depth=(x:number,y:number)=>offset+relief.reduce((n,r)=>contains(r.rect,x,y)?Math.max(n,r.depth):n,0);
  for(let i=1;i<xs.length;i++)for(let j=1;j<ys.length;j++){
    const a=xs[i-1],b=xs[i],t=ys[j-1],s=ys[j],x=(a+b)/2,y=(t+s)/2;
    if(holes.some(r=>contains(r,x,y)))continue;
    const d=depth(x,y);
    quad(w.mass,mat,[point(a,t,d),point(b,t,d),point(a,s,d),point(b,s,d)],[a,1-t,b,1-t,a,1-s,b,1-s]);
    const left=depth(a-.00001,y),right=depth(b+.00001,y),up=depth(x,t-.00001),down=depth(x,s+.00001);
    if(d>left)quad(w.detail,w.m.trim,[point(a,t,left),point(a,t,d),point(a,s,left),point(a,s,d)]);
    if(d>right)quad(w.detail,w.m.trim,[point(b,t,d),point(b,t,right),point(b,s,d),point(b,s,right)]);
    if(d>up)quad(w.detail,w.m.trim,[point(a,t,up),point(b,t,up),point(a,t,d),point(b,t,d)]);
    if(d>down)quad(w.detail,w.m.trim,[point(a,s,d),point(b,s,d),point(a,s,down),point(b,s,down)]);
  }
}
function creases(positions:number[],width:number,top:number,bottom:number,depth:number):Relief[]{
  return positions.map(x=>({rect:[x-width/2,top,x+width/2,bottom],depth}));
}
function steps(w:CentreWork,f:CentreFace,u:number,width:number){
  for(let n=0;n<3;n++)box(w,f,w.m.base,u,.07*(n+1),.74-n*.21,width,.14*(n+1),.35);
}

export function gosbankElevation(w:CentreWork,[front,south,connector,returnWall]:CentreFace[]){
  const red=w.m.wall,wood=new T.MeshStandardMaterial({name:'Gosbank four-leaf oak portals',color:0x5e3b27,roughness:.79});
  elevation(w,front,w.centre('bank'),[{rect:[0,0,.209,1],depth:.41},{rect:[0,.60,.19,1],depth:.54}]);
  for(const position of [-.395,.42]){
    const u=position*front.span,width=3.75;
    box(w,front,red,u,2.15,.67,width+.45,3.72,.42);
    for(let i=0;i<4;i++){
      const dx=(i-1.5)*width/4;
      box(w,front,wood,u+dx,1.67,.93,width/4-.04,2.68,.11);
      panel(w,front,w.m.glass,u+dx,1.97,1.0,width/4-.18,1.33);
      box(w,front,w.m.frame,u+dx+.24,1.37,1.02,.024,.28,.04);
    }
    box(w,front,red,u,3.54,1.09,width+1.2,.28,1.55);steps(w,front,u,width+.25);
  }
  if(south){
    for(let i=0;i<4;i++)for(const y of [4.4,10.15,16.0])
      panel(w,south,w.m.glass,(i-1.5)*south.span*.20,y,.08,2.2,3.4);
    box(w,south,red,south.span*.35,9,.09,3.0,16,.18);
    for(let j=0;j<8;j++)panel(w,south,w.m.glass,south.span*.35,2.6+j*1.78,.20,2.05,1.51);
  }
  if(connector){
    // The low red service connection runs west against the blue building.
    for(const y of [2.25,6.8])for(const u of [-.32,-.10,.13,.35])
      panel(w,connector,w.m.glass,connector.span*u,y,.07,1.16,1.5);
    box(w,connector,red,0,9.35,.17,connector.span,.38,.48);
    box(w,connector,w.m.roof,0,bankConnectorEave-.06,.20,connector.span+.08,.16,.65);
  }
  if(returnWall){
    const centre=returnWall.span*.105, width=returnWall.span*.39;
    const photographed=w.centre('bank-return');
    const columns=[[13,54],[86,130],[158,200]];
    for(const [i,[l,r]] of columns.entries()){
      const u=centre+(i-1)*width*.335;
      for(const [top,bottom,y] of [[43,126,15.75],[151,238,9.58]]){
        const a=l/208,b=r/208,t=1-top/246,s=1-bottom/246;
        const half=width*.103,hh=2.20;
        quad(w.mass,photographed,[returnWall.at(u-half,y+hh,.15),returnWall.at(u+half,y+hh,.15),
          returnWall.at(u-half,y-hh,.15),returnWall.at(u+half,y-hh,.15)],[a,t,b,t,a,s,b,s]);
      }
      panel(w,returnWall,w.m.steel,u,19.83,.11,1.35,.58);
    }
    for(const x of [-1,0,1]){
      box(w,returnWall,w.m.frame,centre+x*width*.335,3.4,.14,1.32,3.87,.15);
      panel(w,returnWall,w.m.glass,centre+x*width*.335,3.4,.235,1.15,3.65);
    }
  }
}

export function cooperativeElevation(w:CentreWork,f:CentreFace,avenue:boolean){
  const image=avenue?'coop-avenue':'coop-square',atlas=w.centre(image);
  const bays=avenue?[[.195,.261],[.750,.813]]:[[.106,.223],[.709,.825]];
  const y0=avenue ? .102 : .135,y1=avenue ? .705 : .684,top=avenue ? .165 : .115;
  const left=avenue ? .171 : .089,right=avenue ? .835 : .849;
  const holes:Rect[]=[[0,0,left,top],[right,0,1,top],...bays.map(([a,b]):Rect=>[a,y0,b,y1])];
  const piers=avenue?[.340,.404,.469,.531,.595,.656]:[.366,.489,.614];
  elevation(w,f,atlas,creases(piers,avenue ? .018 : .023,.18,.68,.23),holes);
  for(const [a,b] of bays){
    const widths=avenue?[0,.19,.50,.80,1]:[0,.25,.74,1];
    const depth=avenue?[.12,.69,.91,.67,.12]:[.12,.77,.77,.12];
    const files=avenue?['oriel-a-left','oriel-a-front','oriel-a-centre-right','oriel-a-right']:
      ['oriel-s-left','oriel-s-front','oriel-s-right'];
    const at=(i:number,t:number)=>f.at((a+(b-a)*widths[i]-.5)*f.span,(1-t)*w.h,depth[i]);
    for(let i=0;i<files.length;i++){
      quad(w.mass,w.centre(files[i]),[at(i,y0),at(i+1,y0),at(i,y1),at(i+1,y1)]);
      if(i===0 || i===files.length-1){
        const run=(b-a)*f.span*(widths[i+1]-widths[i]),rise=depth[i+1]-depth[i];
        const angle=-Math.atan2(rise,run),width=Math.hypot(run,rise),start=(a+(b-a)*widths[i]-.5)*f.span;
        const bar=(s:number,t:number,bw:number,bh:number)=>{
          const centre=f.at(start+s*run+.025*Math.sin(angle),(1-(y0+t*(y1-y0)))*w.h,depth[i]+s*rise+.025*Math.cos(angle));
          w.detail.box(w.m.frame,centre,[bw,bh,.045],f.yaw+angle);
        };
        for(const s of [.09,.92])bar(s,.5,.045,(y1-y0)*w.h*.96);
        for(const t of (avenue?[.135,.188,.485,.64]:[.395,.555]))bar(.505,t,width*.83,.065);
      }
      quad(w.detail,w.m.trim,[f.at((a+(b-a)*widths[i]-.5)*f.span,(1-y0)*w.h,.05),f.at((a+(b-a)*widths[i+1]-.5)*f.span,(1-y0)*w.h,.05),at(i,y0),at(i+1,y0)]);
    }
    const u=((a+b)/2-.5)*f.span;
    box(w,f,w.m.trim,u,(1-y1)*w.h,.43,(b-a)*f.span,.14,.90);
    steps(w,f,u,(b-a)*f.span*.72);
  }
  // Continuous rail over the higher central attic; the white sky in the cutout is excluded.
  const rail=w.m.steel;
  box(w,f,rail,0,w.h+.32,.05,(right-left)*f.span,.045,.05);
  const posts=Math.round((right-left)*f.span/1.3);
  for(let i=0;i<=posts;i++)box(w,f,rail,(left-.5+(right-left)*i/posts)*f.span,w.h+.16,.045,.045,.34,.045);
}

export function universityElevation(w:CentreWork,faces:CentreFace[]){
  const [end,right,centre,left,back,southStep,northJoin,northStep]=faces;
  const broad=w.centre('university-front'),narrow=w.centre('university-end');
  elevation(w,end,narrow,[...creases([.026,.115,.35,.456,.603,.72,.85,.974],.028,.17,.77,.22),
    {rect:[0,.105,1,.150],depth:.48},{rect:[0,.751,1,.772],depth:.30}]);
  const ornament=creases([.038,.106,.208,.256,.32,.366,.426,.495,.554,.622,.682,.743,.792,.894,.969],.018,.19,.766,.19);
  ornament.push({rect:[0,.12,1,.147],depth:.42},{rect:[0,.766,1,.79],depth:.32});
  // The two end wings stand forward of the recessed avenue section in the mapped footprint.
  for(const [f,range] of [[left,[0,.218]],[centre,[northJoin?.span ? .255 : .218,.779]],[right,[.779,1]]] as const){
    elevation(w,f,broad,ornament,[],range);
  }
  if(northJoin)elevation(w,northJoin,broad,ornament,[],[.218,.255]);
  if(southStep)elevation(w,southStep,broad,[],[],[.774,.790]);
  if(northStep)elevation(w,northStep,broad,[],[],[.208,.225]);
  for(const a of [.264,.753])steps(w,centre,((a-.218)/.561-.5)*centre.span,2.55);
  const signMid=-centre.span/2+.9+13.1/2;
  panel(w,centre,w.m.universitySign,signMid,3.76,.65,13.1,.61);
  if(back)elevation(w,back,narrow,[],[],[.16,.81]);
}

export function hallElevation(w:CentreWork,[front,side]:CentreFace[]){
  const frontArt=w.centre('hall-front'),sideArt=w.centre('hall-side');
  // Three small bays at either end and seven wide centre bays; the middle three contain doors.
  const r=creases([.025,.214,.294,.38,.452,.538,.62,.706,.788,.976],.030,.14,.86,.34);
  r.push({rect:[0,.072,1,.105],depth:.57},{rect:[0,.88,1,.91],depth:.20});
  elevation(w,front,frontArt,r);
  for(const u of [-.080,0,.079]){
    steps(w,front,u*front.span,2.7);
    box(w,front,w.m.trim,u*front.span,3.95,.63,2.74,.17,1.32);
  }
  elevation(w,side,sideArt,[...creases([.174,.313,.448,.579,.712,.849],.069,.145,.93,.45),
    {rect:[0,.105,1,.151],depth:.70}]);
  steps(w,side,.506*side.span-side.span/2,2.2);
  const flag=w.centre('oblast-flag.png');flag.side=T.DoubleSide;
  const russian=[0xf6f5ef,0x204eaa,0xbb3332].map(color=>new T.MeshStandardMaterial({color,side:T.DoubleSide,roughness:1}));
  for(const [i,u] of [-2.45,2.45].entries()){
    box(w,front,w.m.steel,u,w.h+1.55,-1.40,.052,3.1,.052);
    const tip=w.h+2.92;
    const at=(x:number,v:number)=>front.at(u+x*1.95,tip-v*1.26-.12*x,-1.40+.27*Math.sin(Math.PI*x));
    for(let j=0;j<4;j++){
      const a=j/4,b=(j+1)/4;
      for(let k=0;k<(i?1:3);k++){
        const t=i?0:k/3,s=i?1:(k+1)/3;
        quad(w.detail,i?flag:russian[k],[at(a,t),at(b,t),at(a,s),at(b,s)],[a,1-t,b,1-t,a,1-s,b,1-s]);
      }
    }
  }
}
export function telecomElevation(w:CentreWork,[north,end,rear]:CentreFace[]){
  const blue=w.centre('telecom');blue.roughness=.40;blue.metalness=.13;
  elevation(w,north,blue);
  // The projecting end is an aluminium louvre stack alongside the taller service shaft.
  const aluminium=new T.MeshStandardMaterial({color:0x9ca8af,metalness:.32,roughness:.62});
  const navy=new T.MeshStandardMaterial({color:0x294562,metalness:.15,roughness:.46});
  box(w,end,navy,0,w.h*.55,.16,end.span-.5,w.h*.76,.40);
  const endGlass=new T.MeshStandardMaterial({color:0x7f939f,metalness:.22,roughness:.43});
  for(let j=0;j<9;j++){
    const y=8.55+j*2.55;
    box(w,end,endGlass,0,y+.88,.43,end.span-.92,1.75,.18);
    box(w,end,aluminium,0,y-.04,.46,end.span-.88,.21,.34);
    for(const u of [-.25,0,.25])box(w,end,w.m.steel,u*end.span,y+.88,.54,.058,1.74,.08);
  }
  // The secondary tower sits on the narrow east projection of the mapped building.
  const shaft=[[-119.28,-163.44],[-114.28,-164.28],[-110.42,-164.92],[-108.76,-156.25],[-117.62,-154.77]];
  const shaftSection=(material:T.Material,bottom:number,top:number,expansion:number)=>{
    const cx=-114.02,cz=-159.845;
    const footprint=new T.Shape(shaft.map(([x,z])=>new T.Vector2(cx+(x-cx)*expansion,-cz-(z-cz)*expansion)));
    w.mass.add(material,new T.ExtrudeGeometry(footprint,{depth:top-bottom,bevelEnabled:false}).rotateX(-Math.PI/2),[0,bottom,0]);
  };
  shaftSection(aluminium,6.9,w.h-2.8,1.035);
  shaftSection(navy,w.h-2.8,w.h+1.5,1.045);
  shaftSection(aluminium,w.h+1.5,w.h+1.64,1.055);
  if(rear)for(let j=0;j<5;j++)for(let i=0;i<11;i++)
    panel(w,rear,w.m.glass,(i-5)*rear.span/11,5+j*5.35,.075,2.0,2.7);
}

export function decorateArcade(w:CentreWork,f:CentreFace){
  const start=[-97.84,-230.11],finish=[-60.05,-216.68];
  const dx=finish[0]-start[0],dz=finish[1]-start[1],length=Math.hypot(dx,dz),yaw=Math.atan2(-dz,dx);
  for(const [fraction,name,span] of [[.43,'arcade-sign',12.5],[.805,'arcade-kitchen',11.3]] as const){
    const x=start[0]+dx*fraction+Math.sin(yaw)*.69,z=start[1]+dz*fraction+Math.cos(yaw)*.69;
    const height=name==='arcade-sign'?span*54/640:span*55/600;
    w.detail.box(w.m.frame,[x,4.68,z],[span+.12,height+.08,.12],yaw);
    w.mass.add(w.centre(name),new T.PlaneGeometry(span,height),[x+.072*Math.sin(yaw),4.68,z+.072*Math.cos(yaw)],yaw);
  }
  // Small semicircular crown and balcony fronts are visible in view 24 above the arcade.
  for(const u of [-f.span*.37,f.span*.37]){
    box(w,f,w.m.trim,u,w.h*.54,.24,.64,w.h*.77,.50);
    box(w,f,w.m.trim,u,w.h-.54,.58,1.18,.49,1.14);
  }
}
export function towerBalcony(w:CentreWork,f:CentreFace,u:number,y:number,width:number){
  const half=width/2,segments=9,front:Vec[]=[];
  for(let i=0;i<=segments;i++){
    const a=Math.PI*i/segments;
    front.push(f.at(u-half*Math.cos(a),y-.79,.24+.92*Math.sin(a)));
  }
  const top=new T.Shape();top.moveTo(-half,-.18);top.lineTo(-half,-.24);
  for(let i=0;i<=segments;i++)top.lineTo(-half*Math.cos(Math.PI*i/segments),-.24-.92*Math.sin(Math.PI*i/segments));
  top.lineTo(half,-.18);top.closePath();
  w.detail.add(w.m.base,new T.ExtrudeGeometry(top,{depth:.07,bevelEnabled:false}).rotateX(-Math.PI/2),f.at(u,y-.11,0),f.yaw);
  for(let i=0;i<segments;i++){
    const [a,b]=[front[i],front[i+1]];
    const up=(p:Vec,h:number):Vec=>[p[0],p[1]+h,p[2]];
    quad(w.mass,w.m.trim,[up(a,.72),up(b,.72),a,b]);

    quad(w.detail,w.m.base,[up(a,.77),up(b,.77),up(a,.71),up(b,.71)]);
  }
}
export function towerCrown(w:CentreWork,fs:CentreFace[]){
  for(const f of fs){
    const gable=new T.Shape();
    gable.moveTo(-3.7,0);gable.lineTo(3.7,0);gable.lineTo(3.7,.62);gable.lineTo(2.4,.62);
    gable.lineTo(2.4,1.55);gable.bezierCurveTo(1.4,3.06,-1.4,3.06,-2.4,1.55);
    gable.lineTo(-2.4,.62);gable.lineTo(-3.7,.62);gable.closePath();
    w.mass.add(w.m.trim,new T.ExtrudeGeometry(gable,{depth:.32,bevelEnabled:false}),f.at(0,w.h+.40,-1.13),f.yaw);
    const glass=new T.Shape();glass.moveTo(-1.16,0);glass.lineTo(1.16,0);glass.lineTo(1.16,.62);
    glass.absarc(0,.62,1.16,0,Math.PI,false);glass.closePath();
    w.mass.add(w.m.glass,new T.ShapeGeometry(glass),f.at(0,w.h+.65,-.78),f.yaw);
    box(w,f,w.m.steel,0,w.h+1.45,-.74,.075,1.61,.07);
    for(const y of [3.15,3.49,6.65])box(w,f,w.m.trim,0,y,.21,f.span+.10,.14,.44);
    for(let i=0;i<3;i++){
      const u=(i-1)*f.span/3;
      panel(w,f,w.m.glass,u,5.12,.12,1.18,1.35);
      box(w,f,w.m.trim,u,4.40,.20,1.38,.12,.38);
    }
  }
}
