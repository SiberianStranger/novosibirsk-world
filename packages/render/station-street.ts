import type { StreetLamp } from './weather/night-lights';
import * as T from 'three';
import type { Point, Square, StreetMap, Way } from '../world/area';
import { insideSurface } from '../world/area';
import { stationCourtDimensions, stationCourtQuads, stationCourtRailLines, stationParkingIds,
  stationPlazaRailLines, stationRampInnerRail, stationWorld, suburbanStationLayout, vokzalRoadLanes, type StationVector } from '../world/station-corridor';
import { streetLevels } from '../world/street-levels';
import { railwayProject } from './station-railway';
import { facadeProject, StationLettering, StationMesh, wallRect, type FaceProject } from './station-mesh';

const iron = 0x4b5558, galvanized = 0x858b88, granite = 0x777975, mint = 0x73bcb1;
const white = 0xd0cec1, copper = 0x7c5847;
type Location = [number,number];

function rod(mesh: StationMesh,a: StationVector,b: StationVector,radius: number,color: number,sides=6) {
  const axis = new T.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
  if(axis.lengthSq()<1e-8)return;
  axis.normalize();
  const x=new T.Vector3().crossVectors(axis,Math.abs(axis.y)>.94?new T.Vector3(1,0,0):new T.Vector3(0,1,0)).normalize();
  const z=new T.Vector3().crossVectors(axis,x);
  const point=(q:StationVector,n:number): StationVector=>{
    const angle=n*2*Math.PI/sides,u=Math.cos(angle)*radius,v=Math.sin(angle)*radius;
    return [q[0]+x.x*u+z.x*v,q[1]+x.y*u+z.y*v,q[2]+x.z*u+z.z*v];
  };
  for(let i=0;i<sides;i++)mesh.face([point(a,i),point(a,i+1),point(b,i+1),point(b,i)],color);
}

function tape(mesh: StationMesh,p: FaceProject,x0: number,x1: number,l0: number,l1: number,y: number,color = white) {
  mesh.face([p(x0,y,l0),p(x1,y,l0),p(x1,y,l1),p(x0,y,l1)],color);
}

function lanePaint(mesh: StationMesh, way: Way, lanes: number) {
  for (let i=1;i<way.points.length;i++) {
    const a=way.points[i-1],b=way.points[i], length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(length<4.4)continue;
    const p=facadeProject(a,b), edge=way.width/2, pitch=(way.width-3.4)/lanes;
    const y=streetLevels.road+.017;
    for (const offset of [-.14,.14]) tape(mesh,p,1.25,length-1.25,offset-.053,offset+.053,y);
    for (const side of [-1,1]) {
      for (let lane=1;lane<lanes/2;lane++) {
        const offset=side*lane*pitch;
        for(let t=1.4;t<length-2.8;t+=9.6) tape(mesh,p,t,Math.min(t+3.12,length-1.4),offset-.057,offset+.057,y);
      }
      tape(mesh,p,1.8,length-1.8,side*(edge-.66)-.046,side*(edge-.66)+.046,y,0xbeafa0);
    }
  }
}

function fence(mesh: StationMesh,p: FaceProject,a: number,b: number,v: number,y: number,
  style: 'cross'|'pickets'|'ornate',color=galvanized) {
  const top=y+.87, n=Math.max(1,Math.round((b-a)/(style==='cross'?2.45:2.9)));
  for(let i=0;i<=n;i++){
    const u=a+(b-a)*i/n;
    mesh.box(p,u,y+.45,v,.09,.93,.105,color);
    if(!i)continue;
    const last=a+(b-a)*(i-1)/n;
    rod(mesh,p(last,top,v),p(u,top,v),.026,color,4);
    if(style==='cross'){
      rod(mesh,p(last,y+.11,v),p(u,top-.09,v),.017,color,4);
      rod(mesh,p(last,top-.09,v),p(u,y+.11,v),.017,color,4);
    }else{
      rod(mesh,p(last,y+.18,v),p(u,y+.18,v),.022,color,4);
      for(let k=1;k<=10;k++) {
        const t=last+(u-last)*k/11;
        rod(mesh,p(t,y+.18,v),p(t,top,v),style==='ornate'?.032:.017,color,4);
        if(style==='ornate' && k%2===0) {
          const half=(u-last)/11;
          rod(mesh,p(t,top-.15,v),p(t+half,y+.44,v),.018,color,4);
          rod(mesh,p(t+half,y+.44,v),p(t,y+.27,v),.018,color,4);
        }
      }
    }
  }
}

