import * as T from 'three';
import type { MetroPortal } from '../simulation/passenger';
import { dzerzhinskyBenchZ, dzerzhinskyColumnX, dzerzhinskyColumnZ, metroStationY } from '../world/metro-dzerzhinskaya';
import { metroLayout as L, metroPlatformPhase } from '../world/metro-layout';
import { addConcourse, concourseMaterials } from './metro-concourse';
import { finish, graphic, lettering, MetroMesh, stone } from './metro-mesh';
import { raisedStationName, stationPylons } from './metro-signs';

const {hallStart:start,hallEnd:end}=L;
const center=(start+end)/2;
const white=finish(0xe6e1d5,.40);
const cream=finish(0xd4cdb8,.36);
const chrome=finish(0x969d98,.30,.3,.68);
const iron=finish(0x343c3a,.26,.57,.40);
const luminaire=finish(0xfff3d4,1,.52);

function coloredStone(name:string,rgb:[number,number,number],size:number,shine=.5){
  const m=stone(name,rgb,size,true);
  m.emissiveIntensity=shine;
  m.roughness=.52;
  return m;
}

function lightWell(m:MetroMesh,x:number,z:number,y:number,r:number,halfDepth:number) {
  const count=32,size=r+.15;
  for(let j=0;j<count;j++){
    const p=j*Math.PI*2/count,q=(j+1)*Math.PI*2/count;
    const near=(a:number)=>[x+r*Math.cos(a),y,z+r*Math.sin(a)] as [number,number,number];
    const far=(a:number)=>{
      const s=Math.cos(a),c=Math.sin(a),k=size/Math.max(Math.abs(s),Math.abs(c));
      return [x+k*s,y,z+k*c] as [number,number,number];
    };
    m.quad(cream,near(p),near(q),far(q),far(p));
  }
  const cup=new T.SphereGeometry(1,28,9,0,Math.PI*2,0,Math.PI/2).scale(r,halfDepth,r);
  m.add(white,cup,[x,y,z]);
  for(const dir of [-1,1]){
    const dx=r*.39*dir, h=halfDepth*Math.sqrt(1-.39**2)-.025;
    m.add(chrome,new T.CylinderGeometry(.13,.13,.04,16),[x+dx,y+h,z]);
    m.add(luminaire,new T.SphereGeometry(.102,12,7).scale(1,.42,1),[x+dx,y+h-.024,z]);
  }
}

function ceilingGarina(m:MetroMesh,y:number) {
  const rowCount=17,nicheR=2.30,sideR=1.48;
  const bays=[{x:0,r:nicheR},{x:-5.7,r:sideR},{x:5.7,r:sideR}];
  for(let j=0;j<rowCount;j++) {
    const z=16+j*6;
    for(const [i,{x,r}] of bays.entries()) {
      const rz=r+.15,from=Math.max(start,z-3),to=Math.min(end,z+3);
      // The first and last bay shorten against the portal bulkheads.
      if(z-rz<start||z+rz>end) {
        m.box(cream,x,y+.07,(from+to)/2,2*rz,.14,to-from);
        continue;
      }
      lightWell(m,x,z,y,r,i? .38:.54);
      if(z-rz>from)m.box(cream,x,y+.07,(from+z-rz)/2,2*rz,.14,z-rz-from);
      if(z+rz<to)m.box(cream,x,y+.07,(to+z+rz)/2,2*rz,.14,to-z-rz);
    }
  }
  for(const side of [-1,1]){
    m.box(cream,side*3.26,y+.07,center,1.62,.14,100);
    m.box(cream,side*7.84,y+.07,center,1.02,.14,100);
  }
}

