import * as T from 'three';
import type { Point, StreetMap } from '../world/area';
import { parkMonument, preservedSpanEnds, waterfrontEventView, type WaterfrontProfile } from '../world/waterfront';
import { facadeProject, type FaceProject, StationLettering, StationMesh, wallRect } from './station-mesh';
import { bankTube } from './waterfront-mesh';

const rail=0x545d5e, granite=0x8e8982, plank=0x967454, bronze=0x515b53;
function local(p:Point):FaceProject { return (x,y,z)=>[p[0]+x,y,p[1]+z]; }

function bench(mesh:StationMesh,p:FaceProject,y:number) {
  for(const foot of [-.79,.79]){
    mesh.box(p,foot,y+.225,0,.16,.45,.47,rail);
    mesh.box(p,foot,y+.65,-.23,.078,.53,.085,rail);
    mesh.box(p,foot,y+.72,-.08,.095,.052,.38,rail);
  }
  for(const z of [-.16,0,.16])mesh.box(p,0,y+.456,z,1.98,.065,.143,plank);
  for(const y1 of [y+.68,y+.83])mesh.box(p,0,y1,-.24,1.98,.105,.065,plank);
}

function bankLamp(mesh:StationMesh,p:FaceProject,y:number,parkStyle=false) {
  const height=parkStyle?4.65:5.15;
  mesh.box(p,0,y+.15,0,.22,.30,.24,0x797a70);
  const black=0x393f40;
  bankTube(mesh,p(0,y+.30,0),p(0,y+height-.36,0),.059,black,7);
  mesh.box(p,0,y+height-.36,0,.18,.088,.18,black);
  for(const x of [-1,1])for(const z of [-1,1]){
    bankTube(mesh,p(x*.076,y+height-.34,z*.074),p(x*.247,y+height+.29,z*.218),.028,black,4);
  }
  mesh.box(p,0,y+height+.32,0,.55,.088,.49,black);
  mesh.box(p,0,y+height+.268,0,.36,.021,.33,0xe1deca);
}

function bin(mesh:StationMesh,p:FaceProject,y:number) {
  mesh.box(p,0,y+.34,0,.33,.68,.35,0x596363);
  mesh.box(p,0,y+.68,0,.40,.064,.40,0x434e51);
  mesh.box(p,0,y+.69,.03,.26,.022,.22,0x313936);
  for(let z=-.112;z<.14;z+=.074)mesh.box(p,.175,y+.34,z,.033,.61,.027,0x6e7672);
}

function memorial(mesh:StationMesh,letters:StationLettering,map:StreetMap) {
  const a=parkMonument,p:FaceProject=facadeProject(a,[a[0]+.69,a[1]+.73],-1);
  const y=map.terrainElevation(...a);
  for(const [height,w,d,h,color] of [
    [.10,7.25,6.55,.20,0xa39a91],[.31,6.31,5.60,.22,0xa39a8d],
    [.51,5.51,4.96,.19,0x998778],[.79,4.12,3.77,.37,0x80554b],
    [3.93,3.32,3.09,6.31,0x825b53],[7.18,3.56,3.23,.24,0x936c63],
    [7.62,3.77,3.35,.62,0x8b6158],
  ])mesh.box(p,0,y+height,0,w,h,d,color);
  for(let h=.76;h<7.04;h+=.75)wallRect(mesh,p,-1.665,y+h,1.665,y+h+.025,1.552,0x77534c);
  letters.place('ИМПЕРАТОРУ АЛЕКСАНДРУ III','#b9a084',p,0,y+4.08,2.96,.415,1.558,'700 35px Georgia');
  mesh.box(p,0,y+8.12,0,2.04,.27,1.82,bronze);
  // Standing bronze figure, long uniform coat, separate forearms and boots.
  for(const i of [-1,1]){
    bankTube(mesh,p(i*.41,y+8.27,.06),p(i*.37,y+9.74,-.03),.247,bronze,8);
    mesh.box(p,i*.40,y+8.23,.23,.51,.31,.78,bronze);
    bankTube(mesh,p(i*.77,y+11.62,-.035),p(i*.87,y+10.73,.13),.205,bronze,8);
    bankTube(mesh,p(i*.87,y+10.73,.13),p(i*.64,y+10.21,.42),.148,bronze,7);
  }
  mesh.box(p,0,y+10.35,0,1.60,2.18,1.12,bronze);
  bankTube(mesh,p(0,y+11.72,-.18),p(0,y+11.98,-.18),.315,bronze,9);
  bankTube(mesh,p(0,y+11.92,-.13),p(0,y+12.74,-.13),.38,0x5b665d,11);
  mesh.box(p,0,y+12.53,.23,.59,.35,.27,bronze);
  bankTube(mesh,p(0,y+12.77,-.13),p(0,y+13,-.13),.38,0x4c564e,10);
  bankTube(mesh,p(-.95,y+9.27,.30),p(-.71,y+10.92,.37),.046,0x7b8375,5);
}

