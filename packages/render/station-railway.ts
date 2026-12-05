import type { Building, Point } from '../world/area';
import { mainRailwayStationId, stationLocal, stationWorld, suburbanRailwayStationId } from '../world/station-corridor';
import type { WallStrip } from './generic-buildings';
import { facadeProject, StationLettering, StationMesh, wallRect, type FaceProject } from './station-mesh';

const white = 0xe2dfd0, highlight = 0xf0ecdd, mint = 0x71bcb3, dark = 0x263d43, roofGreen = 0x42655e;
export const railwayProject: FaceProject = (u,y,v) => {
  const [x,z] = stationWorld(u,v);
  return [x,y,z];
};

export function archWindow(body: StationMesh, p: FaceProject, u: number, foot: number,
  width: number, shoulder: number, rise: number, depth: number, casing: number, bays: number) {
  const halves = 12, radius=width/2;
  const inner = (a: number) => [u+radius*Math.cos(a),shoulder+rise*Math.sin(a)] as const;
  const outer = (a: number) => [u+(radius+casing)*Math.cos(a),shoulder+(rise+casing)*Math.sin(a)] as const;
  const glazingTop = (x: number) => shoulder+rise*Math.sqrt(Math.max(0,1-((x-u)/radius)**2));
  wallRect(body,p,u-radius,foot,u+radius,shoulder,depth,dark);
  for (let i=0;i<halves;i++) {
    const a=Math.PI*i/halves,b=Math.PI*(i+1)/halves, i0=inner(a),i1=inner(b),o0=outer(a),o1=outer(b);
    body.face([p(u,shoulder,depth),p(i0[0],i0[1],depth),p(i1[0],i1[1],depth)],i%4===1?0x304951:dark);
    body.face([p(i0[0],i0[1],depth+.115),p(o0[0],o0[1],depth+.115),p(o1[0],o1[1],depth+.115),p(i1[0],i1[1],depth+.115)],white);
    body.face([p(i0[0],i0[1],depth),p(i0[0],i0[1],depth+.115),p(i1[0],i1[1],depth+.115),p(i1[0],i1[1],depth)],0xc4c3b9);
  }
  for (const side of [-1,1]) {
    body.box(p,u+side*(radius+casing*.5),(foot+shoulder)/2,depth+.065,casing,shoulder-foot,.17,white);
    body.box(p,u+side*(radius+casing*.5),shoulder,depth+.10,casing+.13,.25,.22,highlight);
  }
  for(let j=1;j<bays;j++){
    const x=u-radius+width*j/bays;
    wallRect(body,p,x-.047,foot,x+.047,glazingTop(x)-.015,depth+.014,0x171c20);
  }
  for(let y=foot+.7;y<shoulder+rise-.08;y+=Math.max(.54, width/13)){
    const half=y<shoulder ? radius : radius*Math.sqrt(Math.max(0,1-((y-shoulder)/rise)**2));
    wallRect(body,p,u-half,y-.042,u+half,y+.042,depth+.016,0x1c292e);
  }
}

