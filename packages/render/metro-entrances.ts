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
  const m=new MetroMesh(),treads=finish(0x958e84,.09),facing=stone('Street entrance granite',[144,142,139],.60,true),yellow=finish(0xd5b34c,.16);
  const [startX,startZ]=site.line[0],runs=entranceRuns(site);
  const name=site.station===0?'ПЛОЩАДЬ ЛЕНИНА':'КРАСНЫЙ ПРОСПЕКТ';
  let sx=startX+1.20,sz=startZ+1.04,signYaw=-1.4;
  if(site.id==='krasny-6'){
    // The mapped footway terminates on the frontage of Krasny 66/Krylova 7.
    signYaw=.182;const glass=finish(0x3e5054,.12,.30,.25),frame=finish(0x787a76,.11,.45,.36);
    const front=(u:number,d:number):[number,number]=>[startX+u*Math.cos(signYaw)+d*Math.sin(signYaw),startZ-u*Math.sin(signYaw)+d*Math.cos(signYaw)];
    const [x,z]=front(0,.22);
    m.box(frame,x,1.38,z,2.8,2.74,.12,signYaw);
    for(const offset of [-.66,.66]){
      const [xx,zz]=front(offset,.30);m.box(glass,xx,1.30,zz,1.21,2.40,.055,signYaw);
      const [ax,az]=front(offset*.20,.36);m.box(iron,ax,1.13,az,.045,.42,.055,signYaw);
    }
    [sx,sz]=front(-1.94,.50);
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
    const [hx,hz]=wall(.12),[fx,fz]=wall(-.018),[bx,bz]=wall(.36);
    m.box(facing,hx,-.03,hz,site.width+.35,1.67,.24,yaw);
    m.box(pedestal,hx,.84,hz,site.width+.42,.08,.30,yaw);
    m.box(dark,bx,-1.96,bz,site.width,2.25,.055,yaw);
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
  }
  const old=site.id==='lenin-1-west';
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
