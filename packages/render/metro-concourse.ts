import * as T from 'three';
import { metroPassageLevel, metroTransferDividerSegments, metroTransfers, transferNodes,
  type MetroNode, type MetroTransferId } from '../world/metro-dzerzhinskaya';
import { metroLayout } from '../world/metro-layout';
import { finish, lettering, MetroMesh, stone, type V3 } from './metro-mesh';

type Path = { nodes:readonly MetroNode[]; widths?:readonly number[] };
type ConcourseStyle = {
  floor:T.Material; wall:T.Material; ceiling:T.Material; trim:T.Material; light:T.Material;
  skirting:T.Material;
};
function normal(a: MetroNode,b: MetroNode): [number,number] {
  const l=Math.hypot(b[0]-a[0],b[1]-a[1]);
  return [(b[1]-a[1])/l, (a[0]-b[0])/l];
}
function corners({nodes,widths}:Path) {
  return nodes.map(([x,z,y],i)=>{
    const a=i?normal(nodes[i-1],nodes[i]):normal(nodes[0],nodes[1]);
    const b=i===nodes.length-1?a:normal(nodes[i],nodes[i+1]);
    const nx=(a[0]+b[0])/2,nz=(a[1]+b[1])/2;
    const r=(widths?.[i]??metroLayout.passageWidth/2)/Math.max(.52,nx*b[0]+nz*b[1]);
    return [[x-r*nx,y,z-r*nz],[x+r*nx,y,z+r*nz]] as [V3,V3];
  });
}
const mix = (a:V3,b:V3,t:number):V3 => [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
const lift = ([x,y,z]:V3,h:number):V3 => [x,y+h,z];
const along = (a:V3,b:V3) => Math.hypot(a[0]-b[0],a[2]-b[2]);
const poly = (m:MetroMesh,material:T.Material,a:V3,b:V3,c:V3,d:V3,vertical=false) => {
  const scale=material.userData.metres??1;
  const distance=along(a,b)/scale;
  const span=(vertical ? Math.abs(d[1]-a[1]) : along(a,d))/scale;
  m.quad(material,a,b,c,d,[0,0,distance,0,distance,span,0,span]);
};

export function addConcourse(m:MetroMesh, paths:readonly Path[], style:ConcourseStyle,
  options:{ceilingHeight?:number; staircaseOnlyEnd?:boolean; openRailStart?:number}={}) {
  const {floor,wall,ceiling,trim,light,skirting}=style, height=options.ceilingHeight??3.15;
  const added=new Set<string>();
  for(const path of paths) {
    const rings=corners(path);
    for(let i=1;i<path.nodes.length;i++){
      const [x,z,y]=path.nodes[i-1],[xx,zz,yy]=path.nodes[i];
      const key=JSON.stringify([path.nodes[i-1],path.nodes[i]]);
      if(added.has(key))continue;
      added.add(key);
      const len=Math.hypot(xx-x,zz-z),rise=yy-y;
      if (len<.001)continue;
      const yaw=Math.atan2(xx-x,zz-z);
      const topOpen=options.staircaseOnlyEnd&&i===path.nodes.length-1;
      const bottomOpen=i===1?options.openRailStart??0:0;
      const steps=Math.abs(rise)>.36&&Math.abs(rise/len)>.095;
      const pieces=steps?Math.ceil(Math.abs(rise)/.153):Math.ceil(len/2.2);
      const [a,b]=rings[i-1], [c,d]=rings[i];
      let previousY=y;
      for(let k=0;k<pieces;k++){
        const s=k/pieces,t=(k+1)/pieces;
        let aa=mix(a,c,s),bb=mix(b,d,s),cc=mix(a,c,t),dd=mix(b,d,t);
        const one=aa[1],two=cc[1];
        if(steps){
          previousY=k?previousY:y;
          const stepY=rise<0?one:two;
          aa=[aa[0],stepY,aa[2]];bb=[bb[0],stepY,bb[2]];cc=[cc[0],stepY,cc[2]];dd=[dd[0],stepY,dd[2]];
          if(Math.abs(stepY-previousY)>.01)poly(m,skirting,aa,bb,[bb[0],previousY,bb[2]],[aa[0],previousY,aa[2]],true);
          previousY=stepY;
        }
        poly(m,floor,aa,bb,dd,cc);
        if(steps&&(k===0||k===pieces-1)){
          const from=lift(mix(aa,bb,.04),.003),to=lift(mix(aa,bb,.96),.003);
          m.strip(style.trim,from,to,.05,.015);
        }
        if(!topOpen && (k+.5)*len/pieces>=bottomOpen)
          poly(m,ceiling,lift(aa,height),lift(bb,height),lift(dd,height+two-one),lift(cc,height+two-one));
        for(const [left,right] of [[aa,cc],[bb,dd]]){
          const aMid=mix(left,right,.5);
          const adjoining=paths.some(other=>other!==path&&
            Math.abs((metroPassageLevel(aMid[0],aMid[2],other.nodes,other.widths,.06)??Infinity)-aMid[1])<.36);
          if(adjoining)continue;
          const open=topOpen||(k+.5)*len/pieces<bottomOpen;
          const top=topOpen?.19:open?1.03:height;
          poly(m,wall,left,right,lift(right,top),lift(left,top),true);
          poly(m,skirting,lift(left,.015),lift(right,.015),lift(right,.20),lift(left,.20),true);
        }
      }
      if(steps && rise<0 && Math.abs(yy-previousY)>.01)
        poly(m,skirting,c,d,lift(d,previousY-yy),lift(c,previousY-yy),true);
      const lamps=Math.ceil(len/6);
      if(!topOpen)for(let j=0;j<lamps;j++){
        const t=(j+.5)/lamps;
        if(t*len<bottomOpen)continue;
        m.box(trim,x+(xx-x)*t,y+rise*t+height-.06,z+(zz-z)*t,.35,.12,1.06,yaw);
        m.box(light,x+(xx-x)*t,y+rise*t+height-.128,z+(zz-z)*t,.25,.051,.91,yaw);
      }
      if(steps){
        for(const [left,right] of [[a,c],[b,d]]){
          m.strip(trim,lift(mix(left,[x,y,z],.065),.96),lift(mix(right,[xx,yy,zz],.065),.96),.059,.059);
          if(topOpen)for(let j=0;j<=pieces;j+=3){
            const p=mix(left,right,j/pieces);
            m.strip(trim,p,lift(p,1.04),.047,.047);
            if(j+3<=pieces){
              const q=mix(left,right,(j+3)/pieces),mid=lift(mix(p,q,.5),.86);
              const a=lift(mix(p,q,.2),.53),b=lift(mix(p,q,.5),.29),c=lift(mix(p,q,.8),.53);
              for(const [a1,b1] of [[mid,a],[a,b],[b,c],[c,mid]])m.strip(trim,a1,b1,.035,.029);
            }
          }
        }
      }
    }
  }
}

export function concourseMaterials() {
  const floor=stone('Quarried granite stair treads',[129,123,115],.62,true);
  const wall=stone('Pale marble cladding',[206,198,183],.62,true);
  floor.emissiveIntensity=.44;wall.emissiveIntensity=.31;
  return {floor,wall,ceiling:finish(0xdad8d2,.30),trim:finish(0x575b58,.26,.41,.45),
    light:finish(0xfff5d6,1,.43),skirting:finish(0x4f504a,.35)};
}

function directionSign(m:MetroMesh,text:string,x:number,y:number,z:number,yaw:number,width=3.7) {
  m.box(finish(0x343839,.35),x,y,z,width,.40,.14,yaw);
  const sign=lettering(text,text,'#e4e3d5','#272e32');
  m.add(sign,new T.PlaneGeometry(width-.13,.265).rotateY(yaw),[x+Math.sin(yaw)*.083,y,z+Math.cos(yaw)*.083]);
}

export function createInterchange(id:MetroTransferId) {
  // Krasny's local frame is the reference frame for both meshes.
  const path={nodes:transferNodes(id,'krasny'),widths:metroTransfers[id].widths};
  const m=new MetroMesh();
  const style=concourseMaterials(),metal=style.trim;
  addConcourse(m,[path],style,{staircaseOnlyEnd:id==='central',openRailStart:id==='central'?7.6:0});
  const {nodes}=path;
  const [x,z,y]=nodes[0];
  directionSign(m,id==='central'?'2   СИБИРСКАЯ  ·  ПЕРЕСАДКА':'2   СИБИРСКАЯ  ·  ОБЩИЙ ВЕСТИБЮЛЬ',
    x,y+2.56,z+.12,Math.PI,id==='central'?2.2:4.13);
  if(id==='central') {
    // Mid-run divider occupies the approach corridor only. Two clear paths
    // remain from the wider landing to each mouth of the tunnel.
    for(const i of metroTransferDividerSegments){
      const [a,b,ya]=nodes[i], [c,d,yb]=nodes[i+1];
      const n=Math.ceil(Math.hypot(c-a,d-b)/1.18);
      m.strip(metal,[a,ya+.89,b],[c,yb+.89,d],.047,.047);
      for(let j=0;j<=n;j++){
        const t=j/n,px=a+(c-a)*t,pz=b+(d-b)*t,py=ya+(yb-ya)*t;
        m.box(metal,px,py+.42,pz,.041,.84,.041);
      }
    }
  } else {
    const [a,b,ya]=nodes[6], [c,d,yb]=nodes[7];
    const norm=normal(nodes[6],nodes[7]);
    const silver=finish(0x8b9190,.30,.31,.54);
    for(const offset of [-1.87,-.64,.64,1.87]){
      const start:V3=[a+norm[0]*offset,ya+.84,b+norm[1]*offset],end:V3=[c+norm[0]*offset,yb+.84,d+norm[1]*offset];
      m.strip(silver,lift(start,-.28),lift(end,-.28),.14,.34);
      m.strip(metal,start,end,.10,.092);
    }
    const [cx,cz,cy]=nodes[4];
    directionSign(m,'1   КРАСНЫЙ ПРОСПЕКТ   ←      →   СИБИРСКАЯ   2',cx,cy+2.62,cz,1.78,5.19);
  }
  return m.finish(id==='central'?'Central interchange corridor':'Common interchange vestibule');
}