function mainPortal(body: StationMesh, near: StationMesh, lettering: StationLettering, grade: number) {
  const p = railwayProject, center = 20.16;
  // Owner frame 49 registers the opening against the four corners of its
  // 42.10 m portal. The glazing occupies about 30% of that width.
  archWindow(body,p,center,grade+2.76,12.9,grade+8.34,7.38,.074,1.85,14);
  for (const [u, direction] of [[.72,-1],[36.7,1]]) {
    body.box(p,u,grade+12.35,.13,2.0,23.94,.45,white);
    body.box(p,u+direction*1.8,grade+12.1,.10,1.05,23.8,.27,0xd7d8cf);
    body.box(p,u,grade+22.2,.35,4.95,.26,.86,highlight);
    body.box(p,u,grade+24.25,.25,5.45,.42,.7,white);
    body.box(p,u,grade+27.9,.23,5.8,.24,.66,highlight);
    wallRect(body,p,u-.48,grade+25.03,u+.48,grade+27.68,.47,0xe6e5db);
    near.box(p,u+direction*.86,grade+29.67,.01,.05,2.15,.05,0x7c8180);
  }
  for (const u of [1.95,33.95]) {
    archWindow(body,p,u,grade+2.53,3.86,grade+4.92,1.29,.072,.42,5);
    for (let d=-1;d<=1;d++) wallRect(body,p,u+d*.83-.31,grade+6.10,u+d*.83+.31,grade+7.07,.079,0x5d7677);
  }
  for (const y of [grade+.56,grade+1.18,grade+24.64,grade+26.57,grade+27.1])
    body.box(p,18.53,y,.18,39.35,.24,.46,white);
  for (let u=4;u<34;u+=1.78) wallRect(body,p,u-.48,grade+25.67,u+.48,grade+26.21,.07,0x488b84);
  for (const [u,w] of [[-34,53],[52.2,25]]) {
    body.box(p,u,grade+18.37,.29,w,.32,.63,highlight);
    body.box(p,u,grade+17.94,.2,w,.15,.31,white);
    body.box(p,u,grade+1.1,.2,w,.22,.34,white);
    for(let v=u-w/2;v<u+w/2;v+=4) near.box(p,v,grade+19.56,.02,.05,.70,.055,0x656e6a);
  }
  lettering.place('ВОКЗАЛ','#2d4245',p,51.4,grade+19.76,16.4,1.57,.12,'700 41px Georgia');
  lettering.place('НОВОСИБИРСК-ГЛАВНЫЙ','#243d40',p,-35,grade+19.76,35,1.50,.12,'700 34px Georgia');
  body.box(p,center,grade+28.74,.13,4.5,1.02,.26,0x26353c);
  lettering.place('16:32','#d7e6ec',p,center,grade+28.72,3.2,.95,.273,'700 39px monospace');

  // Three large arched lower court windows only. The smaller dark wall
  // openings beside them belong to the court returns.
  const lower: FaceProject = (u,y,v) => railwayProject(u,y,v+.045);
  for (const u of [15.55,20.25,24.85]) archWindow(body,lower,u,-3.98,2.9,-1.84,1.03,.035,.21,5);

  // The photograph shows two aligned tall rows and two thin registrations.
  // Each wing has different counts and blind stair bays at the wider intervals.
  const shorterWing = [41.1,43.4,45.75,49.62,52.2,54.75,57.4,62.9];
  const longerWing = [-64.2,-62.3,-59.9,-57.8,-54.9,-52.7,-50.55,-48.3,-46.1,-43.94,
    -40.1,-37.95,-35.8,-33.7,-31.55,-29.37,-27.15,-23.55,-21.35,-19.15,-17.02,-14.8,
    -12.64,-9.3,-7.15,-5.0];
  for(const axis of [...shorterWing,...longerWing]){
    for(const [bottom,height,width] of [[1.28,1.10,.73],[3.28,4.67,1.30],[9.34,3.81,1.29],[16.18,.77,.83]]){
      wallRect(body,p,axis-width/2-.13,grade+bottom-.09,axis+width/2+.13,grade+bottom+height+.10,.025,white);
      wallRect(body,p,axis-width/2,grade+bottom,axis+width/2,grade+bottom+height,.040,dark);
      if(height<2)continue;
      wallRect(body,p,axis-.025,grade+bottom,axis+.025,grade+bottom+height,.046,0x647477);
      for(const row of [.21,.43,.65,.84]){
        const y=grade+bottom+height*row;
        wallRect(body,p,axis-width/2,y-.022,axis+width/2,y+.022,.047,0x586668);
      }
      if(bottom<9)body.box(p,axis+width/2+.35,grade+9,.14,.41,11.3,.29,white);
    }
  }
  for(const axis of [47.7,60.4,-56.4,-42.0,-25.3,-10.9]){
    wallRect(body,p,axis-.40,grade+10.04,axis+.40,grade+12.94,.045,dark);
    wallRect(body,p,axis-.34,grade+1.37,axis+.34,grade+2.41,.042,dark);
  }
}