function preservedSpan(mesh:StationMesh,letters:StationLettering,map:StreetMap) {
  const [a,b]=preservedSpanEnds,length=Math.hypot(b[0]-a[0],b[1]-a[1]);
  const p=facadeProject(a,b), y=Math.max(map.terrainElevation(...b),4.05)+.42;
  const steel=0x87908a, dark=0x676f6b, panels=13;
  for(const x of [2.8,length-2.8]) {
    const [wx,,wz]=p(x,0,0), base=map.waterfront?.groundHeight(wx,wz)??.04;
    mesh.box(p,x,(base+y)/2,0,3.45,y-base,8.47,0x999088);
    mesh.box(p,x,y-.28,0,4.1,.56,9.04,0x9f978c);
  }
  const h=(i:number)=>y+3.02+8.6*Math.sin(Math.PI*i/panels);
  for(let i=0;i<panels;i++){
    const a=length*i/panels,b=length*(i+1)/panels;
    for(const v of [-3.54,3.54]){
      bankTube(mesh,p(a,y+.18,v),p(b,y+.18,v),.178,dark,5);
      bankTube(mesh,p(a,h(i),v),p(b,h(i+1),v),.205,steel,5);
      bankTube(mesh,p(a,y+.18,v),p(a,h(i),v),.131,steel,5);
      bankTube(mesh,p(a,y+.29,v),p(b,h(i+1)-.19,v),.103,steel,4);
      bankTube(mesh,p(a,h(i)-.19,v),p(b,y+.29,v),.085,0x777f79,4);
    }
    bankTube(mesh,p(a,h(i),-3.54),p(a,h(i),3.54),.103,dark,5);
    bankTube(mesh,p(a,y+.16,-3.54),p(a,y+.16,3.54),.115,dark,5);
  }
  mesh.box(p,length/2,y+.062,0,length,.123,6.75,0x757365);
  const kiosk:FaceProject=(x,h,z)=>p(length-4+x,h,z+3.7);
  const base=map.terrainElevation(...b);
  mesh.box(kiosk,0,base+1.12,0,2.1,1.45,.16,0x4a5557);
  letters.place('ПРОЛЁТ ПЕРВОГО МОСТА','#f0e8d7',kiosk,0,base+1.22,1.84,.57,.105);
}