function ceilingSibirskaya(m:MetroMesh){
  const from=-2.72,to=2.72,N=18;
  const plaster=[0xcac3b1,0xdbd3c0,0xe1dacf,0xdad3c4,0xcdc6b7].map(color=>finish(color,.36));
  for(let i=0;i<N;i++){
    const a=i/N*Math.PI,b=(i+1)/N*Math.PI;
    const point=(v:number,z:number):[number,number,number] => [(from-to)/2*Math.cos(v),3.86+Math.sin(v)*1.58,z];
    // Leave an opening above the riser and over-track bridge.
    const finish=plaster[Math.min(plaster.length-1,Math.floor(i/N*plaster.length))];
    for(const [lo,hi] of [[start,71.7],[76.35,end]])m.quad(finish,point(a,lo),point(b,lo),point(b,hi),point(a,hi));
  }
  for(const side of [-1,1]){
    const intervals=side<0?[[start,71.7],[76.35,end]]:[[start,end]];
    for(const [lo,hi] of intervals){
      m.box(cream,side*5.63,3.96,(lo+hi)/2,5.82,.19,hi-lo);
      m.box(iron,side*2.76,3.70,(lo+hi)/2,.42,.14,hi-lo);
      m.box(luminaire,side*2.63,3.78,(lo+hi)/2,.18,.024,hi-lo);
    }
    for(let z=start+2;z<end;z+=4.5) {
      if(side<0&&Math.abs(z-74)<3.3)continue;
      m.box(cream,side*5.60,3.73,z,5.82,.26,.28);
    }
  }
}

const artTitles=['Воды Сибири','История Сибири','Цветы Сибири','Люди и горы','Леса Сибири','Хлеб Сибири','Север','Недра Сибири'];

/** Original stylized stone compositions following the subjects and palette of the station. */
function mosaic(index:number) {
  return graphic(artTitles[index],448,256,(ctx,w,h)=>{
    const palettes=[
      ['#272937','#657c8d','#7e9da8','#d6cdb1','#35475a'],['#352620','#6f503d','#b0875f','#bda87f','#76403c'],
      ['#382729','#82635c','#a56267','#e1cba3','#56735a'],['#35282b','#8d6758','#b9a88d','#d4c8b5','#495365'],
      ['#303431','#577165','#788665','#b0a382','#3c4e46'],['#422b25','#987247','#b58c4f','#ded1a1','#705949'],
      ['#252630','#5c6d7c','#9c9da6','#dbdad0','#343e5a'],['#32282a','#766173','#a26752','#c6a58c','#43394b'],
    ];
    const [dark,mid,sat,light,shade]=palettes[index];
    const polygon=(color:string,points:number[][])=>{
      ctx.fillStyle=color;ctx.beginPath();
      for(let i=0;i<points.length;i++){const [x,y]=points[i];if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);}
      ctx.closePath();ctx.fill();
    };
    ctx.fillStyle=dark;ctx.fillRect(0,0,w,h);
    polygon(mid,[[0,122],[69,63],[119,120],[189,46],[229,105],[286,66],[354,117],[421,52],[w,107],[w,h],[0,h]]);
    polygon(shade,[[0,185],[58,152],[115,171],[179,134],[233,162],[309,124],[367,160],[w,134],[w,h],[0,h]]);
    if(index===0||index===7){
      for(let i=0;i<6;i++){
        polygon(i%2?sat:light,[[0,156+i*12],[87,161+i*9],[163,186+i*6],[232,160+i*8],[338,173+i*6],[w,140+i*11],
          [w,146+i*11],[338,182+i*6],[233,169+i*8],[164,196+i*6],[85,170+i*9],[0,159+i*12]]);
      }
    } else if(index===2||index===4||index===5){
      for(let i=0;i<17;i++){
        const x=18+i*26,y=101+(i*29)%103;
        polygon(index===4?shade:light,[[x-12,y+54],[x,y-31],[x+11,y+54],[x+3,y+48],[x+2,240],[x-2,240],[x-3,y+49]]);
        if(index===2)for(let j=0;j<5;j++){
          const a=j*2*Math.PI/5,dx=Math.cos(a)*13,dy=Math.sin(a)*13;
          polygon(j===2?light:sat,[[x,y-30],[x+dx-3,y-35+dy],[x+dx+4,y-31+dy],[x+4,y-25]]);
        }
      }
    } else {
      for(const [x,y,s] of [[126,106,.89],[222,74,1.15],[320,112,.79]]){
        const a=y+19*s,b=y+113*s;
        ctx.fillStyle=light;ctx.beginPath();ctx.ellipse(x,y,12*s,15*s,.17,0,7);ctx.fill();
        polygon(sat,[[x-12*s,a],[x+17*s,a],[x+35*s,b],[x-32*s,b],[x-18*s,y+58*s]]);
        polygon(shade,[[x+4*s,a],[x+13*s,a+12],[x+20*s,b],[x+2*s,b]]);
      }
    }
    let state=107+index;
    for(let i=0;i<4200;i++){
      state=(Math.imul(state,1664525)+1013904223)>>>0;
      const x=state%w,y=(state>>>8)%h;
      ctx.fillStyle=i%2?'#eee2c218':'#110b1530';ctx.fillRect(x,y,2+i%5,1+i%3);
    }
  });
}

