import * as T from 'three';
import { entranceRuns, metroBuildingOpenings, metroDoorShaftEnd, metroDoorSpan, metroEntrancePosts, metroPavilions, metroStationOpeningEdge,
  metroStreetTreads, streetStairHeight, type StreetMouth } from '../world/metro-entrances';
import { finish, graphic, lettering, MetroMesh, stone } from './metro-mesh';

const pedestal=finish(0xd0cbc0,.03),dark=finish(0x33383a,.09),iron=finish(0x657075,.09,.52,.33);
function emblem(old:boolean){
  return graphic('Novosibirsk metro roundel',160,160,(c,w,h)=>{
    c.fillStyle='#f2eddd';c.fillRect(0,0,w,h);c.strokeStyle=old?'#aaa391':'#739168';c.lineWidth=6;c.beginPath();c.arc(w/2,h/2,74,0,2*Math.PI);c.stroke();
    c.fillStyle='#cd3a33';c.beginPath();for(const [i,[x,y]] of [[29,116],[55,41],[80,79],[106,41],[131,116],
      [113,116],[102,77],[80,111],[59,77],[45,116]].entries())i?c.lineTo(x,y):c.moveTo(x,y);c.closePath();c.fill();
  });
}

function buildStationPavilion(mesh:MetroMesh,id:string) {
  const site=metroPavilions.get(id);
  if(!site)return;
  const {ring,height,buildingId}=site,high=id==='krasny-2-south';
  const facing=stone('Pavilion stone panels',high?[124,107,100]:[161,151,139],.8,true);
  const glass=new T.MeshStandardMaterial({color:high?0x2e373a:0x627479,metalness:.46,roughness:.24,side:T.DoubleSide});
  const caps=finish(high?0x8c8b81:0xc8beb1,.07);
  const opening=metroBuildingOpenings.get(buildingId)!;
  for(let i=1;i<ring.length;i++){
    const [x,z]=ring[i-1],[u,v]=ring[i],dx=u-x,dz=v-z;
    const length=Math.hypot(dx,dz);
    const face=(from:number,to:number,low:number,top:number,material:T.Material)=>{
      mesh.quad(material,[x+dx*from,low,z+dz*from],[x+dx*to,low,z+dz*to],
        [x+dx*to,top,z+dz*to],[x+dx*from,top,z+dz*from],
        [length*from*.65,low*.65,length*to*.65,low*.65,length*to*.65,top*.65,length*from*.65,top*.65]);
    };
    for(const segment of metroStationOpeningEdge(opening,ring[i-1],ring[i])){
      const {from,to,arch}=segment;
      if(!arch){
        face(from,to,-.1,high?2.50:.61,facing);
        if(!high)face(from,to,.61,2.54,glass);
      }
      if(high) {
        face(from,to,2.50,3.12,facing);
        face(from,to,3.12,height-.82,glass);
        face(from,to,height-.82,height-.21,facing);
      }else face(from,to,2.54,height-.21,facing);
      face(from,to,height-.21,height,caps);
    }
    const bottom=high?3.12:.63,top=high?height-.81:2.54;
    for(let step=1.2;step<length-.3;step+=1.2){
      const qx=x+dx*step/length,qz=z+dz*step/length;
      if(!high&&metroStationOpeningEdge(opening,[qx,qz],[qx+.002,qz]).some(s=>s.arch))continue;
      mesh.strip(iron,[qx,bottom,qz],[qx,top,qz],.052,.052);
    }
  }
  const plan=ring.slice(0,-1).map(([x,z])=>new T.Vector2(x,z));
  const roof=new T.BufferGeometry();
  roof.setAttribute('position',new T.Float32BufferAttribute(plan.flatMap(v=>[v.x,height,v.y]),3));
  roof.setAttribute('uv',new T.Float32BufferAttribute(plan.flatMap(v=>[v.x*.32,v.y*.32]),2));
  roof.setIndex(T.ShapeUtils.triangulateShape(plan,[]).flatMap(([a,b,c])=>[c,b,a]));
  roof.computeVertexNormals();
  mesh.add(caps,roof,[0,0,0]);
}

