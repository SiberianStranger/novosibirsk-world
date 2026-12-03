import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mi2, type AircraftState } from '../simulation/aircraft';

// Original metric mesh. Longitudinal coordinates run aft to nose along local +Z.
// Each station records z, half-width, floor and roof. The bulbous glazing and
// high-set tapered boom share the same loft as the painted sheet metal.
type Station = [number,number,number,number];
const hull: Station[] = [
  [-3.35,.24,1.58,2.18],[-2.75,.58,1.03,2.36],[-2.05,.99,.66,2.57],
  [-1.32,1.15,.53,2.68],[-.2,1.2,.48,2.72],[1.12,1.17,.48,2.74],
  [1.94,1.1,.52,2.61],[2.52,1.01,.60,2.37],[3.04,.85,.72,2.04],
  [3.46,.58,.86,1.65],[3.70,.30,1.02,1.48],[3.75,.035,1.18,1.30],
];
const paint = 0xe9b341, cream = 0xf6e8ce, blue = 0x245779, glass = 0x345364,
  frame = 0x293b43, metal = 0x788489, rubber = 0x353838, red = 0xb74638;
const vec = (x:number,y:number,z:number) => new T.Vector3(x,y,z);
/** Keep a walking orbit out of the parked cabin and tail boom. The line
 * starts at the walker's clear eye target, including directly beside a door. */
export function shortenParkedMi2Orbit(eye:T.Vector3,target:T.Vector3,s:AircraftState) {
  if (!s.grounded || s.occupied || Math.hypot(s.x-target.x,s.z-target.z)>24) return;
  const dx=eye.x-target.x,dy=eye.y-target.y,dz=eye.z-target.z;
  const length=Math.hypot(dx,dy,dz),cs=Math.cos(s.yaw),sn=Math.sin(s.yaw);
  if (length<.4) return;
  const steps=Math.ceil(length/.2);
  for(let i=1;i<=steps;i++) {
    const f=i/steps,x=target.x+dx*f-s.x,y=target.y+dy*f-s.y,z=target.z+dz*f-s.z;
    const lateral=x*cs-z*sn,along=x*sn+z*cs;
    const cabin=along>-2.7 && along<3.8 && Math.abs(lateral)<1.30 && y>.42 && y<3.46;
    const boom=along>=-8.25 && along<=-2.7 && Math.abs(lateral)<.46 && y>1.72 && y<2.72;
    if (cabin || boom) {
      const safe=(i-1)/steps;
      eye.set(target.x+dx*safe,target.y+dy*safe,target.z+dz*safe);
      return;
    }
  }
}
function point(stations:Station[],z:number,t:number, offset=0) {
  let i=1;
  while (i<stations.length-1 && stations[i][0]<z) i++;
  const [a,b]=[stations[i-1],stations[i]], f=T.MathUtils.clamp((z-a[0])/(b[0]-a[0]),0,1);
  const w=T.MathUtils.lerp(a[1],b[1],f), low=T.MathUtils.lerp(a[2],b[2],f), high=T.MathUtils.lerp(a[3],b[3],f);
  const co=Math.cos(t),si=Math.sin(t);
  return vec((w+offset)*Math.sign(co)*Math.abs(co)**.78,(high+low)/2+
    ((high-low)/2+offset)*Math.sign(si)*Math.abs(si)**.78,z);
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
  return { geometry,box,quad,rod,loft,mesh };
}