function plants(root:T.Group,bank:WaterfrontProfile,map:StreetMap,start:number,end:number) {
  const points: {p:Point;y:number;h:number;k:number}[]=[];
  for(let s=start+19;s<end;s+=10.8) for(const d of [14.6,27.3,43.7]) {
    const p=bank.pointAt(s+(Math.round(s)%5)*.93,d+(Math.round(s/10)%4-2)*1.6);
    if(!bank.landAt(...p)||!map.open(...p,.83)||map.ground(...p)!=='grass'||waterfrontEventView(...p)||bank.stairwayAt(...p,1.1))continue;
    const y=bank.groundHeight(...p);
    if(y!==undefined)points.push({p,y,h:5.4+(Math.round(s*d)%13)*.47,k:Math.round(s+d)});
  }
  if(!points.length)return;
  const trunk=new T.InstancedMesh(new T.CylinderGeometry(.07,.14,1,6),new T.MeshLambertMaterial(),points.length);
  const foliage=new T.InstancedMesh(new T.IcosahedronGeometry(1,1),new T.MeshLambertMaterial(),points.length*2);
  const t=new T.Object3D(),palette=[0x789768,0x738561,0x627f58,0x82946b,0x798f53];
  points.forEach(({p,y,h,k},i)=>{
    t.position.set(p[0],y+h*.31,p[1]);t.scale.set(1,h*.62,1);t.rotation.set(0,k,0);t.updateMatrix();
    trunk.setMatrixAt(i,t.matrix);trunk.setColorAt(i,new T.Color(k%3===0?0x716151:0xb5aca0));
    for(let j=0;j<2;j++){
      t.position.set(p[0]+j*.61,y+h*(.69+j*.12),p[1]-j*.53);t.scale.set(h*.28,h*.34,h*.29);t.updateMatrix();
      foliage.setMatrixAt(i*2+j,t.matrix);foliage.setColorAt(i*2+j,new T.Color(palette[(k+j)%palette.length]));
    }
  });
  trunk.name='Promenade deciduous trunks';foliage.name='Promenade tree crowns';
  trunk.computeBoundingSphere();foliage.computeBoundingSphere();
  root.add(trunk,foliage);
}