function lamp(mesh: StationMesh,p: FaceProject,u: number,v: number,y: number,ornate = false,paired = false,addLamp?: (source: StreetLamp) => void) {
  const h=ornate?3.6:8.4;
  mesh.box(p,u,y+.18,v,ornate?.46:.31,.36,ornate?.46:.31,ornate?granite:0x8b8b80);
  rod(mesh,p(u,y+.32,v),p(u,y+h,v),ornate?.092:.073,ornate?iron:0x707975,8);
  for(const side of paired || ornate ? [-1,1] : [1]){
    const path=ornate?[[0,h-.66],[.35,h-.72],[.56,h-.55],[.67,h-.27]]:[[0,h-1.52],[.24,h-.83],[.82,h-.37],[1.48,h-.18],[1.9,h-.15]];
    for(let j=1;j<path.length;j++){
      rod(mesh,p(u,y+path[j-1][1],v+side*path[j-1][0]),p(u,y+path[j][1],v+side*path[j][0]),ornate?.043:.038,iron);
    }
    if(ornate){
      globe(mesh,p,u,y+h-.08,v+side*.67,.19);
      addLamp?.({ position:p(u,y+h-.27,v+side*.67) });
      globe(mesh,p,u,y+h+.19,v,.22);
    }else{
      mesh.box(p,u,y+h-.13,v+side*1.86,.25,.15,.63,0x4d5958);
      mesh.box(p,u,y+h-.19,v+side*1.89,.15,.04,.38,0xcecec0);
      addLamp?.({ position:p(u,y+h-.25,v+side*1.89) });
    }
  }
}

function globe(mesh: StationMesh,p: FaceProject,u: number,y: number,v: number,radius: number){
  const circle = (h: number,r: number,i: number)=>{
    const angle=i*Math.PI/4; return p(u+Math.cos(angle)*r,y+h,v+Math.sin(angle)*r);
  };
  for(let i=0;i<8;i++){
    mesh.face([circle(0,radius,i),circle(0,radius,i+1),p(u,y+radius,v)],0xe4e1cd);
    mesh.face([circle(0,radius,i+1),circle(0,radius,i),p(u,y-radius,v)],0xdcd7c8);
  }
}

function spruce(mesh: StationMesh,p: FaceProject,u: number,v: number,y: number,h: number,variant: number) {
  rod(mesh,p(u,y,v),p(u,y+h*.94,v),.11,0x594f42,6);
  const shades=[0x526f6c,0x405f5d,0x65847d,0x3d625d,0x557875];
  for(let i=0;i<10;i++){
    const t=i/10, level=y+h*(.16+.08*i), size=h*.263*(1-t)*(.9+(i%3)*.043);
    const twigs=7+(i%2);
    for(let j=0;j<twigs;j++){
      const turn=(j/twigs+i*.192+variant*.074)*Math.PI*2;
      const tip=(l: number, n: number, rise: number)=>p(u+(Math.cos(turn)*l+Math.sin(turn)*n)*size,
        level+rise*size,v+(Math.sin(turn)*l-Math.cos(turn)*n)*size);
      const shade=shades[(variant+i+j)%shades.length];
      mesh.face([tip(.05,0,.35),tip(.58,-.18,.05),tip(1.12,0,.08),tip(.58,.18,.05)],shade);
      mesh.face([tip(.26,0,.31),tip(.78,-.26,-.024),tip(1.12,0,.08)],shades[(variant+i+j+1)%shades.length]);
      mesh.face([tip(.26,0,.31),tip(1.12,0,.08),tip(.78,.26,-.024)],shade);
      mesh.face([tip(.12,0,.11),tip(.62,-.34,-.1),tip(.83,-.14,.025)],shade);
      mesh.face([tip(.12,0,.11),tip(.83,.14,.025),tip(.62,.34,-.1)],shade);
    }
  }
}

function bench(mesh: StationMesh,p: FaceProject,u: number,v: number,y: number) {
  for(const side of [-.72,.72]) {
    mesh.box(p,u+side,y+.21,v,.16,.42,.46,0x626562);
    mesh.box(p,u+side,y+.66,v-.16,.09,.52,.07,iron);
  }
  for(let i=-1;i<=1;i++) mesh.box(p,u,y+.45,v+i*.139,1.81,.074,.126,0x8e6c56);
  for(const h of [.68,.86]) mesh.box(p,u,y+h,v-.192,1.81,.122,.071,0x896752);
}

