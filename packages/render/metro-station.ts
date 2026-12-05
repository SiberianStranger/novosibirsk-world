import * as T from 'three';
import { metroBenchPositions, metroLayout as L, metroDepartureEnd, metroPlatformPhase } from '../world/metro-layout';
import { stationFloor, type MetroPortal } from '../simulation/passenger';
import { addMetroPassages } from './metro-passage';
import { directionBoard, raisedStationName, stationPylons } from './metro-signs';
import { finish, graphic, lettering, MetroMesh, stone } from './metro-mesh';

const start=L.hallStart,end=L.hallEnd,middle=(start+end)/2, floorY=stationFloor(start+1);
const archY=(x:number)=>2.14+(L.leninCrown-2.14)*Math.sqrt(Math.max(0,1-(x/8.35)**2));

function endArt(kremlin:boolean){
  return graphic(kremlin?'Original stone study: Moscow silhouette':'Original stone study: 1917',640,208,(c,w,h)=>{
    const shades=['#805b5d','#966e64','#694953','#b18e78','#8e686d','#a37973','#6d555f'];
    for(let j=0;j<8;j++)for(let i=0;i<26;i++){c.fillStyle=shades[(i*7+j*11+i*j)%shades.length];c.fillRect(i*25,j*26,26,27);}
    const polygon=(fill:string,pts:number[][])=>{c.fillStyle=fill;c.beginPath();pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.fill();};
    c.fillStyle='#d9c5aa';c.beginPath();c.ellipse(w/2,h*.56,w*.23,h*.49,0,0,Math.PI*2);c.fill();
    if(kremlin){
      for (const [x,y,r] of [[215,89,15],[252,57,19],[334,39,16],[388,74,20]]){
        c.fillStyle='#704851';c.fillRect(x-r,y+28,r*2,h-y-30);
        polygon('#81555a',[[x-r-4,y+29],[x,y-15],[x+r+4,y+29]]);
        c.fillStyle='#3f343b';c.fillRect(x-2,y-24,4,22);
      }
      polygon('#7e4d4c',[[170,149],[251,120],[408,119],[468,151],[468,183],[170,183]]);
    } else {
      c.fillStyle='#755651';c.font='bold 50px Georgia,serif';c.fillText('1917',220,83);
      for(const [x,y,s] of [[277,108,1],[320,87,1.28],[369,112,.94]]){
        c.fillStyle='#66514c';c.beginPath();c.arc(x,y,9*s,0,7);c.fill();
        polygon('#796355',[[x-9*s,y+8],[x+9*s,y+8],[x+23*s,y+64*s],[x-17*s,y+64*s]]);
      }
      polygon('#a77565',[[312,110],[354,39],[418,45],[385,67],[346,63]]);
    }
    for(let i=0;i<65;i++){const x=(i*113)%w,y=(i*43)%h;c.strokeStyle='rgba(232,217,190,.15)';c.beginPath();c.moveTo(x,y);c.lineTo(x+15+i%28,y+6-i%13);c.stroke();}
  });
}