function stationRelief(m:MetroMesh,z:number) {
  const back=finish(0x343736,.36,.66,.48),aluminum=finish(0x888986,.43,.52,.52),polished=finish(0xb5b5ad,.50,.46,.54);
  const y=3.12;
  m.box(back,0,y+.67,z,7.05,1.35,.16);
  const sign=lettering('Novosibirsk relief inscription','НОВОСИБИРСК','#4e504f','#d2d0c1');
  for(const face of [-1,1]){
    const f=(depth:number)=>z+face*depth;
    for(const side of [-1,1]){
      for(let i=0;i<7;i++){
        const x=side*(.75+i*.39),l=y+.12+((i*7+side+2)%5)*.119,h=.32+(i*3%5)*.115;
        m.box(aluminum,x,l+h/2,f(.13+(i%3)*.045),.36,h,.23);
        for(let j=-1;j<=1;j++)for(const inset of [-1,1])
          m.box(back,x+j*.082,l+h*.48+inset*h*.21,f(.35),.029,h*.28,.025);
        m.box(polished,x,l+h,f(.25),.40,.041,.19);
      }
      const signY=y+1.33;
      m.quad(polished,[side*1.18,signY-.15,f(.27)],[side*2.07,signY-.21,f(.16)],
        [side*2.43,signY-.06,f(.17)],[side*1.18,signY+.076,f(.24)]);
      m.quad(aluminum,[side*1.4,y+.08,f(.29)],[side*3.4,y+.21,f(.19)],
        [side*3.36,y+.30,f(.20)],[side*1.4,y+.23,f(.31)]);
      for(let j=0;j<6;j++){
        const x=side*(1.43+j*.28);
        m.strip(back,[x,y+.23,f(.32)],[x+side*.18,y+.12+j*.013,f(.31)],.041,.03);
      }
    }
    const shield=new T.Shape();
    shield.moveTo(-.43,.41);shield.lineTo(.43,.41);shield.lineTo(.43,-.22);
    shield.quadraticCurveTo(.40,-.43,0,-.57);shield.quadraticCurveTo(-.40,-.43,-.43,-.22);shield.closePath();
    const yaw=face===1?0:Math.PI;
    m.add(polished,new T.ExtrudeGeometry(shield,{depth:.135,bevelThickness:.035,bevelSize:.035,bevelSegments:1,steps:1,curveSegments:8}),
      [0,y+.62,f(.32)],yaw);
    m.add(back,new T.TorusGeometry(.18,.045,8,24),[0,y+.65,f(.46)]);
    m.strip(back,[0,y+.29,f(.48)],[0,y+.89,f(.48)],.058,.065);
    m.add(back,new T.SphereGeometry(.11,9,6).scale(.32,1.1,.55),[0,y+.92,f(.47)]);
    for(let i=0;i<12;i++)m.box(back,Math.sin(i/6*Math.PI)*.212,y+.65+Math.cos(i/6*Math.PI)*.212,f(.50),.068,.055,.035);
    m.box(aluminum,0,y+1.27,f(.28),2.50,.288,.155);
    m.add(sign,new T.PlaneGeometry(2.39,.236).rotateY(yaw),[0,y+1.28,f(.369)]);
  }
}