function sign(mesh: StationMesh,letters: StationLettering,p: FaceProject,u: number,v: number,y: number,text: string,blue: boolean) {
  const frame = (x: number,h: number,z: number) => p(x,h,v+z) as StationVector;
  rod(mesh,frame(u,y,0),frame(u,y+2.97,0),.045,galvanized);
  mesh.box(frame,u,y+2.73,0,.64,.64,.065,blue?0x2e6295:0xbed07d);
  if (blue) letters.place(text,'#ffffff',frame,u,y+2.73,.36,.62,.039);
  else {
    wallRect(mesh,frame,u-.27,y+2.46,u+.27,y+3.0,.04,0x356995);
    mesh.face([frame(u-.225,y+2.52,.047),frame(u+.225,y+2.52,.047),frame(u,y+2.95,.047)],0xf0f0e4);
    globe(mesh,frame,u,y+2.8,.055,.031);
    rod(mesh,frame(u,y+2.76,.055),frame(u-.022,y+2.62,.055),.034,iron,4);
    rod(mesh,frame(u-.022,y+2.66,.055),frame(u+.101,y+2.59,.055),.019,iron,4);
    rod(mesh,frame(u-.018,y+2.66,.055),frame(u-.12,y+2.574,.055),.018,iron,4);
  }
}

function advertisement(mesh: StationMesh,letters: StationLettering,p: FaceProject,u: number,v: number,y: number,
  wide: boolean,caption: string) {
  const h=wide?4.6:1.46, w=wide?5.8:1.32, depth=wide?.26:.14;
  const f: FaceProject=(x,level,z)=>p(x,level,v+z);
  mesh.box(f,u,y+h,0,w,wide?2.64:1.78,depth,0x444b4c);
  mesh.box(f,u,y+h*.40,0,wide?.24:.23,h*.8,.26,0x565e60);
  wallRect(mesh,f,u-w*.48,y+h-(wide?1.21:.79),u+w*.48,y+h+(wide?1.21:.79),depth*.56,wide?0x425b76:0x6a5867);
  wallRect(mesh,f,u-w*.45,y+h-.42,u+w*.12,y+h+.28,depth*.64,wide?0x8fb9a9:0xc4a69c);
  letters.place(caption,'#f3ead7',f,u,y+h+.48,w*.85,wide?.76:.48,depth*.75);
}

