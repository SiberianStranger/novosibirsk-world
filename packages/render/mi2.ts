import * as T from 'three';
import polygonClipping from 'polygon-clipping';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cabinPivot, mi2, type AircraftState } from '../simulation/aircraft';

// Original metric mesh. Longitudinal coordinates run aft to nose along local +Z.
// Each station records z, half-width, floor and roof. The bulbous glazing and
// high-set tapered boom share the same loft as the painted sheet metal.
type Station = [number,number,number,number];
const hull: Station[] = [
  [-3.36,.15,1.66,2.21],[-3.06,.52,1.17,2.37],[-2.65,.85,.85,2.47],
  [-2.1,1.03,.63,2.54],[-1.68,1.12,.55,2.60],[-.5,1.16,.52,2.62],
  [.9,1.16,.51,2.63],[1.83,1.12,.51,2.62],[2.15,1.08,.52,2.60],
  [2.35,1.05,.53,2.55],[2.58,1.02,.54,2.34],[2.82,.985,.56,2.04],
  [3.04,.94,.59,1.75],[3.19,.886,.62,1.61],[3.35,.804,.67,1.58],
  [3.53,.66,.75,1.54],[3.67,.43,.86,1.46],[3.74,.20,.99,1.34],[3.75,.015,1.12,1.24],
];
const paint = 0x276593, cream = 0xe5e9e6, blue = 0xabb9c2, glass = 0x96bed1,
  frame = 0x222e37, metal = 0x788489, rubber = 0x262b31, red = 0xb74638;
const vec = (x:number,y:number,z:number) => new T.Vector3(x,y,z);
/** The on-foot camera tests the cabin and projecting parts along its boom from the player. */
export function parkedMi2CameraOpen(s: AircraftState, x: number, y: number, z: number, radius: number) {
  const dx=x-s.x, dz=z-s.z, height=y-s.y;
  if (!s.grounded || s.occupied || dx*dx+dz*dz>100 || height< -radius || height>3.7+radius) return true;
  const c=Math.cos(s.yaw), sin=Math.sin(s.yaw);
  const lateral=Math.abs(dx*c-dz*sin), along=dx*sin+dz*c;
  const cabin=along>-2.7-radius && along<3.8+radius && lateral<1.30+radius && height>.42-radius && height<3.46+radius;
  const auxTank=along>-1.75-radius && along<.55+radius && Math.abs(lateral-1.27)<.32+radius &&
    height>.73-radius && height<1.37+radius;
  const boom=along>-8.25-radius && along< -2.7+radius && lateral<.46+radius && height>1.72-radius && height<3.7+radius;
  return !(cabin || auxTank || boom);
}
function point(stations:Station[],z:number,t:number, offset=0) {
  let i=1;
  while (i<stations.length-1 && stations[i][0]<z) i++;
  const [a,b]=[stations[i-1],stations[i]], f=T.MathUtils.clamp((z-a[0])/(b[0]-a[0]),0,1);
  const w=T.MathUtils.lerp(a[1],b[1],f), low=T.MathUtils.lerp(a[2],b[2],f), high=T.MathUtils.lerp(a[3],b[3],f);
  const co=Math.cos(t),si=Math.sin(t);
  return vec((w+offset)*Math.sign(co)*Math.abs(co)**.66,(high+low)/2+
    ((high-low)/2+offset)*Math.sign(si)*Math.abs(si)**.70,z);
}
function builder() {
  const parts:T.BufferGeometry[]=[];
  function geometry(g:T.BufferGeometry,color:number,matrix?:T.Matrix4) {
    if (matrix) g.applyMatrix4(matrix);
    const flat=g.index?g.toNonIndexed():g;
    if(flat!==g)g.dispose();
    flat.deleteAttribute('uv');
    const colors=new Float32Array(flat.getAttribute('position').count*3);
    const c=new T.Color(color);
    for(let i=0;i<colors.length;i+=3)c.toArray(colors,i);
    flat.setAttribute('color',new T.BufferAttribute(colors,3));
    parts.push(flat);
  }
  function quad(a:T.Vector3,b:T.Vector3,c:T.Vector3,d:T.Vector3,col:number) {
    const g=new T.BufferGeometry().setFromPoints([a,b,d,b,c,d]);
    g.computeVertexNormals(); geometry(g,col);
  }
  function triangle(a:T.Vector3,b:T.Vector3,c:T.Vector3,col:number) {
    const g=new T.BufferGeometry().setFromPoints([a,b,c]);
    g.computeVertexNormals();geometry(g,col);
  }
  function box(x:number,y:number,z:number,w:number,h:number,l:number,col:number,turn=0) {
    geometry(new T.BoxGeometry(w,h,l),col,new T.Matrix4().makeRotationY(turn).setPosition(x,y,z));
  }
  function rod(a:T.Vector3,b:T.Vector3,r1:number,r2:number,col:number,n=10) {
    const dir=b.clone().sub(a), q=new T.Quaternion().setFromUnitVectors(vec(0,1,0),dir.clone().normalize());
    geometry(new T.CylinderGeometry(r2,r1,dir.length(),n),col,new T.Matrix4().compose(a.clone().lerp(b,.5),q,vec(1,1,1)));
  }
  function loft(stations:Station[],col:number,n=16) {
    for(let i=1;i<stations.length;i++) for(let j=0;j<n;j++){
      const a=2*Math.PI*j/n,b=2*Math.PI*(j+1)/n,z1=stations[i-1][0],z2=stations[i][0];
      const under=col===paint && Math.sin((a+b)/2)<-.45;
      quad(point(stations,z1,a),point(stations,z1,b),point(stations,z2,b),point(stations,z2,a),under?blue:col);
    }
  }
  function mesh(name:string,mat:T.Material) {
    const geometry=mergeGeometries(parts)!;
    parts.forEach(g=>g.dispose());
    geometry.computeBoundingSphere();
    const m=new T.Mesh(geometry,mat);m.name=name;return m;
  }
  return { geometry,box,quad,triangle,rod,loft,mesh };
}