export function makeRailwayArchitecture(body: StationMesh, near: StationMesh, lettering: StationLettering,
  b: Building, grade: number) {
  switch (b.id) {
    case mainRailwayStationId: mainPortal(body,near,lettering,grade); break;
    case 'way/1255699243': {
      const ring=b.rings[0];
      for (let i=1;i<ring.length;i++) {
        const a=ring[i-1], c=ring[i], w=Math.hypot(c[0]-a[0],c[1]-a[1]);
        if(w<1) continue;
        const at=facadeProject(a,c,ring.slice(1).reduce((sum,q,j)=>sum+ring[j][0]*q[1]-q[0]*ring[j][1],0)>0?1:-1);
        const u=w/2, y=grade+18.35, r=Math.min(w*.28,1.34);
        wallRect(body,at,.27,grade+10.4,w-.27,grade+20.9,.014,mint);
        for (const x of [.23,w-.23]) body.box(at,x,grade+16.1,.092,.31,12.46,.24,white);
        for(const h of [grade+21.84,grade+22.17]) body.box(at,u,h,.19,w+.23,.22,.42,highlight);
        body.box(at,u,y,.105,r*2.28,r*2.28,.17,white);
        const circle = Array.from({length:24},(_,j)=>{
          const spin=j*Math.PI/12; return at(u+r*Math.cos(spin),y+r*Math.sin(spin),.196);
        });
        body.face(circle,0xe8e5d7);
        for(let j=0;j<12;j++){
          const a=j*Math.PI/6;
          const cx=u+r*.82*Math.cos(a), cy=y+r*.82*Math.sin(a);
          body.box(at,cx,cy,.209,.078,.124,.026,0x434044);
        }
        body.face([at(u-.066,y,.225),at(u+.066,y,.225),at(u-r*.39,y+r*.28,.225)],0x353536);
        body.face([at(u,y-.055,.228),at(u,y+.065,.228),at(u+r*.64,y+r*.45,.228)],0x353536);
        wallRect(body,at,u-w*.34,grade+11.92,u+w*.34,grade+15.74,.036,0x653a36);
        for(let h=grade+12.16;h<grade+15.55;h+=.32) wallRect(near,at,u-w*.30,h,u+w*.30,h+.024,.042,0x8d6252);
        const [,plane]=stationLocal((a[0]+c[0])/2,(a[1]+c[1])/2);
        if(Math.abs(plane)<.60){
          // In reference 47 the clock and paired blue lifts align with a
          // single broad arch beneath the tower, inside its white shoulder.
          wallRect(body,at,u-w*.342,grade+15.74,u+w*.342,grade+17.1,.04,0x4a788a);
          for(const pane of [-.18,0,.18])wallRect(body,at,u+pane*w-.03,grade+15.74,u+pane*w+.03,grade+17.1,.045,0x8eaaab);
          archWindow(body,at,u,grade+.95,w*.65,grade+6.78,1.81,.12,.68,5);
        }
      }
      break;
    }
    case 'way/1255699244': {
      const ring=b.rings[0].slice(0,-1);
      const x=ring.reduce((a,q)=>a+q[0],0)/ring.length,z=ring.reduce((a,q)=>a+q[1],0)/ring.length;
      const tip: [number,number,number]=[x,grade+27.2,z];
      for(let i=0;i<ring.length;i++) {
        const a=ring[i], c=ring[(i+1)%ring.length];
        body.face([[a[0],grade+25.6,a[1]],[c[0],grade+25.6,c[1]],tip],roofGreen);
      }
      near.box((u,y,v)=>[x+u,y,z+v],0,grade+27.84,0,.075,1.28,.075,0x565f58);
      break;
    }
    case 'way/1255699239': {
      const ring=b.rings[0].slice(0,-1);
      const center=ring.reduce(([x,z],q)=>[x+q[0]/ring.length,z+q[1]/ring.length],[0,0]);
      for(let i=0;i<ring.length;i++){
        const a=ring[i],c=ring[(i+1)%ring.length];
        body.face([[a[0],grade+b.height+.09,a[1]],[c[0],grade+b.height+.09,c[1]],[center[0],grade+b.height+2.2,center[1]]],roofGreen);
      }
    }
  }
}