function stationCourtyard(root: T.Group,map: StreetMap,green: StationMesh,pavingTexture: T.Texture, addLamp?: (source: StreetLamp) => void) {
  const ground=new StationMesh(),walls=new StationMesh(),rails=new StationMesh();
  for (const {kind,points} of stationCourtQuads()) {
    if(kind==='suburban') continue;
    if(kind==='paving') ground.face(points,0xa5a29b);
    else walls.face(points,kind==='riser'?0x85827e:0x656963,
      [[0,0],[.25,0],[.25,1],[0,1]]);
  }
  for (const {u,v0,v1,y} of stationCourtRailLines) {
    const p: FaceProject=(v,h,n)=>railwayProject(u+n,h,v);
    fence(rails,p,v0,v1,0,y,'pickets',0x6d787c);
    for(let v=v0+1;v<v1;v+=8.8) {
      rails.box(p,v,y+.37,0,.83,.74,.83,mint);
      rails.box(p,v,y+.72,0,1,.17,.97,0x8dcfc7);
      if(v<29)lamp(rails,p,v,0,y+.78,true,false,addLamp);
      else globe(rails,p,v,y+.99,0,.17);
    }
  }
  for(const {u0,u1,v,y} of stationPlazaRailLines) {
    fence(rails,railwayProject,u0,u1,v,y,'pickets',0x6d787c);
    for(let u=u0;u<=u1;u+=Math.min(9.2,(u1-u0)/3)) {
      rails.box(railwayProject,u,y+.36,v,.81,.72,.71,mint);
      rails.box(railwayProject,u,y+.74,v,.95,.13,.9,0x8ac9c0);
      globe(rails,railwayProject,u,y+.872,v,.145);
    }
  }
  const d=stationCourtDimensions;
  const ramp=stationRampInnerRail;
  for (const u of ramp.lines) {
    rod(rails,railwayProject(u,ramp.floorAt(ramp.v0)+.91,ramp.v0),railwayProject(u,ramp.floorAt(ramp.v1)+.91,ramp.v1),.036,galvanized);
    rod(rails,railwayProject(u,ramp.floorAt(ramp.v0)+.24,ramp.v0),railwayProject(u,ramp.floorAt(ramp.v1)+.24,ramp.v1),.026,galvanized);
    for(let i=0;i<=24;i++){
      const v=T.MathUtils.lerp(ramp.v0,ramp.v1,i/24), y=ramp.floorAt(v);
      rod(rails,railwayProject(u,y,v),railwayProject(u,y+.91,v),.028,galvanized);
    }
  }
  {
    const u=(d.left+d.right)/2;
    rod(rails,railwayProject(u,d.floor+.91,d.stairStart),railwayProject(u,d.top+.91,d.far),.032,galvanized);
    for(let i=0;i<7;i++){
      const s=i/6,v=d.stairStart+s*(d.far-d.stairStart), y=T.MathUtils.lerp(d.floor,d.top,s);
      rod(rails,railwayProject(u,y,v),railwayProject(u,y+.91,v),.027,galvanized);
    }
  }
  // Main Station pedestrian granite arch bridges (OSM way/45056112 & way/45056114, owner ref #12).
  for (const bridge of [
    { uOuter: -0.25, uInner: d.left, sign: 1 },
    { uOuter: 42.30, uInner: d.right, sign: -1 },
  ] as const) {
    const uMin = Math.min(bridge.uOuter, bridge.uInner), uMax = Math.max(bridge.uOuter, bridge.uInner);
    const deckY = d.top + 0.008;
    ground.face([
      railwayProject(uMin, deckY, 0.20), railwayProject(uMax, deckY, 0.20),
      railwayProject(uMax, deckY, 27.50), railwayProject(uMin, deckY, 27.50),
    ], 0x96938b, [[0, 0], [1.2, 0], [1.2, 6.8], [0, 6.8]]);
    rails.box(railwayProject, (uMin + uMax) / 2, d.top + 0.045, 0.32, uMax - uMin, 0.09, 0.24, 0x828078);
    rails.box(railwayProject, (uMin + uMax) / 2, d.top + 0.045, 27.38, uMax - uMin, 0.09, 0.24, 0x828078);
    // Outer railing, turquoise piers, and bridge-head twin-globe lanterns.
    const outerP: FaceProject = (v, h, n) => railwayProject(bridge.uOuter - bridge.sign * n, h, v);
    fence(rails, outerP, 0.25, 27.45, 0, d.top, 'ornate', 0x2c3234);
    for (const v of [0.65, 9.40, 18.30, 27.05]) {
      rails.box(outerP, v, d.top + 0.38, 0, 0.84, 0.76, 0.84, mint);
      rails.box(outerP, v, d.top + 0.76, 0, 1.00, 0.16, 0.98, 0x8dcfc7);
      if (v < 2 || v > 26) lamp(rails, outerP, v, 0, d.top + 0.82, true, true, addLamp);
      else globe(rails, outerP, v, d.top + 0.98, 0, 0.165);
    }
    // Court-facing sculpted segmental grey-granite arch fascia & abutment portals (ref #12).
    const innerP: FaceProject = (v, h, n) => railwayProject(bridge.uInner + bridge.sign * n, h, v);
    const rampY = (v: number) => v <= d.rampStart ? d.floor : Math.min(d.top, ramp.floorAt(v));
    rails.box(innerP, 13.85, d.top - 0.07, 0.06, 27.10, 0.20, 0.14, 0xa9a69e);
    for (const [pv0, pv1] of [[0.30, 5.40], [22.00, 27.20]] as const) {
      const vc = (pv0 + pv1) / 2, base = rampY(vc) + 0.04, h = Math.max(0.6, d.top - 0.16 - base);
      rails.box(innerP, vc, base + h / 2, 0.05, pv1 - pv0, h, 0.12, 0x7b7d78);
      if (h > 1.75) {
        wallRect(rails, innerP, vc - 0.92, base, vc + 0.92, base + Math.min(h - 0.42, 2.05), 0.122, 0x2c3133);
        rails.box(innerP, vc, base + Math.min(h - 0.34, 2.13), 0.09, 2.12, 0.18, 0.18, 0x9b9890);
      }
    }
    const archSegs = 8, av0 = 5.40, av1 = 22.00, springY = -2.18, crownY = -0.52;
    for (let i = 0; i < archSegs; i++) {
      const t0 = i / archSegs, t1 = (i + 1) / archSegs;
      const v0 = av0 + (av1 - av0) * t0, v1 = av0 + (av1 - av0) * t1;
      const u0 = t0 * 2 - 1, u1 = t1 * 2 - 1;
      const ay0 = crownY - (crownY - springY) * u0 * u0;
      const ay1 = crownY - (crownY - springY) * u1 * u1;
      const by0 = Math.min(ay0 - 0.06, rampY(v0) + 0.05), by1 = Math.min(ay1 - 0.06, rampY(v1) + 0.05);
      // Granite spandrel above arch ring.
      rails.face([innerP(v0, ay0, 0.055), innerP(v1, ay1, 0.055),
        innerP(v1, d.top - 0.16, 0.055), innerP(v0, d.top - 0.16, 0.055)], 0x878882);
      // Moulded granite voussoir ring.
      rails.face([innerP(v0, ay0 - 0.22, 0.095), innerP(v1, ay1 - 0.22, 0.095),
        innerP(v1, ay1 + 0.04, 0.095), innerP(v0, ay0 + 0.04, 0.095)], i === 3 || i === 4 ? 0xb4b1a8 : 0x9e9c94);
      // Shadowed under-arch recess above the ramp line.
      if (ay0 - 0.22 > by0 + 0.05 || ay1 - 0.22 > by1 + 0.05) {
        rails.face([innerP(v0, by0, 0.03), innerP(v1, by1, 0.03),
          innerP(v1, Math.max(by1 + 0.04, ay1 - 0.22), 0.03), innerP(v0, Math.max(by0 + 0.04, ay0 - 0.22), 0.03)], 0x33383a);
      }
    }
    rails.box(innerP, (av0 + av1) / 2, crownY - 0.04, 0.11, 0.72, 0.44, 0.20, 0xbab7ae);
  }
  // The lower court island leaves the centre axis and both ramps clear.
  for(const u of [12.6,27.6]) {
    rails.box(railwayProject,u,d.floor+.19,9.1,3.35,.38,1.52,granite);
    rails.box(railwayProject,u,d.floor+.40,9.1,3.09,.055,1.25,0x657754);
    bench(rails,railwayProject,u,7.84,d.floor);
  }
  for (const [u0, u1] of [[9.2, 14.6], [25.6, 31.0]] as const) {
    fence(rails, railwayProject, u0, u1, 6.75, d.floor, 'ornate', 0x2c3234);
  }
  // Upper pedestrian terrace turquoise balustrade & retaining wall overlooking lower parking (refs #5, #6, #9, #11).
  const terraceBalustrade = (u0: number, v0: number, u1: number, v1: number, outSign = 1) => {
    const len = Math.hypot(u1 - u0, v1 - v0);
    if (len < 1) return;
    const du = (u1 - u0) / len, dv = (v1 - v0) / len, nu = dv * outSign, nv = -du * outSign;
    const p: FaceProject = (s, y, off) => railwayProject(u0 + du * s + nu * off, y, v0 + dv * s + nv * off);
    const spans = Math.max(1, Math.round(len / 6.4));
    for (let i = 0; i <= spans; i++) {
      const s = (len * i) / spans;
      const [px, , pz] = p(s, 0, 0);
      if (map.ground(px, pz) === 'asphalt') continue;
      const py = d.top;
      rails.box(p, s, py + 0.09, 0, 0.76, 0.18, 0.76, 0x3b4043);
      rails.box(p, s, py + 0.50, 0, 0.68, 0.66, 0.68, mint);
      rails.box(p, s, py + 0.88, 0, 0.82, 0.11, 0.82, 0xeae7da);
      globe(rails, p, s, py + 1.07, 0, 0.155);
      if (i === 0) continue;
      const sPrev = (len * (i - 1)) / spans;
      const [mx, , mz] = p((sPrev + s) / 2, 0, 0);
      if (map.ground(mx, mz) === 'asphalt') continue;
      const segLen = s - sPrev - 0.68;
      if (segLen > 0.4) {
        rails.box(p, (sPrev + s) / 2, py + 0.08, 0, segLen, 0.16, 0.44, 0x3b4043);
        rails.box(p, (sPrev + s) / 2, py + 0.34, 0, segLen, 0.38, 0.38, 0x67bfb2);
        rails.box(p, (sPrev + s) / 2, py + 0.56, 0, segLen + 0.04, 0.07, 0.46, 0xeae7da);
        fence(rails, p, sPrev + 0.36, s - 0.36, 0, py + 0.22, 'pickets', 0x343b3e);
      }
    }
  };
  const S = suburbanStationLayout;
  terraceBalustrade(87.30, 24.80, S.pavilionU0, 24.80, -1);
  terraceBalustrade(87.30, 0.40, 87.30, 24.80, -1);
  terraceBalustrade(S.pavilionU1, 24.80, 173.50, 24.80, -1);

  // Fountain Square («Фонтанный сквер», OSM way/457377346, owner ref #13) & ornate trackside iron fence.
  {
    const fu = 102.0, fv = -21.8, fy = d.top;
    const segs = 12, apronR = 9.4, outerR = 5.45, innerR = 4.75, waterY = fy + 0.44, rimY = fy + 0.56;
    for (let i = 0; i < segs; i++) {
      const a0 = (i * Math.PI * 2) / segs, a1 = ((i + 1) * Math.PI * 2) / segs;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      // Radial pink/grey granite plaza apron.
      ground.face([
        railwayProject(fu + c0 * outerR, fy + 0.012, fv + s0 * outerR),
        railwayProject(fu + c1 * outerR, fy + 0.012, fv + s1 * outerR),
        railwayProject(fu + c1 * apronR, fy + 0.012, fv + s1 * apronR),
        railwayProject(fu + c0 * apronR, fy + 0.012, fv + s0 * apronR),
      ], i % 2 === 0 ? 0xa78e84 : 0x9b9992, [[0, 0], [1, 0], [1, 1], [0, 1]]);
      // Moulded granite pool wall, coping, and turquoise-slate water disk.
      rails.face([
        railwayProject(fu + c0 * outerR, fy, fv + s0 * outerR),
        railwayProject(fu + c1 * outerR, fy, fv + s1 * outerR),
        railwayProject(fu + c1 * outerR, rimY, fv + s1 * outerR),
        railwayProject(fu + c0 * outerR, rimY, fv + s0 * outerR),
      ], 0x5c5f61);
      rails.face([
        railwayProject(fu + c1 * innerR, waterY, fv + s1 * innerR),
        railwayProject(fu + c0 * innerR, waterY, fv + s0 * innerR),
        railwayProject(fu + c0 * innerR, rimY, fv + s0 * innerR),
        railwayProject(fu + c1 * innerR, rimY, fv + s1 * innerR),
      ], 0x4d5254);
      rails.face([
        railwayProject(fu + c0 * innerR, rimY, fv + s0 * innerR),
        railwayProject(fu + c1 * innerR, rimY, fv + s1 * innerR),
        railwayProject(fu + c1 * outerR, rimY, fv + s1 * outerR),
        railwayProject(fu + c0 * outerR, rimY, fv + s0 * outerR),
      ], 0xb6b2a7);
      rails.face([
        railwayProject(fu, waterY, fv),
        railwayProject(fu + c0 * innerR, waterY, fv + s0 * innerR),
        railwayProject(fu + c1 * innerR, waterY, fv + s1 * innerR),
      ], i % 2 === 0 ? 0x366973 : 0x3d737d);
      // Classical 3-tier bronze/copper fountain bowls.
      for (const [br, by, bh] of [[2.05, fy + 1.32, 0.22], [1.18, fy + 2.18, 0.18], [0.54, fy + 2.88, 0.14]] as const) {
        rails.face([
          railwayProject(fu + c0 * br * 0.55, by - bh, fv + s0 * br * 0.55),
          railwayProject(fu + c1 * br * 0.55, by - bh, fv + s1 * br * 0.55),
          railwayProject(fu + c1 * br, by, fv + s1 * br),
          railwayProject(fu + c0 * br, by, fv + s0 * br),
        ], copper);
        rails.face([
          railwayProject(fu, by + 0.02, fv),
          railwayProject(fu + c0 * br * 0.92, by + 0.02, fv + s0 * br * 0.92),
          railwayProject(fu + c1 * br * 0.92, by + 0.02, fv + s1 * br * 0.92),
        ], 0x90bbc2);
      }
      if (i % 2 === 0) {
        rod(rails, railwayProject(fu + c0 * 0.38, fy + 2.95, fv + s0 * 0.38),
          railwayProject(fu + c0 * 1.65, waterY + 0.06, fv + s0 * 1.65), 0.024, 0xcbe0e3, 4);
      }
    }
    rod(rails, railwayProject(fu, waterY - 0.1, fv), railwayProject(fu, fy + 3.32, fv), 0.32, 0x5f4538, 8);
    globe(rails, railwayProject, fu, fy + 3.42, fv, 0.18);
    for (const [bu, bv] of [[93.4, -14.8], [110.6, -14.8], [93.4, -28.8], [110.6, -28.8]] as const) {
      bench(rails, railwayProject, bu, bv, fy);
    }
    for (const [lu, lv] of [[91.8, -13.0], [112.2, -13.0], [91.8, -30.6], [112.2, -30.6]] as const) {
      lamp(rails, railwayProject, lu, lv, fy, true, false, addLamp);
    }
    for (const [su, sv, k] of [[89.6, -10.8, 0], [114.4, -10.8, 1], [89.6, -32.6, 2], [114.4, -32.6, 3]] as const) {
      spruce(green, railwayProject, su, sv, fy, 5.4 + (k % 2) * 0.5, k);
    }
    // Ornate black-and-gold wrought-iron fence with granite piers along Track 1 (ref #13).
    for (const [u0, u1] of [[86.5, 99.8], [104.2, 121.5]] as const) {
      fence(rails, railwayProject, u0, u1, -38.8, fy, 'ornate', 0x262c2e);
      const nPiers = Math.max(1, Math.round((u1 - u0) / 5.6));
      for (let i = 0; i <= nPiers; i++) {
        const pu = u0 + ((u1 - u0) * i) / nPiers;
        rails.box(railwayProject, pu, fy + 0.56, -38.8, 0.48, 1.12, 0.48, 0x45494c);
        rails.box(railwayProject, pu, fy + 1.16, -38.8, 0.58, 0.10, 0.58, 0xb8b4a8);
        if (pu === 99.8 || pu === 104.2) globe(rails, railwayProject, pu, fy + 1.38, -38.8, 0.16);
      }
    }
  }
  root.add(ground.finish('Railway lower court paving',pavingTexture),
    walls.finish('Railway court retaining walls and stair risers',pavingTexture),rails.finish('Railway court railings and lanterns'));
}