export function makeMetroMouth(site:StreetMouth){
  const granite:[number,number,number]=site.facade==='dark-granite'?[101,111,112]:[144,142,139];
  const m=new MetroMesh(),treads=finish(0x958e84,.09),facing=stone('Street entrance granite',granite,.60,true),yellow=finish(0xd5b34c,.16);
  buildStationPavilion(m,site.id);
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
    if(site.id.startsWith('krasny-')){
      const {a,tx,tz}=runs[0],yaw=Math.atan2(tx,tz);
      const point=(depth:number,offset:number):[number,number]=>[a[0]+tx*depth-tz*offset,a[1]+tz*depth+tx*offset];
      if(site.entry==='stone-doorway'){
        const doors=metroDoorSpan(site),stoneWidth=.54;
        const facing=stone('Krylova polished stone street surround',[126,101,91],.81,true);
        const glass=new T.MeshStandardMaterial({color:0x435257,transparent:true,opacity:.71,roughness:.2,side:T.DoubleSide});
        const frame=finish(0xb6b2a3,.07,.50,.24);
        const shell=stone('Krylova entrance stair lining',[134,125,107],1.08,true);
        const ceiling=finish(0x55504b,.045);
        const box=(u:number,v:number,y:number,width:number,height:number,depth:number,material:T.Material)=>{
          const [x,z]=point(u,v);m.box(material,x,y,z,width,height,depth,yaw);
        };
        const outside=stone('Krylova belt-course and ground floor',site.number==='6'?[183,156,129]:[158,132,113],1.15,true);
        for(const side of [-1,1]){
          const wing=site.id==='krasny-6-corner'?1.63:2.12;
          const center=side*(doors/2+stoneWidth+wing/2-.05);
          box(-.027,center,1.556,wing,3.112,.13,outside);
          for(let row=0;row<8;row++){
            const h=.389;
            box(-.055,center,row*h+h/2,wing,h-.016,.13,outside);
          }
        }
        const length=runs[0].length;
        const count=Math.ceil(length/.4);
        const cuts=Array.from({length:count+1},(_,i)=>.08+(length-.08)*i/count);
        const section=(u:number)=>{
          const [x,z]=point(u,0);
          return {u,base:streetStairHeight(site,x,z)??0,half:doors/2+.1+(cut-doors/2-.08)*Math.min(1,u/1.2)};
        };
        const edge=(u:number,y:number,side:number,half:number):[number,number,number]=>{
          const [x,z]=point(u,side*half);return [x,y,z];
        };
        for(let i=1;i<cuts.length;i++){
          const a=section(cuts[i-1]),b=section(cuts[i]);
          for(const side of [-1,1]){
            const h1=a.base+2.45,h2=b.base+2.45;
            m.quad(shell,edge(a.u,a.base-.15,side,a.half),edge(a.u,h1,side,a.half),
              edge(b.u,h2,side,b.half),edge(b.u,b.base-.15,side,b.half));
          }
          m.quad(ceiling,edge(a.u,a.base+2.44,-1,a.half),edge(b.u,b.base+2.44,-1,b.half),
            edge(b.u,b.base+2.44,1,b.half),edge(a.u,a.base+2.44,1,a.half));
        }
        const back=metroDoorShaftEnd(site)!;
        m.box(ceiling,back.x,back.y,back.z,back.width,back.height,back.depth,back.yaw);
        box(1.45,0,2.24,.78,.075,.18,finish(0xdfceb0,.15));
        box(-.08,0,2.70,doors+2*stoneWidth,.56,.18,facing);
        box(-.05,0,2.24,doors,.34,.065,glass);
        box(-.105,0,2.045,doors,.072,.082,frame);
        for(const side of [-1,1]){
          box(-.08,side*(doors/2+stoneWidth/2),1.21,stoneWidth,2.42,.18,facing);
          box(-.09,side*.773,.97,.34,1.92,.049,glass);
          box(-.11,side*.94,.99,.057,1.99,.084,frame);
          box(-.11,side*.769,.12,.34,.10,.082,frame);
        }
        const [lx,lz]=point(-.177,0);
        const title=lettering(name,name,'rgba(0,0,0,0)','#e7e3d5'),subtitle=lettering(name,'СТАНЦИЯ','rgba(0,0,0,0)','#e7e3d5');
        title.alphaTest=subtitle.alphaTest=.28;
        m.add(subtitle,new T.PlaneGeometry(.69,.12).rotateY(yaw+Math.PI),[lx,2.79,lz]);
        m.add(title,new T.PlaneGeometry(doors+2*stoneWidth-.08,.22).rotateY(yaw+Math.PI),[lx,2.55,lz]);
        const [mx,mz]=point(-.21,doors/2+.80);
        const crest=new T.Shape([
          new T.Vector2(-.34,-.30),new T.Vector2(-.17,.28),new T.Vector2(0,.02),
          new T.Vector2(.17,.28),new T.Vector2(.34,-.30),new T.Vector2(.17,-.30),
          new T.Vector2(.10,-.09),new T.Vector2(0,-.22),new T.Vector2(-.10,-.09),new T.Vector2(-.17,-.30),
        ]);
        m.add(finish(0xb74438,.12),new T.ShapeGeometry(crest).rotateY(yaw+Math.PI),[mx,3.48,mz]);
      }else if(site.entry){
        const [x,z]=point(-.13,0);
        const masonry=stone('Metro entrance stone surround',[153,141,118],1.08,true);
        m.box(masonry,x,2.56,z,site.width+.42,.36,1.24,yaw);
        for(const side of [-1,1]){
          const [u,v]=point(.42,side*(cut+.115));
          m.box(masonry,u,1.21,v,.23,2.42,2.12,yaw);
        }
        const [lx,lz]=point(-.82,0);
        m.add(lettering(name,name,'#322c27','#eee7d8'),new T.PlaneGeometry(site.width-.24,.24).rotateY(yaw+Math.PI),[lx,2.54,lz]);
        [sx,sz]=point(-.70,-cut-.33);signYaw=yaw+Math.PI;
      }
    }
    const postFinish=site.entry?finish(0x64574a,.07,.42,.31):iron;
    for(const p of metroEntrancePosts(site))m.box(postFinish,p.x,p.y,p.z,p.width,p.height,p.depth,p.yaw);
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
    if(site.number==='2'||site.number==='4'&&site.facade!=='marble-pavilion'){
      const x=startX+first.tz*(cut+.52),z=startZ-first.tx*(cut+.52);
      m.add(iron,new T.CylinderGeometry(.19,.15,.65,12),[x,.34,z]);
      m.add(dark,new T.CircleGeometry(.155,12).rotateX(-Math.PI/2),[x,.669,z]);
    }
    if(site.id==='garina-3'){
      const bx=startX-first.tz*(cut+.46)+first.tx*.42,bz=startZ+first.tx*(cut+.46)+first.tz*.42;
      m.box(iron,bx,.36,bz,.38,.72,.38,Math.atan2(first.tx,first.tz));
      m.box(dark,bx,.73,bz,.32,.04,.32,Math.atan2(first.tx,first.tz));
    }
    if(site.facade==='marble-pavilion'){
      const marble=stone('Garina marble pavilion slabs',[216,211,199],.74,true);
      const plinth=stone('Garina marble pavilion plinth',[154,151,145],.65,true);
      const whiteFrame=finish(0xeeece4,.08,.08,.55);
      const silver=finish(0xaab0b0,.09,.48,.34);
      const trim=finish(0x3f4547,.10,.40,.42);
      const redCrest=finish(0xc6352c,.18,.15,.42);
      const glass=new T.MeshStandardMaterial({color:0x3d4d54,transparent:true,opacity:.68,roughness:.17,metalness:.14,side:T.DoubleSide});
      const width=12.58,length=23.88,roofY=3.34,fasciaH=.76,wallTop=2.92;
      const point=(u:number,v:number):[number,number]=>[startX+first.tx*u-first.tz*v,startZ+first.tz*u+first.tx*v];
      const roofYaw=Math.atan2(first.tx,first.tz);
      const box=(u:number,v:number,y:number,w:number,h:number,d:number,mat:T.Material)=>{
        const [x,z]=point(u,v);m.box(mat,x,y,z,w,h,d,roofYaw);
      };
      // Overhanging pale veined-marble roof fascia and ceiling slab (owner reference #63).
      box(length/2-.18,0,roofY,width+.36,fasciaH,length+.44,marble);
      box(length/2-.18,0,wallTop+.02,width+.42,.07,length+.50,trim);
      // Recessed NE entrance porch soffit and floor apron.
      box(.78,0,wallTop-.04,site.width+.40,.10,2.24,whiteFrame);
      // Long NW/SE marble side walls, plinths, and recessed side service bays.
      for(const side of [-1,1]){
        box(length/2-.18,side*(width/2-.14),1.46,.28,wallTop,length,marble);
        box(length/2-.18,side*(width/2-.08),.16,.34,.32,length+.08,plinth);
        for(const u of [6.4,11.8,17.2]){
          box(u,side*(width/2+.01),1.82,.06,1.16,1.52,whiteFrame);
          box(u,side*(width/2+.03),1.82,.04,.96,1.32,glass);
        }
        // Symmetrical white-framed corner utility/kiosk bays flanking the recessed NE porch.
        const wingW=(width-site.width)/2;
        const wingV=side*(site.width/2+wingW/2);
        box(.72,wingV,1.46,wingW,wallTop,1.88,marble);
        box(-.16,wingV,1.38,1.52,2.56,.12,whiteFrame);
        box(-.21,wingV-side*.06,1.34,.82,2.32,.06,marble);
        for(const pane of [-.54,.54])box(-.20,wingV+pane,1.44,.22,2.08,.06,glass);
        // Porch side marble cheeks.
        box(.72,side*(site.width/2+.12),1.46,.26,wallTop,1.88,marble);
      }
      // Four silver-framed glass swing doors with yellow eye-level safety decals inside the recessed NE porch.
      const doorOffsets=[-1.86,-.62,.62,1.86];
      for(const dv of doorOffsets){
        box(.55,dv,1.19,1.06,2.28,.045,glass);
        box(.55,dv,2.33,1.14,.07,.08,silver);
        box(.55,dv,.08,1.14,.10,.08,silver);
        box(.52,dv,1.42,.26,.22,.02,yellow);
      }
      box(.55,0,2.62,site.width,.48,.05,glass);
      // SW facade facing Shamshurina / 41k1 with matching glazed vestibule bay.
      box(length-.18,0,1.46,width,wallTop,.28,marble);
      for(const dv of [-1.65,-.55,.55,1.65]){
        box(length-.02,dv,1.22,.96,2.24,.06,glass);
        box(length,dv,1.22,1.04,2.32,.08,silver);
      }
      // Rooftop bold red 3D «М» emblem on NE and SW marble fascias (owner reference #63).
      const crest=new T.Shape([
        new T.Vector2(-.48,-.38),new T.Vector2(-.23,.42),new T.Vector2(0,.04),
        new T.Vector2(.23,.42),new T.Vector2(.48,-.38),new T.Vector2(.27,-.38),
        new T.Vector2(.16,-.06),new T.Vector2(0,-.28),new T.Vector2(-.16,-.06),new T.Vector2(-.27,-.38),
      ]);
      const crestGeom=new T.ExtrudeGeometry(crest,{depth:.14,bevelEnabled:false});
      for(const [cu,cyaw] of [[-.28,signYaw],[length-.06,signYaw+Math.PI]] as const){
        const [cx,cz]=point(cu,0);
        m.add(redCrest,crestGeom.clone(),[cx,roofY+fasciaH/2+.38,cz],cyaw);
      }
      const sideTitle=lettering(name,name,'rgba(0,0,0,0)','#4a4843');
      sideTitle.alphaTest=.28;
      for(const side of [-1,1]){
        const [tx,tz]=point(6.5,side*(width/2+.03));
        m.add(sideTitle,new T.PlaneGeometry(5.6,.26).rotateY(roofYaw+(side>0?-Math.PI/2:Math.PI/2)),[tx,roofY,tz]);
      }
      return m.finish('Metro entrance '+site.id);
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
  if(site.entry==='stone-doorway')return m.finish('Metro entrance '+site.id);
  m.box(pedestal,sx,1.49,sz,.09,2.98,.09,signYaw);
  const disc=emblem(old);
  for(const dir of [-1,1]){
    const yaw=signYaw+(dir===1?0:Math.PI);
    m.add(disc,new T.CircleGeometry(.47,32).rotateY(yaw),[sx+dir*.052*Math.sin(signYaw),3.17,sz+dir*.052*Math.cos(signYaw)]);
    m.add(letter,new T.PlaneGeometry(1.24,.29).rotateY(yaw),[sx+dir*.052*Math.sin(signYaw),2.47,sz+dir*.052*Math.cos(signYaw)]);
  }
  return m.finish('Metro entrance '+site.id);
}