export function railStationFront(body: StationMesh, near: StationMesh, lettering: StationLettering,
  p: FaceProject, b: Building, w: WallStrip, grade: number, mid: Point, courtSide: boolean, main: boolean) {
  const l=w.start*w.length,r=w.end*w.length,width=r-l, y=grade+w.top;
  const [u,v]=stationLocal(...mid);
  if (main && Math.abs(v)<.08 && u>-67 && u<67) return;
  if (b.id==='way/1255699243' || b.id==='way/1255699244' || width<1.5) return;
  if (!main && b.id==='way/1255699239' && width>17 && courtSide) {
    const m=(l+r)/2;
    body.box(p,m,grade+8.68,.22,width*.66,1.88,.36,highlight);
    lettering.place('ПРИГОРОДНЫЙ ВОКЗАЛ','#35544f',p,m,grade+8.52,width*.61,.77,.421);
    lettering.place('РЖД','#a73431',p,m,grade+9.21,2,.70,.427);
    // Entrance glazing is split into portals. The metro owns the actual east entrance.
    for(let i=-2;i<=2;i++) wallRect(body,p,m+i*1.67-.70,grade+.20,m+i*1.67+.70,grade+3.47,.054,dark);
  }
  const bays=Math.max(1,Math.round(w.length/(main?3.75:3.22))), spacing=w.length/bays, head=main?b.height-.85:b.height-.6;
  if (w.top>=b.height-.06) {
    body.box(p,(l+r)/2,y-.30,.105,width,.28,.27,highlight);
    body.box(p,(l+r)/2,y-.65,.07,width,.16,.22,white);
  }
  for(let i=0;i<bays;i++){
    const center=spacing*(i+.5), window=spacing*(main?.48:.61);
    if(center-window/2<l || center+window/2>r) continue;
    if (main && w.top>9 && w.low<13) {
      for (const [base,height] of [[1.72,2.02],[5.07,4.8],[11.02,4.73],[16.56,1.00]]) {
        if(base < w.low || base+height > w.top) continue;
        wallRect(body,p,center-window/2-.12,grade+base-.11,center+window/2+.12,grade+base+height+.10,.018,white);
        wallRect(body,p,center-window/2,grade+base,center+window/2,grade+base+height,.031,dark);
        wallRect(body,p,center-.046,grade+base,center+.046,grade+base+height,.043,0x576668);
        for(let j=base+.61;j<base+height-.12;j+=.77) wallRect(body,p,center-window/2,grade+j,center+window/2,grade+j+.048,.045,0x394b50);
      }
      if(i>0 && center-spacing/2>=l) body.box(p,center-spacing/2,grade+(head+4.1)/2,.12,.43,head-4.1,.26,white);
    } else if (!main && w.top>5 && w.low<5) {
      if(i%3===1 && courtSide) archWindow(body,p,center,grade+.55,window,grade+3.38,1.15,.033,.22,3);
      else {
        wallRect(body,p,center-window/2-.07,grade+2.16,center+window/2+.07,grade+5.5,.015,highlight);
        wallRect(body,p,center-window/2,grade+2.29,center+window/2,grade+5.37,.026,0x355a67);
        wallRect(near,p,center-.032,grade+2.29,center+.032,grade+5.37,.036,0x99a6a1);
      }
    }
  }
  if (main && Math.abs(v)<1.0 && width>12 && (u<-38 || u>46))
    near.box(p,(l+r)/2,grade+3.75,.10,width,.18,.26,white);
}
