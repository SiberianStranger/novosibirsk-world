import * as T from 'three';
import { entranceRuns, metroStreetTreads, streetStairHeight, type StreetMouth } from '../world/metro-entrances';
import { finish, graphic, lettering, MetroMesh, stone } from './metro-mesh';

const pedestal=finish(0xd0cbc0,.03),dark=finish(0x33383a,.09),iron=finish(0x657075,.09,.52,.33);
function emblem(old:boolean){
  return graphic('Novosibirsk metro roundel',160,160,(c,w,h)=>{
    c.fillStyle='#f2eddd';c.fillRect(0,0,w,h);c.strokeStyle=old?'#aaa391':'#739168';c.lineWidth=6;c.beginPath();c.arc(w/2,h/2,74,0,2*Math.PI);c.stroke();
    c.fillStyle='#cd3a33';c.beginPath();for(const [i,[x,y]] of [[29,116],[55,41],[80,79],[106,41],[131,116],
      [113,116],[102,77],[80,111],[59,77],[45,116]].entries())i?c.lineTo(x,y):c.moveTo(x,y);c.closePath();c.fill();
  });
}
export function makeMetroMouth(site:StreetMouth){
  const granite:[number,number,number]=site.facade==='dark-granite'?[101,111,112]:[144,142,139];
  const m=new MetroMesh(),treads=finish(0x958e84,.09),facing=stone('Street entrance granite',granite,.60,true),yellow=finish(0xd5b34c,.16);
  const [startX,startZ]=site.line[0],runs=entranceRuns(site);
  const name=site.dzerzhinsky?site.station===0?'СИБИРСКАЯ':'ПЛОЩАДЬ ГАРИНА-МИХАЙЛОВСКОГО':
    site.station===0?'ПЛОЩАДЬ ЛЕНИНА':'КРАСНЫЙ ПРОСПЕКТ';
  let sx=startX+1.20,sz=startZ+1.04,signYaw=-1.4;
  if(site.kind==='building'){
    signYaw=site.id==='krasny-6'?.182:site.id==='garina-2'?Math.atan2(-7.7,5.11):Math.atan2(2.18,-.41);
    const frame=finish(0x787a76,.11,.45,.36);
    const front=(u:number,d:number):[number,number]=>[startX+u*Math.cos(signYaw)+d*Math.sin(signYaw),startZ-u*Math.sin(signYaw)+d*Math.cos(signYaw)];
    for(const offset of [-(site.width/2+.10),site.width/2+.10]){
      const [x,z]=front(offset,.75);
      m.box(frame,x,1.32,z,.21,2.65,.70,signYaw);
    }
    const [x,z]=front(0,.75);
    m.box(frame,x,2.63,z,site.width+.40,.22,.70,signYaw);
    [sx,sz]=front(-1.94,.88);
    if(site.facade==='station-glass'){
      const glass=new T.MeshStandardMaterial({color:0x748994,transparent:true,opacity:.58,roughness:.18,metalness:.11,side:T.DoubleSide});
      const aluminum=finish(0xbabdb5,.07,.34,.52);
      const ivory=stone('Porcelain stoneware entrance panels',[197,194,178],.69,true);
      for(const side of [-1,1]){
        const [x,z]=front(side*2.64,.18);
        m.box(ivory,x,1.73,z,.52,3.46,.32,signYaw);
        for(const offset of [2.36,2.86]){
          const [u,v]=front(side*offset,.36);
          m.box(aluminum,u,1.38,v,.069,2.76,.071,signYaw);
        }
      }
      const [headX,headZ]=front(0,.36);
      m.box(ivory,headX,3.03,headZ,5.75,.70,.56,signYaw);
      m.box(glass,headX,2.68,headZ,5.38,.072,1.2,signYaw);
      const [lx,lz]=front(0,.65);
      m.add(lettering(name,name,'#b0ad9d','#eee5d5'),new T.PlaneGeometry(4.82,.22).rotateY(signYaw),[lx,3.05,lz]);
    }
  }
  if(runs.length){
    const cut=site.width/2;
    for (const { x, z, y, yaw, width, depth, marked } of metroStreetTreads(site)) {
      m.box(treads, x, y - .104, z, width, .21, depth, yaw);
      if (marked) m.box(yellow, x, y + .005, z, width - .12, .012, .07, yaw);
    }
    for(const [j,run] of runs.entries()){
      const {a,tx,tz,length}=run,yaw=Math.atan2(tx,tz);
      const point=(u:number,v:number):[number,number]=>[a[0]+tx*u-tz*v,a[1]+tz*u+tx*v];
      const begin=runs.length===2&&j===1?cut:0,stop=runs.length===2&&j===0?length-cut:length;
      for(const side of [-1,1]){
        // The inside corner at an L-shaped landing must stay open.
        const turn=runs.length===2?runs[0].tx*runs[1].tz-runs[0].tz*runs[1].tx:0;
        const inside=side===Math.sign(turn);
        const from=j>0?(inside?cut:-cut):0,to=j<runs.length-1?(inside?length-cut:length+cut):length;
        if(to<=from)continue;
        const [x,z]=point((from+to)/2,side*(cut+.13));
        m.box(facing,x,-1.05,z,.23,3.74,to-from,yaw);
        m.box(pedestal,x,.82,z,.34,.095,to-from+.04,yaw);
        const [x1,z1]=point(from,side*(cut+.13)),[x2,z2]=point(to,side*(cut+.13));
        m.strip(iron,[x1,1.13,z1],[x2,1.13,z2],.043,.043);
        const railStart=Math.max(from,begin)+.13,railEnd=Math.min(to,stop)-.13;
        const [ax,az]=point(railStart,0),[bx,bz]=point(railEnd,0);
        const [rx,rz]=point(railStart,side*(cut-.09)),[ex,ez]=point(railEnd,side*(cut-.09));
        m.strip(iron,[rx,(streetStairHeight(site,ax,az)??0)+.88,rz],
          [ex,(streetStairHeight(site,bx,bz)??0)+.88,ez],.046,.046);
        for(let u=from+.28;u<to;u+=1.22){
          const [xp,zp]=point(u,side*(cut+.13));m.box(iron,xp,.98,zp,.042,.30,.042);
        }
      }
    }
    const last=runs[runs.length-1],yaw=Math.atan2(last.tx,last.tz),[x,z]=last.b;
    const wall=(distance:number):[number,number]=>[x+last.tx*distance,z+last.tz*distance];
    const [hx,hz]=wall(.12),[fx,fz]=wall(-.018);
    m.box(facing,hx,-.03,hz,site.width+.35,1.67,.24,yaw);
    m.box(pedestal,hx,.84,hz,site.width+.42,.08,.30,yaw);
    const wallName=lettering('Station name on granite at '+site.id,name,'#a8a199','#3a3836');
    m.add(wallName,new T.PlaneGeometry(site.width*.84,.36).rotateY(yaw+Math.PI),[fx,.19,fz]);
    const first=runs[0];
    sx=startX-first.tz*(cut+.39);sz=startZ+first.tx*(cut+.39);
    signYaw=Math.atan2(-first.tx,-first.tz);
    if(site.number==='2'||site.number==='4'){
      const x=startX+first.tz*(cut+.52),z=startZ-first.tx*(cut+.52);
      m.add(iron,new T.CylinderGeometry(.19,.15,.65,12),[x,.34,z]);
      m.add(dark,new T.CircleGeometry(.155,12).rotateX(-Math.PI/2),[x,.669,z]);
    }
    if(site.facade==='silver-pavilion' || site.id.startsWith('sibirskaya-')) {
      const silver=finish(site.station===1?0xb1b7b7:0xbbc0b7,.08,.51,.30);
      const concrete=stone('Pavilion pale stone cladding',[186,186,172],.62,true);
      const glass=new T.MeshStandardMaterial({color:0x667a83,transparent:true,opacity:.63,roughness:.15,metalness:.12,side:T.DoubleSide});
      const width=site.facade==='silver-pavilion'?11.75:site.width+1.1;
      const length=site.facade==='silver-pavilion'?24.15:first.length+1.3;
      const point=(u:number,v:number):[number,number]=>[startX+first.tx*u-first.tz*v,startZ+first.tz*u+first.tx*v];
      const roofYaw=Math.atan2(first.tx,first.tz),[rx,rz]=point(length/2-.4,0);
      m.box(silver,rx,3.00,rz,width+.65,.44,length+.46,roofYaw);
      for(let u=.1;u<length;u+=.79){
        const [x,z]=point(u,0);m.box(silver,x,3.238,z,width+.53,.025,.031,roofYaw);
      }
      for(const side of [-1,1]){
        const [x,z]=point(length/2-.32,side*width/2);
        m.box(concrete,x,.52,z,.23,1.02,length,roofYaw);
        m.box(silver,x,2.58,z,.21,.41,length,roofYaw);
        for(let u=.3;u<length-.72;u+=1.44) {
          const [x,z]=point(u,side*width/2);
          m.box(silver,x,1.71,z,.13,1.44,.076,roofYaw);
          const [gx,gz]=point(u+.69,side*width/2);
          m.box(glass,gx,1.71,gz,.028,1.40,1.34,roofYaw);
        }
        for(const u of [-.62,length-.38]){
          const [x,z]=point(u,side*(site.width/2+.13));
          m.box(concrete,x,1.30,z,.22,2.60,.24,roofYaw);
        }
      }
      const [mx,mz]=point(1.0,0);
      if(site.facade==='silver-pavilion'){
        const dark=finish(0x495053,.12,.53,.24);
        const mullions=finish(0xa7aba7,.15,.39,.44);
        const overhang=width/2-site.width/2;
        for(const side of [-1,1]){
          const front=side*(site.width/2+overhang/2);
          const [x,z]=point(-.545,front);
          m.box(concrete,x,.36,z,overhang,.68,.22,roofYaw);
          m.box(glass,x,1.47,z,overhang-.13,1.57,.05,roofYaw);
          m.box(mullions,x,2.27,z,overhang,.093,.17,roofYaw);
          m.box(mullions,x,1.46,z,.086,1.62,.094,roofYaw);
          const [ox,oz]=point(-.545,side*(site.width/2+.07));
          m.box(concrete,ox,1.34,oz,.33,2.35,.27,roofYaw);
          const [dx,dz]=point(.11,side*(site.width/2+.28));
          // The outer glazing bays are closed, with a full central threshold
          // aligned to the real open stair.
          m.box(glass,dx,1.29,dz,.94,2.30,.054,roofYaw);
          for(const v of [side*(site.width/2-.19),side*(site.width/2+.73)]){
            const [u,w]=point(.11,v);m.box(mullions,u,1.27,w,.092,2.42,.091,roofYaw);
          }
          const [fx,fz]=point(length/2-.36,front);
          m.box(treads,fx,.029,fz,overhang,.09,length-.12,roofYaw);
        }
        const [fx,fz]=point(-.54,0);
        m.box(dark,fx,2.52,fz,site.width,.21,.18,roofYaw);
        const [bx,bz]=point(length-.36,0);
        m.box(concrete,bx,1.04,bz,width,.98,.20,roofYaw);
        m.box(glass,bx,2.01,bz,width-.23,1.05,.062,roofYaw);
        for(let i=-4;i<=4;i++){
          const [u,v]=point(length-.36,i*width/9);
          m.box(mullions,u,2.01,v,.091,1.08,.10,roofYaw);
        }
        const [x,z]=point(-.79,0);
        m.add(emblem(true),new T.CircleGeometry(.37,28).rotateY(signYaw),[x,3.66,z]);
      }else{
        m.add(emblem(true),new T.CircleGeometry(.37,28).rotateY(signYaw),[mx,3.61,mz]);
      }
      const [bx,bz]=point(-.68,0);
      m.add(lettering(name,name,'#a8aeaa','#303536'),new T.PlaneGeometry(Math.min(width-.24,5.3),.25).rotateY(signYaw),
        [bx,2.97,bz]);
    }
  }
  const old=site.id==='lenin-1-west'||Boolean(site.dzerzhinsky);
  const letter=lettering('Public street entrance label '+site.id,name+'  ·  '+site.number,old?'#b94435':'#e7dfca',old?'#fbf3e0':'#524941');
  m.box(pedestal,sx,1.49,sz,.09,2.98,.09,signYaw);
  const disc=emblem(old);
  for(const dir of [-1,1]){
    const yaw=signYaw+(dir===1?0:Math.PI);
    m.add(disc,new T.CircleGeometry(.47,32).rotateY(yaw),[sx+dir*.052*Math.sin(signYaw),3.17,sz+dir*.052*Math.cos(signYaw)]);
    m.add(letter,new T.PlaneGeometry(1.24,.29).rotateY(yaw),[sx+dir*.052*Math.sin(signYaw),2.47,sz+dir*.052*Math.cos(signYaw)]);
  }
  return m.finish('Metro entrance '+site.id);
}