export function makeMi2() {
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.69,metalness:.13,side:T.DoubleSide});
  const root=new T.Group();root.name='Mi-2 utility helicopter';
  const body=builder();body.loft(hull,paint,24);
  function panel(side:number,z1:number,z2:number,low:number,high:number,col:number,offset:number) {
    const edge=(z:number,t:number)=>point(hull,z,side>0?t:Math.PI-t,offset);
    const cuts=[z1,...hull.map(st=>st[0]).filter(z=>z>z1&&z<z2),z2];
    for(let i=1;i<cuts.length;i++)for(let j=0;j<4;j++){
      const a=low+(high-low)*j/4,b=low+(high-low)*(j+1)/4;
      body.quad(edge(cuts[i-1],a),edge(cuts[i-1],b),edge(cuts[i],b),edge(cuts[i],a),col);
    }
  }
  body.loft([[-1.75,.33,2.40,2.57],[-1.30,.72,2.42,3.02],[-.57,.87,2.54,3.37],
    [.5,.90,2.58,3.41],[1.28,.80,2.55,3.35],[1.78,.61,2.50,3.09],[1.91,.35,2.50,2.84]],paint,18);
  for(const side of [-1,1]){
    panel(side,-2.65,3.59,-.29,-.13,cream,.014);
    // Side cabin windows, cockpit door and the split wraparound windshield.
    for(const [a,b,lo,hi] of [[-1.82,-.95,.06,.72],[-.82,.06,.06,.76],[.22,1.2,.04,.81],
      [1.34,2.06,.01,.91],[2.13,3.49,.01,1.50]]){
      panel(side,a,b,lo,hi,frame,.025);
      panel(side,a+.035,b-.04,lo+.045,hi-.055,glass,.032);
    }
    // Narrow door reveal and external handle below the pilot window.
    panel(side,1.26,1.28,-.92,.86,frame,.023);
    panel(side,1.36,1.58,-.12,-.065,metal,.038);
    panel(side,2.48,3.40,-.67,-.10,frame,.029);
    panel(side,2.53,3.37,-.62,-.15,glass,.036);
    const x=side*.5;
    body.rod(vec(x,2.78,-.59),vec(x,2.97,1.30),.46,.4,cream,18);
    body.rod(vec(x,2.97,1.30),vec(x,2.98,1.35),.315,.285,frame,16);
    body.rod(vec(side*.67,2.87,1.25),vec(side*.67,2.89,1.85),.22,.20,paint,16);
    body.rod(vec(side*.67,2.89,1.85),vec(side*.67,2.89,1.86),.145,.145,frame,14);
    for(let slot=0;slot<4;slot++) body.rod(vec(side*(.07+slot*.085),3.21,1.53),
      vec(side*(.07+slot*.085),3.05,1.71),.016,.016,frame,5);
    body.rod(vec(x,2.85,-.53),vec(side*.84,2.84,-1.12),.2,.20,metal,12);
    body.rod(vec(side*.84,2.84,-1.12),vec(side*.86,2.84,-1.15),.175,.175,frame,12);
    // Outboard cylindrical auxiliary tanks and braced tricycle main gear.
    const tank:Station[]=[[-1.87,.045,.99,1.07],[-1.62,.28,.76,1.33],[.05,.30,.74,1.35],[.38,.05,.99,1.10]];
    for(const st of tank)st[0]+=.15;
    const aux=builder();aux.loft(tank,blue,12);
    const tankMesh=aux.mesh('tank',mat);
    const tankG=tankMesh.geometry.translate(side*1.27,0,0);
    // Preserve the tank finish; let the static hull share its draw call.
    body.geometry(tankG,blue);
    const hub=vec(side*1.54,.30,-.67);
    body.rod(vec(side*.77,1.21,-.25),hub,.065,.06,metal);
    body.rod(vec(side*.91,.76,-1.42),hub,.051,.045,metal);
    body.rod(hub.clone().add(vec(-.095,0,0)),hub.clone().add(vec(.095,0,0)),.30,.30,rubber,18);
    body.rod(hub.clone().add(vec(side*.096,0,0)),hub.clone().add(vec(side*.103,0,0)),.15,.15,metal,14);
    const nose=vec(side*.105,.2,2.30);
    body.rod(nose.clone().add(vec(-.06,0,0)),nose.clone().add(vec(.06,0,0)),.2,.2,rubber,16);
  }
  body.rod(vec(0,.75,2.1),vec(0,.2,2.30),.075,.055,metal);
  body.loft([[-7.97,.13,2.31,2.62],[-6.8,.23,2.05,2.60],[-4.5,.38,1.76,2.53],[-2.2,.56,1.47,2.54]],cream,14);
  // Swept tail fin carries the two-bladed rotor above the tapered boom.
  for(const side of [-1,1]){
    body.quad(vec(side*.12,2.34,-6.95),vec(side*.08,3.82,-7.66),vec(side*.07,3.85,-8.19),vec(side*.12,2.32,-7.52),blue);
    body.quad(vec(side*.08,3.64,-7.56),vec(side*.08,3.82,-7.66),vec(side*.071,3.85,-8.19),vec(side*.078,3.66,-8.15),red);
    body.quad(vec(0,2.28,-5.83),vec(side*1.55,2.28,-6.02),vec(side*1.55,2.25,-6.48),vec(0,2.24,-6.42),blue);
  }
  body.rod(vec(0,1.81,-6.6),vec(0,1.35,-7.80),.035,.032,metal);
  body.rod(vec(0,1.35,-7.80),vec(0,2.31,-7.83),.035,.035,metal);
  body.rod(vec(0,2.69,-.42),vec(0,3.30,-.42),.45,.21,cream,16);
  body.rod(vec(0,3.26,-.42),vec(0,mi2.hubHeight,-.42),.11,.08,metal);
  const shell=body.mesh('Mi-2 airframe',mat);
  const main=builder();
  for(let i=0;i<3;i++){
    const t=i*Math.PI*2/3,radial=(r:number,y:number,chord:number)=>vec(Math.sin(t)*r+Math.cos(t)*chord,y,Math.cos(t)*r-Math.sin(t)*chord);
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
  const tail=aft.mesh('Mi-2 two-blade tail rotor',mat);tail.position.set(-.20,3.55,-7.83);
  root.add(shell,rotor,tail);
  const update=(s:AircraftState,dt:number)=>{
    root.position.set(s.x,s.y,s.z); root.rotation.set(s.pitch,s.yaw,s.roll,'YXZ');
    rotor.rotation.y=(rotor.rotation.y+dt*s.rpm*25.5)%(Math.PI*2);
    tail.rotation.x=(tail.rotation.x+dt*s.rpm*113.5)%(Math.PI*2);
  };
  return {root,update};
}