function bronzeRelief(m:MetroMesh,z:number,side:number){
  const bronze=finish(0x715443,.19,.45,.50),edge=finish(0xab9070,.23,.40,.52);
  const face=z-side*.29;
  // Alternating folded surfaces catch light from either end of the passenger hall.
  for(const wing of [-1,1])for(let i=0;i<4;i++){
    const low=3.77+i*.24,high=low+.21;
    for(const [a,b,rise,depth] of [[.83,1.73,.12,.07],[1.73,2.95,-.04,.18],[2.95,3.83,.10,.025]]){
      const ya=low+.11*Math.sin(2*a),yb=high+rise;
      m.quad(bronze,[wing*a,ya,face],[wing*b,yb,face-side*depth],
        [wing*b,yb+.16,face],[wing*a,ya+.16,face+side*.028]);
    }
  }
  if(side<0){
    for(const [x,y,s] of [[-.52,4.54,.82],[0,4.73,1],[.52,4.56,.85]]){
      const head=new T.SphereGeometry(.14*s,9,7).scale(.84,1.21,.52);
      m.add(edge,head,[x,y,face-side*.15]);
      m.quad(bronze,[x-.24*s,y-.25*s,face],[x,y-.11*s,face-side*.16],
        [x+.25*s,y-.25*s,face],[x+.13*s,y-.77*s,face-side*.10]);
      m.strip(edge,[x-.16*s,y-.26*s,face-side*.10],[x-.10*s,y-.75*s,face-side*.11],.065,.045);
    }
  }else{
    m.add(bronze,new T.CylinderGeometry(.48,.48,.11,32).rotateX(Math.PI/2),[0,4.44,face]);
    m.add(edge,new T.TorusGeometry(.38,.036,5,32),[0,4.44,face-side*.09]);
    for(const wing of [-1,1])for(let k=0;k<4;k++){
      const x=wing*(.47+k*.10),y=3.92+k*.14;
      m.strip(edge,[x,y,face],[x+wing*.36,y+.22,face-side*.07],.09,.065);
    }
  }
}