function portalBoard(title:string,sub:string) {
  return graphic(title,1024,224,(ctx,w,h)=>{
    ctx.fillStyle='#303938';ctx.fillRect(0,0,w,h);
    ctx.fillStyle='#337154';ctx.fillRect(25,25,91,91);ctx.fillStyle='#fbf4dc';ctx.font='bold 70px Arial';
    ctx.fillText('2',51,95);ctx.font='bold 54px Arial';ctx.fillText(title,140,95,w-160);
    ctx.font='41px Arial';ctx.fillStyle='#d7ddd3';ctx.fillText(sub,141,170,w-170);
  });
}

function garinaBenches(m:MetroMesh) {
  const wood=finish(0x593c30,.40,.48),leg=finish(0x2f3231,.25,.48,.25);
  for(const z of dzerzhinskyBenchZ.garina)for(const side of [-1,1]){
    const at=(angle:number,r:number,y:number):[number,number,number]=>
      [side*(dzerzhinskyColumnX-Math.cos(angle)*r),y,z+Math.sin(angle)*r];
    for(let j=0;j<6;j++){
      const a=-Math.PI/2+j*Math.PI/6,b=a+Math.PI/6;
      m.quad(wood,at(a,.52,.52),at(b,.52,.52),at(b,1.06,.52),at(a,1.06,.52));
      m.quad(wood,at(a,1.06,.46),at(b,1.06,.46),at(b,1.06,.52),at(a,1.06,.52));
      if(j%2===0)m.strip(leg,at(a,.91,.025),at(a,.91,.48),.048,.058);
    }
  }
  const info=graphic('Hanging passenger information display',640,240,(c,w,h)=>{
    c.fillStyle='#232e33';c.fillRect(0,0,w,h);c.fillStyle='#75a2a4';c.fillRect(8,8,w-16,47);
    c.fillStyle='#e2e0cc';c.font='bold 39px Arial';c.fillText('ДЗЕРЖИНСКАЯ ЛИНИЯ',14,115);
    c.font='35px Arial';c.fillText('СИБИРСКАЯ  →',14,182);
  });
  for(const z of [48,78]){
    m.box(iron,0,4.11,z,1.45,.53,.11);
    m.strip(iron,[0,4.32,z],[0,4.88,z],.05,.060);
    for(const side of [-1,1])m.add(info,new T.PlaneGeometry(1.39,.47).rotateY(side===1?0:Math.PI),[0,4.11,z+side*.062]);
  }
}