function parkingPaint(mesh: StationMesh, world: Square, map: StreetMap) {
  for(const area of world.surfaces) {
    if(!stationParkingIds.has(area.id))continue;
    const ring=area.rings[0], ordered=ring.slice(1).map((b,i)=>({a:ring[i],b,l:Math.hypot(b[0]-ring[i][0],b[1]-ring[i][1])})).sort((a,b)=>b.l-a.l);
    const {a,b,l}=ordered[0],p=facadeProject(a,b);
    const [x,,z]=p(l/2,0,1.4), side=insideSurface(x,z,area)?1:-1;
    for(let u=2;u<l-1.5;u+=2.55) {
      const [x0,,z0]=p(u,0,side*.7),[x1,,z1]=p(u,0,side*4.95);
      if(!insideSurface(x0,z0,area)||!insideSurface(x1,z1,area)||!map.open(x1,z1,.35)||map.ground(x1,z1)==='asphalt')continue;
      const y=streetLevels.parking+.021;
      tape(mesh,p,u-.054,u+.054,side*.7,side*4.95,y);
      tape(mesh,p,u-.054,u+.65,side*4.95,side*4.95+.074,y);
    }
  }
}

function corridorPavement(world: Square,map: StreetMap,paving: T.Texture) {
  const stone = new StationMesh();
  const seen = new Set<string>();
  for (const way of world.paths) {
    if ((way.layer ?? 0)!==0 || !['footway','path','pedestrian'].includes(way.kind)) continue;
    for(let i=1;i<way.points.length;i++){
      const a=way.points[i-1],b=way.points[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
      const x=(a[0]+b[0])/2,z=(a[1]+b[1])/2;
      if(length<.5||x>-179||x<-1291||Math.abs(z-(.347*x-171))>32||map.ground(x,z)!=='paving')continue;
      const p=facadeProject(a,b),scale=.53;
      const n=Math.ceil(length/3);
      for(let step=0;step<n;step++){
        const l=length*step/n,r=length*(step+1)/n,[cx,,cz]=p((l+r)/2,0,0);
        if (map.ground(cx,cz)!=='paving'||!map.open(cx,cz,.16))continue;
        const key=Math.round(cx*3)+'/'+Math.round(cz*3);
        if(seen.has(key))continue;
        seen.add(key);
        const half=Math.min(2.2,way.width*.47),y=streetLevels.path+.006;
        const color=x>-399 && z<.347*x-171?0xba9480:x<-625?0xaaa8a1:0xcac6bc;
        stone.face([p(l,y,-half),p(r,y,-half),p(r,y,half),p(l,y,half)],color,
          [[l*scale,0],[r*scale,0],[r*scale,half*2*scale],[l*scale,half*2*scale]]);
      }
    }
  }
  return stone.finish('Stone and brick walk strips along Vokzalnaya Magistral',paving);
}

function alongStreet(mesh: StationMesh,paint: StationMesh,green: StationMesh,letters: StationLettering, wires: number[],
  world: Square,map: StreetMap,addLamp?: (source: StreetLamp) => void) {
  const intersectionPoints: Point[] = world.roads.filter(w=>!vokzalRoadLanes.has(w.id) && w.width>=6.4).flatMap(w=>w.points);
  const closeToJunction = (x:number,z:number,r:number)=>intersectionPoints.some(p=>Math.abs(p[0]-x)<r&&Math.abs(p[1]-z)<r);
  const markedRoads=world.roads.filter(w=>vokzalRoadLanes.has(w.id));
  const queue: { points: Point[]; width: number; start: number }[] = [];
  for (const road of markedRoads) {
    lanePaint(paint,road,vokzalRoadLanes.get(road.id)!);
    if (Math.max(...road.points.map(p=>p[0]))>-1298)
      queue.push({points:road.points,width:road.width,start:road.points[0][0]});
  }
  for (const {points,width,start} of queue) {
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i], length=Math.hypot(b[0]-a[0],b[1]-a[1]),p=facadeProject(a,b);
      if(length<9)continue;
      const edge=width/2;
      // Lines follow the actual bends instead of cutting across junctions.
      for(const v of [-6.6,-5.85,5.85,6.6]){
        const breaks=Math.ceil(length/21);
        for(let j=0;j<breaks;j++) wires.push(...p(j/breaks*length,5.94-.14*(j%2),v),...p((j+1)/breaks*length,5.94-.14*((j+1)%2),v));
      }
      for(let u=8;u<length-6;u+=35.5) {
        for(const side of [-1,1]){
          const v=side*(edge+1.65),[x,,z]=p(u,0,v);
          if(!map.open(x,z,.3)||map.ground(x,z)==='asphalt'||closeToJunction(x,z,7))continue;
          const y=map.elevation(x,z);
          lamp(mesh,p,u,v,y,false,false,addLamp);
          wires.push(...p(u,6.16,v),...p(u+1,5.96,-v));
          if(u%2>1 || i%2===0) {
            const [qx,,qz]=p(u+7,0,side*(edge+3.7));
            if(map.open(qx,qz,.6)&&map.ground(qx,qz)!=='asphalt') bench(mesh,p,u+7,side*(edge+3.7),map.elevation(qx,qz));
          }
        }
      }
      for(const side of [-1,1]){
        for(let u=10;u<length-10;u+=15.4){
          const v=side*(edge+.79),[x,,z]=p(u,0,v);
          if(map.ground(x,z)==='asphalt'||!map.open(x,z,.15)||closeToJunction(x,z,12))continue;
          if(start>-550 || start<-1050) fence(mesh,p,u,u+Math.min(11.5,length-u-3),v,map.elevation(x,z),'cross');
        }
      }
      if(start>=-545&&start<=-382){
        for(let u=5;u<length-6;u+=6.25){
          const v=-edge-5.7,[x,,z]=p(u,0,v);
          if(!map.open(x,z,1.38)||map.ground(x,z)==='asphalt'||closeToJunction(x,z,8))continue;
          spruce(green,p,u,v,map.elevation(x,z),5.2+(Math.round(u)%3)*.54,Math.round(u/6));
          if(Math.round(u/6)%3===0)lamp(mesh,p,u+2.9,v-1.7,map.elevation(x,z),true,false,addLamp);
        }
      }
    }
  }
  for (const [x,z,angle,caption,wide] of [
    [-287,-269,0.29,'ГОРОДСКАЯ АФИША',true],[-640,-409,0.37,'НОВОСИБИРСК',true],
    [-798,-448,0.35,'АФИША',false],[-1073,-569,0.34,'ГОРОДСКАЯ АФИША',false],
    [-1288,-646,0.63,'НОВОСИБИРСК',true],[-1375,-758,1.04,'АФИША',false],
  ] as const) {
    if(!map.open(x,z,.37)||map.ground(x,z)==='asphalt')continue;
    const p = facadeProject([x,z],[x+Math.cos(angle),z+Math.sin(angle)]);
    advertisement(mesh,letters,p,0,0,map.elevation(x,z),wide,caption);
  }
  for (const [x,z,a,text,blue] of [
    [-405,-325,.37,'P',true],[-475,-352,.37,'P',true],[-625,-404,.35,'',false],
    [-633,-380,.35,'',false],[-1243,-627,.44,'P',true],[-1399,-734,1.05,'',false],
    [-1411,-783,.64,'',false],[-1454,-773,1.05,'P',true],[-1439,-614,.46,'P',true],
  ] as const) {
    if(!map.open(x,z,.15)||map.ground(x,z)==='asphalt')continue;
    sign(mesh,letters,facadeProject([x,z],[x+Math.cos(a),z+Math.sin(a)]),0,0,map.elevation(x,z),text,blue);
  }
}