export function createMetroStation(index:0|1,label:string,portals:readonly MetroPortal[]=[],connected=false){
  const m=new MetroMesh(), lenin=index===0;
  const clock=graphic('Departure clock',768,192,()=>{});
  const cityTime=new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Novosibirsk',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  let lastSecond=-1;
  const departedAt=new Map<number,number>();
  const updateClock=(seconds:number,headway:number,dwell:number,departure?:{track:number;at:number})=>{

    const tick=Math.floor(seconds);
    if(!clock.map)return;
    if(tick<lastSecond)departedAt.clear();
    const event=departure&&Math.floor(departure.at);
    const changed=departure&&event!==undefined&&event>(departedAt.get(departure.track)??-Infinity);
    if(tick===lastSecond&&!changed)return;
    lastSecond=tick;
    const canvas=clock.map.image as HTMLCanvasElement,ctx=canvas.getContext('2d');
    if(!ctx)return;
    for(const track of [-1,1] as const){
      const interval=Math.floor(metroPlatformPhase(seconds-dwell,headway,track));
      departedAt.set(track,Math.max(departedAt.get(track)??-Infinity,tick-interval));
    }
    if(changed&&departure&&event!==undefined)departedAt.set(departure.track,event);
    ctx.fillStyle='#17191a';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='#ff513b';ctx.font='bold 65px monospace';ctx.textBaseline='middle';
    const time=cityTime.format(new Date());
    for(const [row,track] of [-1,1].entries()){
      ctx.fillText(time,15,48+row*96);
      const departure=departedAt.get(track);
      if(departure!==undefined){
        const elapsed=tick-departure;
        ctx.fillText(Math.floor(elapsed/60)+':'+String(elapsed%60).padStart(2,'0'),565,48+row*96);
      }
    }
    clock.map.needsUpdate=true;
  };
  const floor=stone('Polished granite platform',lenin?[139,117,109]:[152,124,111],.56,true);
  const lower=stone('Track wall stone',lenin?[98,97,95]:[104,65,63],.72,true);
  const marble=stone('Light entrance stone',[186,185,178],.64,true);
  const trim=stone('Grey platform nosing',[126,126,121],.48,true);
  const upper=stone('Ivory ceramic track wall',[202,202,195],.60,true);
  upper.map!.repeat.y=2;
  const column=stone('Banded beige column marble',[178,151,117],1.35);
  const shell=finish(lenin?0xdadbd7:0xe3e1d8,.36), shadow=finish(0x3d3a39,.1),
    charcoal=finish(0x292d30,.14), metal=finish(0x909492,.16,.47,.31),
    glowing=finish(0xfff2cc,.93,.55), gold=finish(0xd2b14f,.35), timber=finish(0x704737,.25);
  const campaigns=[
    ['АВТОСЕРВИС','Диагностика и ремонт','ул. Гаражная, 14','#aa3839'],
    ['СИБИРСКИЙ КЕДР','Мебель по вашим размерам','Мастерская на Садовой, 6','#436054'],
    ['ПРЕМЬЕРА','Вечер камерной музыки','Большой зал  •  19:00','#674677'],
    ['ОПТИКА','Очки и оправы','ул. Солнечная, 22','#216581'],
  ];
  const posterWidth=640, posterHeight=320;
  const adverts=graphic('Track-wall advert atlas',posterWidth*campaigns.length,posterHeight,c=>{
    campaigns.forEach(([title,detail,address,ink],i)=>{
    const w=posterWidth,h=posterHeight;
    c.save();c.translate(i*w,0);
    c.fillStyle='#f4f0e4';c.fillRect(0,0,w,h);c.fillStyle=ink;c.fillRect(0,0,20,h);
    c.fillRect(w*.70,0,w*.30,h);c.strokeStyle='#e9ddc6';c.lineWidth=6;
    for(let j=0;j<4;j++){c.beginPath();c.arc(w*.87,h*.49,20+j*15,i*.34,Math.PI*1.67+i*.34);c.stroke();}
    c.fillStyle=ink;c.font='bold 42px Arial';c.fillText(title,36,78,w*.62);
    c.fillStyle='#34383a';c.font='28px Arial';c.fillText(detail,36,140,w*.60);
    c.fillRect(36,187,w*.54,3);c.font='23px Arial';c.fillText(address,36,243,w*.60);
    c.font='20px monospace';c.fillText('Тел. 000-01-0'+(i+1),36,283,w*.60);
    c.restore();
    });
  });
  const letters=finish(lenin?0x5c3f33:0xc9bdab,.20,.46,.40);
  // The track side starts beyond the edges of the ten-metre island.
  if(lenin)m.box(floor,0,-.105,middle,L.platformWidth,.21,end-start);
  else{
    const lo=L.transferStart,hi=L.transferEnd,r=L.transferHalfWidth;
    m.box(floor,0,-.105,(start+lo)/2,10,.21,lo-start);
    m.box(floor,0,-.105,(hi+end)/2,10,.21,end-hi);
    for(const dir of [-1,1]){
      m.box(floor,dir*(5+r)/2,-.105,(lo+hi)/2,5-r,.21,hi-lo);
      m.box(marble,dir*(r+.06),-.81,(lo+hi)/2,.12,2.17,hi-lo);
      m.box(metal,dir*(r+.06),.93,(lo+hi)/2,.086,.09,hi-lo+.18);
      for(let z=lo+.16;z<hi;z+=1.35)m.box(metal,dir*(r+.06),.55,z,.061,.73,.061);
    }
    for(let k=0;k<18;k++)m.box(marble,0,-.053-k*.105,lo+k*.43+.215,r*2,.13,.433);
    m.box(floor,0,-1.9,(lo+18*.43+hi)/2,r*2,.14,hi-(lo+18*.43));
    if(!connected)m.box(marble,0,-.83,hi,r*2,2.17,.22);
    const transfer=lettering('Transfer destination','ПЕРЕХОД НА СТАНЦИЮ СИБИРСКАЯ','#584844','#f6e5ce');
    transfer.side=T.FrontSide;
    for(const side of [-1,1]){
      const face=new T.PlaneGeometry(2.08,.26).rotateY(side<0?Math.PI:0);
      m.add(transfer,face,[0,.79,hi-.16+side*.006]);
    }
  }
  for(const dir of [-1,1]){
    m.box(trim,dir*4.75,.008,middle,.48,.018,end-start);
    for(let z=start+.75;z<end-.5;z+=1.4){
      const x=dir*4.59;
      m.box(gold,x,.024,z,.14,.014,.37);
      m.quad(gold,[x-.13,.032,z+.15],[x+.13,.032,z+.15],[x+.012,.032,z+.31],[x-.012,.032,z+.31]);
    }
    m.box(lower,dir*4.92,-.52,middle,.17,.88,end-start);
    m.box(charcoal,dir*L.trackX,-1.38,middle,3.16,.18,end-start+6);
    for(const off of [-.76,.76]) m.box(metal,dir*L.trackX+off,-L.railHeadBelowPlatform,middle,.07,.12,end-start+6);
    m.box(lower,dir*8.39,.57,middle,.22,3.85,end-start);
    m.box(charcoal,dir*8.22,-.60,middle,.12,1.15,end-start);
    if(lenin)m.box(upper,dir*8.32,2.31,middle,.16,1.60,end-start);
    if(!lenin){
      m.box(marble,dir*8.22,2.49,middle,.11,.32,end-start);
      m.box(lower,dir*8.31,3.43,middle,.19,1.65,end-start);
      m.box(marble,dir*8.22,.80,middle,.10,.13,end-start);
    }
    if(lenin)for(let i=0;i<14;i++){
      const z=start+4+i*7;
      if([35,65,94].some(sign=>Math.abs(z-sign)<5))continue;
      m.box(charcoal,dir*8.17,1.60,z,.11,1.56,3.16);
      const panel=new T.PlaneGeometry(3.02,1.43).rotateY(-dir*Math.PI/2);
      const uv=panel.attributes.uv,campaign=(i+(dir>0?1:0))%campaigns.length;
      for(let j=0;j<uv.count;j++)uv.setX(j,(uv.getX(j)+campaign)/campaigns.length);
      m.add(adverts,panel,[dir*8.10,1.60,z]);
    }
    for(const z of [35,65,94]){
      const signY=lenin?2.00:3.02;
      m.box(lower,dir*8.14,signY+.20,z,.12,.85,lenin?6.4:7.5);
      m.box(marble,dir*8.12,signY+.66,z,.23,.09,lenin?6.52:7.62);
      if(lenin)for(let k=-3;k<=3;k++)m.box(metal,dir*8.13,1.10,z+k*.078,.15,1.05,.052);
      raisedStationName(m,label,dir,z,signY,letters);
    }
    for(let z=start+1;z<end-1;z+=.80)m.box(shadow,dir*L.trackX,-1.26,z,2.1,.13,.23);
  }
  if(lenin){
    const flatLength=(end-start-L.leninVaultLength)/2,vaultStart=start+flatLength,vaultEnd=end-flatLength,flatY=6.34;
    for(let i=0;i<36;i++){
      const a=-8.35*Math.cos(i*Math.PI/36),b=-8.35*Math.cos((i+1)*Math.PI/36);
      const panel=(mat:T.Material,z0:number,z1:number,rise:number)=>
        m.quad(mat,[a,archY(a)+rise,z0],[b,archY(b)+rise,z0],[b,archY(b)+rise,z1],[a,archY(a)+rise,z1]);
      let last=vaultStart;
      for(let z=vaultStart+1;z<vaultEnd-1;z+=3.85){
        const illuminated=Math.abs((a+b)/2)<5.85;
        if(illuminated){
          panel(shell,last,z-.50,0);
          for(const edge of [-1,1]){
            const lip=z+edge*.50,back=z+edge*.23;
            m.quad(metal,[a,archY(a),lip],[b,archY(b),lip],[b,archY(b)+.16,back],[a,archY(a)+.16,back]);
            const x0=a+(b-a)*.08,x1=b-(b-a)*.08;
            m.quad(glowing,[x0,archY(x0)+.024,lip-edge*.06],[x1,archY(x1)+.024,lip-edge*.06],
              [x1,archY(x1)+.12,back+edge*.04],[x0,archY(x0)+.12,back+edge*.04]);
          }
          panel(glowing,z-.23,z+.23,.16);
        }else panel(shell,last,z+.50,0);
        last=z+.50;
      }
      panel(shell,last,vaultEnd,0);
      for(const z of [vaultStart,vaultEnd])m.quad(shell,[a,flatY,z],[b,flatY,z],[b,archY(b),z],[a,archY(a),z]);
    }
    for(const z of [start+flatLength/2,end-flatLength/2]){
      m.box(shell,0,flatY+.09,z,16.8,.18,flatLength);
      for(const side of [-1,1])m.box(shell,side*8.34,(flatY+2.37)/2,z,.16,flatY-2.37,flatLength);
      for(let i=-5;i<=5;i++)m.box(shell,i*1.48,flatY-.14,z,.25,.28,flatLength);
    }
  }else{
    m.box(shell,0,L.krasnyCeiling+.1,middle,17,.2,end-start);
    for(const side of [-1,1])m.box(shell,side*2.86,L.krasnyCeiling-.28,middle,.72,.69,end-start);
    for(let i=0;i<16;i++){
      const z=start+4.8+i*6;
      for(const dir of [-1,1]){
        const x=dir*2.81;
        m.add(column,new T.CylinderGeometry(.51,.48,L.krasnyCeiling-.55,8),[x,(L.krasnyCeiling-.55)/2,z],Math.PI/8);
        m.add(column,new T.CylinderGeometry(.58,.52,.24,8),[x,L.krasnyCeiling-.65,z],Math.PI/8);
        m.box(shell,dir*5.7,L.krasnyCeiling-.24,z,5.9,.41,.53);
        m.box(glowing,dir*1.35,L.krasnyCeiling-.135,z,1.50,.10,.39);
      }
      const y=.025;
      m.strip(charcoal,[-2.17,y,z-2.25],[0,y,z-.82],.09,.12);
      m.strip(charcoal,[0,y,z-.82],[2.17,y,z-2.25],.09,.12);
      m.strip(charcoal,[-2.17,y,z-2.25],[-2.17,y,z-3.32],.09,.12);
      m.strip(charcoal,[2.17,y,z-2.25],[2.17,y,z-3.32],.09,.12);
    }
  }
  // The mural/relief is above the passenger passage, never across the opening.
  for(const [side,z] of [[-1,start],[1,end]]){
    // The consist remains visible for 120 m beyond the berth. Keep the
    // bores open past its full length throughout the station-camera handoff.
    const depth=230, tunnelZ=z+side*depth/2;
    for(const track of [-1,1]){
      const x=track*L.trackX;
      m.box(shadow,x,3.50,tunnelZ,3.62,.22,depth);
      m.box(charcoal,x,-1.42,tunnelZ,3.62,.14,depth);
      for(const wall of [-1,1])m.box(shadow,x+wall*1.76,1.00,tunnelZ,.14,4.9,depth);
      for(const off of [-.76,.76])m.box(metal,x+off,-L.railHeadBelowPlatform,tunnelZ+side*1.5,.07,.12,depth-3);
      for(let i=1;i<depth;i+=.84)m.box(charcoal,x,-1.26,z+side*i,2.1,.13,.22);
      for(let d=3;d<depth;d+=7.5){
        const wallX=x+track*1.66;
        m.box(metal,wallX,1.62,z+side*d,.09,.24,.36);
        m.box(glowing,wallX-track*.055,1.62,z+side*d,.035,.10,.24);
      }
      m.box(lower,x,4.94,z,3.57,2.68,.45);
      if(metroDepartureEnd(track)===side){
        m.box(charcoal,x,3.84,z-side*.90,1.82,.48,.12);
        const face=new T.PlaneGeometry(1.70,.38).rotateY(side===1?Math.PI:0),uv=face.attributes.uv;
        for(let i=0;i<uv.count;i++)uv.setY(i,uv.getY(i)*.5+(track<0?.5:0));
        m.add(clock,face,[x,3.84,z-side*.97]);
        const edge=track*4.85;
        for(const dz of [.45,1.65,2.85])m.box(metal,edge,.50,z-side*dz,.045,.98,.045);
        for(const height of [.42,.98])m.box(metal,edge,height,z-side*1.65,.046,.046,2.45);
        const mirror=finish(0x9eabb0,.25,.18,.56);
        m.box(metal,track*4.88,1.18,z-side*.65,.065,2.36,.065);
        m.add(mirror,new T.CylinderGeometry(.31,.31,.06,24).rotateX(Math.PI/2),[track*4.88,2.28,z-side*.65],track*.40);
      }
    }
    const opening=2.3, lintel=lenin?3.05:3.35;
    for(const d of [-1,1])m.box(lower,d*(opening+5)/2,1.55,z,5-opening,3.10,.36);
    m.box(marble,0,lintel+.24,z,10,.48,.4);
    if(lenin){
      const art=endArt(side===1);
      if(side<0&&typeof document!=='undefined'){
        const fallback=art.map;
        new T.TextureLoader().load(import.meta.env.BASE_URL+'scenery/metro-torch-frieze.webp',map=>{
          map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
          art.map=art.emissiveMap=map;art.needsUpdate=true;fallback?.dispose();
        });
      }
      if(side<0){
        const bottom=lintel+.48,top=6.34,front=z+.28;
        m.add(art,new T.PlaneGeometry(3.82,top-bottom),[0,(top+bottom)/2,front]);
        // Cut the folded side panels from the unfigured granite and pale
        // limestone areas in the same inlay atlas as the central medallion.
        const granite=[.006,.02,.10,.02,.10,.70,.006,.70];
        const limestone=[.70,.70,.76,.70,.73,.87,.68,.87];
        for(const edge of [-1,1])for(let i=0;i<3;i++){
          const a=edge*(1.91+i*2.12),b=a+edge*.56,c=a+edge*2.12;
          m.quad(art,[a,bottom,front],[b,bottom+.03,front+.49],[b,top,front+.49],[a,top,front],granite);
          m.quad(art,[b,bottom+.03,front+.49],[c,bottom+.37,front],[c,top,front],[b,top,front+.49],limestone);
          m.quad(art,[a,bottom-.03,front-.03],[c,bottom-.03,front-.03],[c,bottom+.37,front],[b,bottom+.03,front+.49],granite);
        }
      }else m.add(art,new T.PlaneGeometry(9.96,2.73).rotateY(Math.PI),[0,lintel+1.84,z-.23]);
      for(const x of [-5.18,-3.70,3.70,5.18])for(const dz of [1.35,3.65,5.95])
        m.box(glowing,x,6.32,z-side*dz,.20,.055,1.26);
      for(let i=-3;i<=3;i++)m.box(shell,i*1.48,6.15,z,1.37,.30,2.3);
    }else{
      m.box(lower,0,4.36,z,9.92,1.60,.39);
      bronzeRelief(m,z,side);
    }
    if(side>0&&!connected&&!portals.some(p=>p.corridor.some(([,pz])=>pz>end))){
      for(let i=0;i<18;i++)m.box(marble,0,i*.15-.05,z+.34+i*.32,4.45,.16,.33);
      for(const d of [-1,0,1])m.strip(metal,[d*1.78,.76,z+.13],[d*1.78,3.38,z+5.73],.092,.092);
    }
  }
  addMetroPassages(m,portals,floorY,marble,shell,metal,glowing,lenin?{dark:charcoal,indicator:finish(0x5199c3,.6)}:undefined);
  stationPylons(m,metroBenchPositions[index],directionBoard(!lenin),lower,timber,metal,charcoal);
  const group=m.finish(index===0?'Ploshchad Lenina — vaulted hall':'Krasny Prospekt — column hall');
  group.position.y=floorY;group.userData.updateClock=updateClock;
  group.traverse(o=>{if(o instanceof T.Mesh){o.castShadow=false;o.receiveShadow=false;}});
  return group;
}