type ChartPoint=[number,number];
type ChartMap=(u:number,v:number)=>ChartPoint;
type Builder=ReturnType<typeof builder>;

// Use a common (longitudinal station, section angle) chart for the hull,
// rubber seals and glass. Each aperture is subtracted from the actual skin.
function cabinSkin(body:Builder,panes:Builder) {
  const sideWindow=(z0:number,z1:number,t0:number,t1:number,taper=0):ChartMap=>(u,v)=>{
    const corner=.105*(1-Math.sqrt(Math.max(0,1-Math.max(0,Math.abs(2*v-1)*3-2)**2)));
    return [T.MathUtils.lerp(z0+corner,z1-corner-taper*v,u),T.MathUtils.lerp(t0,t1,v)];
  };
  const windscreen:ChartMap=(u,v)=>{
    const side=2.61-.44*v, height=T.MathUtils.lerp(1.57,2.43,v)+.055*u;
    let min=0,max=Math.PI/2;
    for(let k=0;k<12;k++){
      const mid=(min+max)/2;
      if(point(hull,side,mid).y<height)min=mid;else max=mid;
    }
    const t=T.MathUtils.lerp(max,1.561,u);
    let lo=2.13,hi=3.28;
    for(let k=0;k<13;k++){
      const mid=(lo+hi)/2;
      if(point(hull,mid,t).y>height)lo=mid;else hi=mid;
    }
    return [hi,t];
  };
  const openings=[sideWindow(-2.10,-.97,.04,.66),sideWindow(-.80,-.08,.04,.72),
    sideWindow(.11,.86,.04,.73),sideWindow(1.05,2.50,-.045,.82,.48),
    windscreen,sideWindow(2.95,3.645,-.55,.37,.035)];
  const skin=(q:ChartPoint,side:number,offset=0)=>point(hull,q[0],side>0?q[1]:Math.PI-q[1],offset);
  const holes=openings.map(map=>{
    const contour:ChartPoint[]=[],inner:ChartPoint[]=[];
    const cols=map===windscreen?20:10,rows=12;
    const inset=(u:number,v:number)=>map(.045+.91*u,.055+.89*v);
    for(let edge=0;edge<4;edge++){
      const count=edge%2?rows:cols;
      for(let i=0;i<count;i++){
        const f=i/count,u=[f,1,1-f,0][edge],v=[0,f,1,1-f][edge];
        contour.push(map(u,v));inner.push(inset(u,v));
      }
    }
    for(const side of [-1,1]){
      for(let i=0;i<contour.length;i++){
        const j=(i+1)%contour.length;
        body.quad(skin(contour[i],side),skin(contour[j],side),skin(inner[j],side,.008),skin(inner[i],side,.008),frame);
      }
      for(let i=0;i<cols;i++)for(let j=0;j<rows;j++){
        const q=(x:number,y:number)=>skin(inset(x/cols,y/rows),side,.008);
        panes.quad(q(i,j),q(i+1,j),q(i+1,j+1),q(i,j+1),glass);
      }
    }
    const z=contour.map(p=>p[0]),t=contour.map(p=>p[1]);
    return {contour,minZ:Math.min(...z),maxZ:Math.max(...z),minT:Math.min(...t),maxT:Math.max(...t)};
  });
  for(let i=1;i<hull.length;i++)for(let j=-10;j<10;j++){
    const a=j*Math.PI/20,b=(j+1)*Math.PI/20,z1=hull[i-1][0],z2=hull[i][0];
    const col=Math.sin((a+b)/2)<-.45?blue:paint;
    const cuts=holes.filter(h=>h.maxZ>z1&&h.minZ<z2&&h.maxT>a&&h.minT<b);
    const corners:ChartPoint[]=[[z1,a],[z1,b],[z2,b],[z2,a]];
    if(!cuts.length){
      for(const side of [-1,1]){
        const [p,q,r,s]=corners.map(c=>skin(c,side));
        body.quad(p,q,r,s,col);
      }
      continue;
    }
    const clipped=polygonClipping.difference([corners],...cuts.map(h=>[h.contour]));
    for(const piece of clipped){
      const rings=piece.map(r=>r.map(([z,t])=>new T.Vector2(z,t)));
      const faces=T.ShapeUtils.triangulateShape(rings[0],rings.slice(1));
      for(const side of [-1,1]){
        const p=rings.flat().map(v=>skin([v.x,v.y],side));
        for(const [x,y,z] of faces)body.triangle(p[x],p[y],p[z],col);
      }
    }
  }
}