export function makeStationStreet(world:Square,map:StreetMap,paving:T.Texture,sidewalkPaving=paving,addLamp?: (source: StreetLamp) => void) {
  const root=new T.Group(),metal=new StationMesh(),green=new StationMesh(),paint=new StationMesh(),letters=new StationLettering();
  const wires:number[]=[];
  root.name='Station square and Vokzalnaya Magistral street furniture';
  stationCourtyard(root,map,green,paving,addLamp);
  parkingPaint(paint,world,map);
  alongStreet(metal,paint,green,letters,wires,world,map,addLamp);
  for(const [u,v] of [[-41,32],[-28,32],[52,31],[65,31],[77,31],[92,34],[105,35],[119,36]] as Location[]){
    const [x,z]=stationWorld(u,v);
    if(map.open(x,z,.45)&&map.ground(x,z)!=='asphalt'){
      lamp(metal,railwayProject,u,v,map.elevation(x,z),true,false,addLamp);
      if(u>45 && u<95)bench(metal,railwayProject,u+2.4,v,map.elevation(x,z));
    }
  }
  const wireGeometry=new T.BufferGeometry();
  wireGeometry.setAttribute('position',new T.Float32BufferAttribute(wires,3));
  const tramWires=new T.LineSegments(wireGeometry,new T.LineBasicMaterial({color:0x555d5b,opacity:.66,transparent:true}));
  tramWires.name='Vokzalnaya overhead trolley wires';
  root.add(paint.finish('Corridor carriageway and parking markings'),metal.finish('Corridor lamps, fences, seating and signs'),
    green.finish('Blue spruce row at the West Siberian Railway'),letters.finish('Corridor sign artwork'),tramWires,
    corridorPavement(world,map,sidewalkPaving));
  return root;
}
