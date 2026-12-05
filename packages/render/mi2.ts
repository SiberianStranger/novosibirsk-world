import * as T from 'three';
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
const paint = 0x276593, cream = 0xe5e9e6, blue = 0xabb9c2, glass = 0x2a4659,
  frame = 0x222e37, metal = 0x788489, rubber = 0x262b31, red = 0xb74638;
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
  const body=builder();body.loft(hull,paint,40);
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
  // Rounded corners follow each loft station instead of intersecting the skin.
  function window(side:number,z0:number,z1:number,t0:number,t1:number,taper=0) {
    for(const [inset,offset,col] of [[0,.024,frame],[.043,.034,glass]]) {
      const p=(u:number,v:number)=>{
        const corner=.12*(1-Math.sqrt(Math.max(0,1-Math.max(0,Math.abs(2*v-1)*3-2)**2)));
        const z=T.MathUtils.lerp(z0+inset+corner,z1-inset-corner-taper*v,u);
        const t=T.MathUtils.lerp(t0+inset,t1-inset,v);
        return point(hull,z,side>0?t:Math.PI-t,offset);
      };
      for(let i=0;i<8;i++)for(let j=0;j<12;j++)
        body.quad(p(i/8,j/12),p((i+1)/8,j/12),p((i+1)/8,(j+1)/12),p(i/8,(j+1)/12),col);
    }
  }
  for(const side of [-1,1]){
    panel(side,-2.85,3.55,-.4,-.245,cream,.014);
    window(side,-2.10,-.97,.04,.66);
    window(side,-.80,-.08,.04,.72);
    window(side,.11,.86,.04,.73);
    window(side,1.05,2.50,-.045,.82,.48);
    // Split windscreen follows the sloping brow. A painted shelf separates
    // the windscreen from the two low cheek panes on the round nose.
    for(const [trim,offset,col] of [[0,.03,frame],[.042,.043,glass]]) {
      const screen=(u:number,v:number)=>{
        // Follow the exact superellipse up to the centre mullion. At each
        // lateral angle solve for the nose station at the desired height.
        const zSide=2.61-.44*v+trim;
        const height=T.MathUtils.lerp(1.57+trim,2.43-trim,v)+.055*u;
        let minAngle=0,maxAngle=Math.PI/2;
        for(let k=0;k<12;k++){
          const mid=(minAngle+maxAngle)/2;
          if(point(hull,zSide,mid).y<height)minAngle=mid;else maxAngle=mid;
        }
        const t=T.MathUtils.lerp(maxAngle,1.561-trim*.45,u);
        let lo=2.13,hi=3.28;
        for(let k=0;k<13;k++){
          const mid=(lo+hi)/2;
          if(point(hull,mid,t).y>height)lo=mid;else hi=mid;
        }
        const z=hi;
        const q=point(hull,z,side>0?t:Math.PI-t,offset);
        return q;
      };
      for(let i=0;i<20;i++)for(let j=0;j<9;j++)
        body.quad(screen(i/20,j/9),screen((i+1)/20,j/9),screen((i+1)/20,(j+1)/9),screen(i/20,(j+1)/9),col);
    }
    window(side,2.95,3.645,-.55,.37,.035);
    body.rod(vec(side*.61,1.55,3.13),vec(side*.26,1.83,3.039),.013,.012,metal,8);
    body.rod(vec(side*.10,1.789,3.080),vec(side*.69,1.82,2.973),.016,.014,frame,8);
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
  root.add(shell,rotor,tail);
  const update=(s:AircraftState,dt:number)=>{
    root.rotation.set(s.pitch,s.yaw,s.roll,'YXZ');
    root.position.set(0,-cabinPivot,0).applyQuaternion(root.quaternion);
    root.position.x+=s.x;root.position.y+=s.y+cabinPivot;root.position.z+=s.z;
    rotor.rotation.y=(rotor.rotation.y+dt*s.rpm*25.5)%(Math.PI*2);
    tail.rotation.x=(tail.rotation.x+dt*s.rpm*113.5)%(Math.PI*2);
  };
  return {root,update};
}