// Local metres, +Z forward, +X to the seated pilot's left. The live
// character and the control geometry share the same contact points.
function cabinInterior(body:Builder) {
  const pilotSeat={
    hip:vec(.5,1.22,1.55),rightHand:vec(.34,1.52,1.98),leftHand:vec(.83,1.37,1.79),
    rightFoot:vec(.34,.73,2.18),leftFoot:vec(.66,.73,2.18),
  };
  const fabric=0x786e59,vinyl=0x433e35,deck=0x454f54,instruments=0x243036;
  body.box(0,.682,.36,1.34,.051,3.76,deck);
  body.box(0,.746,-1.71,1.03,.046,.40,deck);
  body.box(0,.69,2.42,1.18,.05,.43,deck);
  body.box(0,1.41,-2.23,1.21,1.02,.055,deck);
  for(const side of [-1,1]){
    const x=.5*side;
    const seat=(z:number,rise=0)=>{
      body.box(x,.825+rise*.5,z,.38,.28+rise,.37,deck);
      body.box(x,.985+rise,z,.49,.11,.45,fabric);
      body.box(x,1.295+rise,z-.238,.48,.59,.095,vinyl);
      body.box(x,1.32+rise,z-.188,.435,.51,.05,fabric);
      body.box(x,1.655+rise,z-.235,.305,.17,.09,vinyl);
      for(const dx of [-.16,.16])body.rod(vec(x+dx,.705,z-.23),vec(x+dx,.93+rise,z+.19),.021,.021,metal);
    };
    seat(pilotSeat.hip.z,.10);
    seat(.17);seat(-.97);
    // Short pedals just ahead of the pilot, braced from the floor.
    for(const foot of [pilotSeat.leftFoot,pilotSeat.rightFoot]){
      const px=side*foot.x;
      body.rod(vec(px,.7,foot.z+.11),vec(px,foot.y,foot.z),.021,.02,metal);
      body.box(px,foot.y-.018,foot.z,.136,.036,.091,rubber);
    }
    const grip=pilotSeat.rightHand.clone();grip.x*=side;
    body.rod(vec(grip.x,.7,1.96),vec(grip.x,1.2,2.02),.022,.019,metal);
    body.rod(vec(grip.x,1.2,2.02),grip,.024,.027,rubber);
    body.box(grip.x,grip.y+.023,grip.z,.061,.042,.062,frame);
    body.box(grip.x,grip.y+.048,grip.z,.022,.011,.022,red);
    const lever=pilotSeat.leftHand.clone();lever.x*=side;
    body.rod(vec(lever.x,.89,1.32),lever,.025,.023,metal);
    body.rod(lever.clone().add(vec(0,-.065,-.085)),lever.clone().add(vec(0,.017,.022)),.027,.027,rubber);
    // Cylindrical bezels, recessed dark faces and individual pale pointers.
    body.box(x,1.33,2.423,.70,.39,.153,instruments);
    body.box(x,1.548,2.415,.73,.05,.195,rubber);
    for(let i=0;i<4;i++)for(let j=0;j<2;j++){
      const cx=x+(i-1.5)*.157,cy=1.255+j*.155;
      body.rod(vec(cx,cy,2.349),vec(cx,cy,2.334),.066,.066,metal,14);
      body.rod(vec(cx,cy,2.334),vec(cx,cy,2.326),.057,.057,rubber,14);
      const phase=1.84*i+.75*j;
      body.rod(vec(cx,cy,2.324),vec(cx+Math.sin(phase)*.046,cy+Math.cos(phase)*.046,2.324),.005,.003,cream,5);
    }
  }
  body.box(0,1.04,2.13,.21,.69,.68,deck);
  for(let i=0;i<5;i++)body.box(0,1.394,1.91+i*.102,.144,.018,.058,i===1?red:instruments);
  return pilotSeat;
}