export function createDzerzhinskyStation(kind:'sibirskaya'|'garina',label:string,portals:readonly MetroPortal[]) {
  const m=new MetroMesh(), garina=kind==='garina';
  const floor=coloredStone('Station granite floor',garina?[154,145,126]:[126,122,118],.58,.52);
  const carpet=coloredStone('Granite platform inlay',garina?[174,162,140]:[153,136,126],.61,.51);
  const lower=coloredStone('Track wall granite',garina?[103,88,75]:[71,66,64],.68,.32);
  const upper=coloredStone('Veined track-wall marble',garina?[197,185,169]:[208,201,186],.69,.52);
  const shaft=coloredStone('Marble column slabs',garina?[194,186,164]:[199,194,181],.54,.65);
  const dark=finish(0x22272a,.19),yellow=finish(garina?0xe6d5a1:0xd1c9a8,.53);
  const y=garina?4.62:3.93;
  m.box(floor,0,-.106,center,10,.21,100);
  for(const x of [-3.43,-1.57,1.57,3.43]){
    m.box(carpet,x,.002,center,.88,.005,100);
    if(!garina){
      m.box(lower,x-.47,.005,center,.052,.005,100);
      m.box(lower,x+.47,.005,center,.052,.005,100);
    }
  }
  for(const side of [-1,1]){
    const x=side*dzerzhinskyColumnX;
    for(const z of dzerzhinskyColumnZ(kind)){
      const height=garina?y-.78:y-.29;
      const radius=garina?.55:.47;
      m.add(shaft,new T.CylinderGeometry(radius,radius,height,garina?8:12),[x,height/2,z],Math.PI/8);
      m.add(shaft,new T.CylinderGeometry(garina?.76:.54,radius,y-height,garina?8:12),[x,(height+y)/2,z],Math.PI/8);
      m.add(chrome,new T.CylinderGeometry(radius+.012,radius+.012,.067,garina?8:12),[x,height-.09,z],Math.PI/8);
    }
    m.box(yellow,side*4.79,.01,center,.081,.011,100);
    m.box(chrome,side*4.98,-.024,center,.09,.075,100);
    const intervals=!garina&&side<0?[[start,71.7],[76.35,end]]:[[start,end]];
    for(const [lo,hi] of intervals){
      m.box(lower,side*8.44,.02,(lo+hi)/2,.275,2.16,hi-lo);
      m.box(upper,side*8.44,2.72,(lo+hi)/2,.272,3.24,hi-lo);
    }
    if(!garina&&side<0){
      m.box(lower,side*8.44,.02,74.025,.275,2.16,4.65);
      m.box(upper,side*8.44,2.52,74.025,.272,2.85,4.65);
    }
    for(const z of (garina?[30,66,98]:[38,61,88])) {
      raisedStationName(m,label,side,z,1.94,finish(garina?0x363335:0x473a33,.32,.35,.46),8.27,garina?.037:.046);
    }
    if(!garina)for(let j=0;j<4;j++) {
      const z=[24,48,82,104][j],map=mosaic(side===1?j:j+4);
      m.box(lower,side*8.27,2.11,z,.13,2.18,4.24);
      m.add(map,new T.PlaneGeometry(4.05,2.02).rotateY(-side*Math.PI/2),[side*8.19,2.11,z]);
    }
    for(const [from,to] of [[start-148,start],[start,end],[end,end+(garina?18:148)]]){
      const berth=from===start && to===end;
      const x=side*L.trackX,z=(from+to)/2,span=to-from;
      m.box(dark,x,-1.43,z,3.64,.16,span);
      for(const offset of [-.76,.76])m.box(chrome,x+offset,-1.1,z,.073,.10,span);
      m.box(iron,x+side*1.21,-1.07,z,.12,.095,span);
      for(let k=from+.4;k<to;k+=.86)m.box(lower,x,-1.28,k,2.20,.12,.20);
      if(!berth){
        for(let k=from;k<to;k+=3.2){
          for(let j=0;j<8;j++){
            const a=j*Math.PI/8,b=(j+1)*Math.PI/8;
            const p=(q:number,z:number):[number,number,number]=>[x+Math.cos(q)*1.81,1.15+Math.sin(q)*2.48,z];
            const stop=Math.min(k+3.2,to);
            m.quad(dark,p(a,k),p(b,k),p(b,stop),p(a,stop));
          }
        }
        for(const wall of [-1,1])m.box(dark,x+wall*1.81,-.09,z,.13,2.56,span);
        for(let k=from+5;k<to;k+=12)m.box(luminaire,x+side*1.72,1.10,k,.08,.09,.25);
      }
    }
    if(garina){
      m.box(lower,side*L.trackX,.67,end+17.82,3.64,4.20,.35);
      const red=finish(0xb83426,.98);
      m.box(iron,side*L.trackX,-.66,end+16.61,2.16,.30,.50);
      m.add(red,new T.CircleGeometry(.095,16).rotateY(Math.PI),[side*L.trackX,.43,end+17.60]);
    }
  }
  if(garina){
    // The crossover leads to the outbound bore beyond the terminal platform.
    for(const offset of [-.76,.76])
      m.strip(chrome,[-L.trackX+offset,-1.1,-46],[L.trackX+offset,-1.1,-121],.072,.096);
  }
  if(garina)ceilingGarina(m,y);else ceilingSibirskaya(m);
  const clock=graphic('Dzerzhinskaya departure display',512,128,()=>{});
  let last=-1;
  const updateClock=(seconds:number,headway:number,dwell:number)=>{
    if(!clock.map||Math.floor(seconds)===last)return;
    const canvas=clock.map.image as HTMLCanvasElement,ctx=canvas.getContext('2d')!;
    last=Math.floor(seconds);
    ctx.fillStyle='#161a18';ctx.fillRect(0,0,512,128);ctx.font='bold 78px monospace';ctx.fillStyle='#ed5740';
    const phase=Math.floor(metroPlatformPhase(seconds-dwell,headway,1));
    const display=new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Novosibirsk',hour:'2-digit',minute:'2-digit'}).format(new Date());
    ctx.fillText(display,12,94);ctx.fillText(Math.floor(phase/60)+':'+String(phase%60).padStart(2,'0'),309,94);
    clock.map.needsUpdate=true;
  };
  for(const [dir,z] of [[1,start],[-1,end]] as const){
    for(const side of [-1,1]){
      m.box(upper,side*3.60,1.67,z,2.8,3.36,.28);
      m.box(lower,side*6.52,4.28,z,3.49,1.32,.29);
    }
    const landing=garina?dir===1?'ВЫХОДЫ 1–2':'ВЫХОДЫ 3–4':'КРАСНЫЙ ПРОСПЕКТ';
    const board=portalBoard(garina?landing:dir===1?landing:'ВЫХОДЫ 1–2',
       garina?dir===1?'Вокзальная магистраль · ул. Челюскинцев':'Главный и пригородный вокзалы':
       dir===1?'Через общий вестибюль':'ул. Гоголя · Центральный рынок');
    const face=dir===1?0:Math.PI;
    m.add(board,new T.PlaneGeometry(3.6,.62).rotateY(face),[0,2.80,z+dir*1.05]);
    for(const side of [-1,1])m.add(clock,new T.PlaneGeometry(1.37,.32).rotateY(face),[side*6.45,3.78,z+dir*.16]);
  }
  const direction=portalBoard(garina?'СИБИРСКАЯ':'ПЛ. ГАРИНА-МИХАЙЛОВСКОГО',
    garina?'Дзержинская линия · к платформе':'Дзержинская линия · к вокзалу');
  for(const z of [34,56,90]){
    const yBoard=garina?3.92:3.47;
    m.box(iron,0,yBoard,z,3.40,.58,.102);
    for(const d of [-1,1])m.add(direction,new T.PlaneGeometry(3.32,.53).rotateY(d===1?0:Math.PI),[0,yBoard,z+d*.057]);
  }
  const artY=metroStationY(kind);
  const passages=portals.map(p=>({nodes:p.corridor.map(([x,z,y])=>[x,z,y-artY] as [number,number,number])}));
  addConcourse(m,passages,concourseMaterials());
  if(garina)stationRelief(m,113.98);
  else {
    const transfer=portalBoard('КРАСНЫЙ ПРОСПЕКТ','1   Ленинская линия · лестница');
    m.add(transfer,new T.PlaneGeometry(3.50,.55).rotateY(Math.PI),[0,2.81,56.8]);
  }
  if(garina)garinaBenches(m);
  else stationPylons(m,dzerzhinskyBenchZ[kind],direction,lower,finish(0x704f3a,.33),chrome,iron);
  const group=m.finish(label);
  group.position.y=artY;
  group.userData.updateClock=updateClock;
  group.traverse(o=>{if(o instanceof T.Mesh){o.castShadow=false;o.receiveShadow=false;}});
  return group;
}