export function makeWaterfrontPark(bank:WaterfrontProfile,map:StreetMap,paving:T.Texture) {
  const root=new T.Group(),letters=new StationLettering(),art=new StationMesh(),treads=new StationMesh();
  root.name='Mikhailovskaya Embankment public space';
  memorial(art,letters,map);preservedSpan(art,letters,map);
  for(const s of bank.stairs){
    const p=facadeProject(s.a,s.b), len=Math.hypot(s.b[0]-s.a[0],s.b[1]-s.a[1]);
    for(const {top,riser} of bank.stairFaces(s)){
      const [a,b,c,d]=top, u:[number,number,number]=[T.MathUtils.lerp(a[0],b[0],.18),a[1],T.MathUtils.lerp(a[2],b[2],.18)],
        v:[number,number,number]=[T.MathUtils.lerp(d[0],c[0],.18),d[1],T.MathUtils.lerp(d[2],c[2],.18)];
      treads.face([a,u,v,d],0xeee6d6);
      treads.face([u,b,c,v],0xd1c6b5);
      treads.face(riser,0xb8afa1);
    }
    for(const side of [-1,1]){
      const v=side*(s.width/2-.11);
      bankTube(art,p(0,s.bottom+.98,v),p(len,s.top+.98,v),.037,rail,5);
      for(let n=0;n<=Math.ceil(len/3.2);n++){
        const t=n/Math.ceil(len/3.2),y=T.MathUtils.lerp(s.bottom,s.top,t);
        bankTube(art,p(len*t,y,v),p(len*t,y+.97,v),.028,rail,5);
      }
    }
  }
  for(let a=0;a<bank.length;a+=190) {
    const end=Math.min(a+190,bank.length),localArt=new StationMesh(),walls=new StationMesh();
    for (let s=a+18;s<end-8;s+=19) {
      const spot=bank.pointAt(s,8.5),far=bank.pointAt(s+1,8.5),p=facadeProject(spot,far);
      if(!bank.landAt(...spot)||!map.open(...spot,.55)||map.ground(...spot)==='asphalt')continue;
      const y=bank.groundHeight(...spot)??.035;
      bench(localArt,p,y);
      const q=bank.pointAt(s+2.0,8.6), h=bank.groundHeight(...q)??y;
      bin(localArt,local(q),h);
      if(Math.round((s-a-18)/19)%2===0)bankLamp(localArt,local(spot),y,s<160);
    }
    for(const {a:from,b,heightA,heightB} of bank.rails){
      if(from[0]<bank.bounds.minX || from[0]>bank.bounds.maxX)continue;
      const station=bank.coordinate(...from).station;
      if(station<a||station>=end)continue;
      const length=Math.hypot(b[0]-from[0],b[1]-from[1]),p=facadeProject(from,b);
      bankTube(localArt,p(0,heightA+1.04,0),p(length,heightB+1.04,0),.035,rail,5);
      bankTube(localArt,p(0,heightA+.21,0),p(length,heightB+.21,0),.024,rail,4);
      for(let i=0;i<3;i++){
        const left=i/3,right=(i+1)/3,y=T.MathUtils.lerp(heightA,heightB,left);
        const lx=left*length,rx=right*length,ry=T.MathUtils.lerp(heightA,heightB,right);
        localArt.box(p,lx,y+.491,0,.29,.98,.32,0xb1a79c);
        localArt.box(p,lx,y+.994,0,.35,.126,.36,0xc0b7ab);
        bankTube(localArt,p(lx+.2,y+.25,0),p(rx-.2,ry+.84,0),.025,rail,4);
        bankTube(localArt,p(lx+.2,y+.84,0),p(rx-.2,ry+.25,0),.025,rail,4);
        for(const t of [.31,.62]){
          const fy=T.MathUtils.lerp(y,ry,t),fx=T.MathUtils.lerp(lx,rx,t);
          bankTube(localArt,p(fx,fy+.19,0),p(fx,fy+1.03,0),.014,rail,4);
        }
      }
      const bottomA=Math.max(.015,heightA-.94),bottomB=Math.max(.015,heightB-.94);
      walls.face([p(0,bottomA,.09),p(length,bottomB,.09),p(length,heightB+.07,.09),p(0,heightA+.07,.09)],
        Math.round(station/5)%3===0?0xaca39a:granite,[[0,0],[2,0],[2,.55],[0,.55]]);
      walls.face([p(0,heightA+.05,-.11),p(length,heightB+.05,-.11),p(length,heightB+.05,.28),p(0,heightA+.05,.28)],0xb0a79a);
    }
    root.add(localArt.finish('Waterfront furniture bay '+a),walls.finish('Waterfront granite edging '+a,paving));
    plants(root,bank,map,a,end);
  }
  const kiosk:FaceProject =facadeProject([398.56,1898.51],[399.19,1899.28]);
  const kioskY=map.terrainElevation(398.56,1898.51);
  for(let i=0;i<8;i++)art.box(kiosk,0,kioskY+(i+.5)*.27,0,1.43,.269,1.36,i%2===0?0xe3dfcf:0x353b3b);
  for(const side of [-1,1])art.face([kiosk(-.79,kioskY+2.15,.72*side),kiosk(.79,kioskY+2.15,.72*side),
    kiosk(.77,kioskY+2.59,0),kiosk(-.77,kioskY+2.59,0)],0x545e5a);
  for(const [s,d] of [[72,10.2],[548,9.5],[1023,10.3],[1432,11.3]] as const) {
    const point=bank.pointAt(s,d);
    if(!bank.landAt(...point)||!map.open(...point,.42))continue;
    const p=facadeProject(point,bank.pointAt(s+1,d)),y=bank.groundHeight(...point)??.04;
    art.box(p,0,y+1.25,0,.083,2.5,.071,rail);
    art.box(p,0,y+2.22,0,1.63,.51,.103,0x466673);
    letters.place(s<120?'ГОРОДСКОЕ НАЧАЛО':s>1300?'ПРИЧАЛ':'МИХАЙЛОВСКАЯ НАБЕРЕЖНАЯ',
      '#f4edda',p,0,y+2.22,1.42,.51,.061,'700 37px Arial');
  }
  root.add(art.finish('Park memorial, first bridge exhibit and direction boards'),treads.finish('Waterfront stair treads',paving),
    letters.finish('Park signs and monument letters'));
  return root;
}