export function makeMi2() {
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.69,metalness:.13,side:T.DoubleSide});
  const root=new T.Group();root.name='Mi-2 utility helicopter';
  const body=builder(),panes=builder();
  cabinSkin(body,panes);
  const pilotSeat=cabinInterior(body);
  function panel(side:number,z1:number,z2:number,low:number,high:number,col:number,offset:number) {
    const edge=(z:number,t:number)=>point(hull,z,side>0?t:Math.PI-t,offset);
    const cuts=[z1,...hull.map(st=>st[0]).filter(z=>z>z1&&z<z2),z2];
    for(let i=1;i<cuts.length;i++)for(let j=0;j<4;j++){
      const a=low+(high-low)*j/4,b=low+(high-low)*(j+1)/4;
      body.quad(edge(cuts[i-1],a),edge(cuts[i-1],b),edge(cuts[i],b),edge(cuts[i],a),col);
    }
  }
  // The cabin and turbines form two distinct volumes. The taller front
  // housing blends into the roof aft of the mast.
  body.loft([[-2.03,.08,2.38,2.43],[-1.75,.50,2.35,2.69],[-1.37,.73,2.42,2.99],
    [-.95,.86,2.44,3.21],[-.41,.94,2.44,3.36],[.43,.97,2.46,3.44],[1.11,.94,2.46,3.43],
    [1.55,.85,2.48,3.39],[1.81,.70,2.5,3.23],[1.96,.42,2.51,2.95],[2.0,.045,2.58,2.65]],paint,28);
  for(const side of [-1,1]){
    panel(side,-2.85,2.94,-.4,-.245,cream,.014);
    body.rod(vec(side*.61,1.55,3.13),vec(side*.26,1.735,3.11),.013,.012,metal,8);
    body.rod(vec(side*.10,1.706,3.138),vec(side*.69,1.725,3.026),.016,.014,frame,8);
    body.rod(vec(side*.32,.744,3.42),vec(side*.32,.706,3.50),.086,.079,frame,16);
    body.rod(vec(side*.32,.706,3.50),vec(side*.32,.70,3.512),.064,.064,0xf4edcd,16);
    panel(side,.946,.967,-1.03,.92,frame,.023);
    panel(side,1.10,1.34,-.16,-.103,metal,.039);
    panel(side,-2.21,-2.19,-.77,.76,frame,.022);
    const x=side*.58;
    body.rod(vec(x,2.92,1.34),vec(x,2.93,1.99),.31,.232,paint,24);
    body.rod(vec(x,2.93,1.99),vec(x,2.93,2.03),.206,.197,metal,24);
    body.rod(vec(x,2.93,2.03),vec(x,2.93,2.04),.163,.163,frame,20);
    for(let slot=0;slot<4;slot++)body.rod(vec(side*(.035+slot*.064),3.33,1.68),
      vec(side*(.035+slot*.064),3.04,1.94),.020,.020,frame,6);
    for(const y of [2.80,3.12]){
      body.rod(vec(side*.73,y,1.03),vec(side*1.04,y+.025,.79),.152,.144,metal,16);
      body.rod(vec(side*1.04,y+.025,.79),vec(side*1.055,y+.026,.78),.118,.119,frame,16);
    }
    // Outboard cylindrical auxiliary tanks and braced tricycle main gear.
    const tank:Station[]=[[-1.87,.025,1.02,1.07],[-1.83,.145,.9,1.19],[-1.74,.25,.795,1.295],
      [-1.59,.30,.745,1.345],[.08,.30,.745,1.345],[.23,.257,.79,1.30],[.34,.15,.895,1.195],[.38,.025,1.02,1.07]];
    for(const st of tank)st[0]+=.15;
    const aux=builder();aux.loft(tank,cream,20);
    const tankMesh=aux.mesh('tank',mat);
    const tankG=tankMesh.geometry.translate(side*1.27,0,0);
    // Preserve the tank finish; let the static hull share its draw call.
    body.geometry(tankG,cream);
    for(const z of [-1.31,-.09]){
      body.rod(vec(side*1.27,1.045,z),vec(side*1.27,1.045,z+.049),.309,.309,metal,24);
    }
    body.rod(vec(side*.83,.6,1.82),vec(side*1.31,.39,1.82),.024,.024,metal);
    body.rod(vec(side*1.31,.39,1.82),vec(side*1.31,.39,.48),.027,.027,metal);
    body.rod(vec(side*.83,.6,.48),vec(side*1.31,.39,.48),.024,.024,metal);
    const hub=vec(side*1.54,.30,-.67);
    body.rod(vec(side*.77,1.21,-.25),hub,.065,.06,metal);
    body.rod(vec(side*.91,.76,-1.42),hub,.051,.045,metal);
    body.rod(hub.clone().add(vec(-.095,0,0)),hub.clone().add(vec(.095,0,0)),.30,.30,rubber,18);
    body.rod(hub.clone().add(vec(side*.096,0,0)),hub.clone().add(vec(side*.103,0,0)),.15,.15,metal,14);
    const nose=vec(side*.105,.2,2.30);
    body.rod(nose.clone().add(vec(-.06,0,0)),nose.clone().add(vec(.06,0,0)),.2,.2,rubber,16);
  }
  body.rod(vec(0,.75,2.1),vec(0,.2,2.30),.075,.055,metal);
  body.loft([[-6.87,.115,2.10,2.38],[-6.44,.17,2.025,2.39],[-4.5,.30,1.83,2.46],
    [-2.72,.51,1.56,2.54],[-1.92,.67,1.49,2.56]],cream,20);
  body.rod(vec(0,2.37,-6.80),vec(0,2.50,-2.26),.048,.097,paint);
  // One narrow, closed, inclined tail-rotor pylon in the boom centreline.
  body.rod(vec(0,2.24,-6.74),vec(0,3.49,-8.03),.151,.113,paint,16);
  body.rod(vec(-.28,3.49,-8.03),vec(.115,3.49,-8.03),.16,.16,metal,18);
  for(const side of [-1,1]){
    body.quad(vec(0,2.21,-5.66),vec(side*1.43,2.22,-5.88),vec(side*1.43,2.19,-6.25),vec(0,2.18,-6.28),paint);
    body.rod(vec(0,2.21,-5.66),vec(side*1.43,2.22,-5.88),.037,.017,metal);
  }
  body.rod(vec(0,2.03,-6.13),vec(0,1.35,-6.71),.022,.018,metal);
  body.rod(vec(0,1.35,-6.71),vec(0,1.31,-7.0),.018,.015,metal);
  body.rod(vec(0,1.35,-6.71),vec(0,2.17,-6.65),.017,.015,metal);
  body.rod(vec(0,2.69,-.42),vec(0,3.30,-.42),.45,.21,cream,16);
  body.rod(vec(0,3.26,-.42),vec(0,mi2.hubHeight,-.42),.11,.08,metal);
  const shell=body.mesh('Mi-2 airframe',mat);
  const main=builder();
  for(let i=0;i<3;i++){
    const t=i*Math.PI*2/3,radial=(r:number,y:number,chord:number)=>vec(Math.sin(t)*r+Math.cos(t)*chord,y,Math.cos(t)*r-Math.sin(t)*chord);
    main.rod(radial(.12,-.18,-.03),radial(.46,.014,.08),.026,.022,metal,8);
    main.rod(radial(.02,0,0),radial(.77,0,0),.095,.065,metal,8);
    for(const [from,to,col] of [[.69,6.92,frame],[6.92,7.28,paint]]){
      main.quad(radial(from,0,-.16),radial(to,-.055,-.18),radial(to,-.048,.17),radial(from,.014,.20),col);
    }
  }
  const rotor=main.mesh('Mi-2 three-blade main rotor',mat);rotor.position.set(0,mi2.hubHeight,-.42);
  const aft=builder();
  for(const sign of [-1,1]){
    aft.quad(vec(0,0,-.07),vec(0,sign*1.14,-.095),vec(0,sign*1.14,.095),vec(0,0,.09),frame);
    aft.box(0,sign*1.24,0,.035,.2,.18,red);
  }
  const tail=aft.mesh('Mi-2 two-blade tail rotor',mat);tail.position.set(-.30,3.49,-8.03);
  const glazing=new T.MeshStandardMaterial({vertexColors:true,transparent:true,opacity:.29,
    depthWrite:false,roughness:.23,metalness:.07,side:T.DoubleSide});
  glazing.forceSinglePass=true;
  const windows=panes.mesh('Mi-2 transparent cabin glazing',glazing);
  root.add(shell,rotor,tail,windows);
  const update=(s:AircraftState,dt:number)=>{
    root.rotation.set(s.pitch,s.yaw,s.roll,'YXZ');
    root.position.set(0,-cabinPivot,0).applyQuaternion(root.quaternion);
    root.position.x+=s.x;root.position.y+=s.y+cabinPivot;root.position.z+=s.z;
    rotor.rotation.y=(rotor.rotation.y+dt*s.rpm*25.5)%(Math.PI*2);
    tail.rotation.x=(tail.rotation.x+dt*s.rpm*113.5)%(Math.PI*2);
  };
  return {root,update,pilotSeat};
}
