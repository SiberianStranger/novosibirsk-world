import { photoLighting, photoInstance } from './photo-window-lighting';
import { kalininaIsland as island } from '../world/kalinina-island';
import * as T from 'three';
import { aperture } from './frontage-glazing';
import { DetailBatch } from './district-batch';
import type { Building, Point, Square } from '../world/area';

const cafe='way/51814030';
const book = 'way/53163510', mall = 'way/52892787', west = 'way/50802370', south = 'way/51816420';
export const kalininaCoverage = [
  [cafe,'Vilka Lozhka, Krasny Prospekt 157/1'], [book,'Book building, Dusi Kovalchuk 179/2'], [mall,'Kalina Centre, Dusi Kovalchuk 179/4'],
  [west,'Krasny Prospekt 159'], [south,'Krasny Prospekt 157'],
].map(([id,label])=>({id,label,kind:'modeled',source:'https://www.openstreetmap.org/'+id,
  evidence:'Mapped footprint; street elevations from the 2025 municipal-square panorama study; individual opening dimensions estimated.'}));

const material = (color:number) => new T.MeshStandardMaterial({color,roughness:.82});
function facade(a:Point,b:Point,outer:Point) {
  const x=(a[0]+b[0])/2,z=(a[1]+b[1])/2,width=Math.hypot(b[0]-a[0],b[1]-a[1]);
  let nx=(b[1]-a[1])/width,nz=(a[0]-b[0])/width;
  if ((outer[0]-x)*nx+(outer[1]-z)*nz<0) {nx=-nx;nz=-nz;}
  return {width,yaw:Math.atan2(nx,nz),at:(u:number,y:number,d:number):[number,number,number]=>[x+nz*u+nx*d,y,z-nx*u+nz*d]};
}
type Face=ReturnType<typeof facade>;
function envelope(b:Building) {
  const ring=b.rings[0];
  const sign=Math.sign(ring.slice(1).reduce((area,p,i)=>area+ring[i][0]*p[1]-p[0]*ring[i][1],0));
  return ring.slice(1).flatMap((e,i)=>{
    const a=ring[i],dx=e[0]-a[0],dz=e[1]-a[1];
    if(Math.hypot(dx,dz)<2.3)return [];
    const x=(a[0]+e[0])/2,z=(a[1]+e[1])/2;
    return [facade(a,e,[x+sign*dz,z-sign*dx])];
  });
}
function box(batch:DetailBatch,f:Face,m:T.Material,u:number,y:number,d:number,w:number,h:number,t:number){
  batch.box(m,f.at(u,y,d),[w,h,t],f.yaw);
}
function skin(batch:DetailBatch,f:Face,m:T.Material,u:number,y:number,d:number,w:number,h:number,uv?:number[],floor?:number){
  const geo=new T.PlaneGeometry(w,h);
  if(uv)geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  if(floor!==undefined)photoInstance(m,geo,'floor/'+floor);
  batch.add(m,geo,f.at(u,y,d),f.yaw);
}
function footprint(b:Building,mat:T.Material,top:T.Material,batch:DetailBatch) {
  const polygon=(r:Point[])=>r.map(([x,z])=>new T.Vector2(x,-z));
  const sh=new T.Shape(polygon(b.rings[0]));
  sh.holes=b.rings.slice(1).map(r=>new T.Path(polygon(r)));
  batch.add(mat,new T.ExtrudeGeometry(sh,{depth:b.height,bevelEnabled:false}).rotateX(-Math.PI/2),[0,b.baseHeight,0]);
  batch.add(top,new T.ShapeGeometry(sh).rotateX(-Math.PI/2),[0,b.baseHeight+b.height+.018,0]);
}
function photograph(loader:T.TextureLoader,file:string) {
  const map=loader.load((import.meta.env?.BASE_URL??'./')+'scenery/'+file);
  map.colorSpace=T.SRGBColorSpace; map.anisotropy=8;
  return photoLighting(new T.MeshStandardMaterial({name:file,map,roughness:.64}),file);
}
const square:Point=[-565,-3367];
export function makeKalininaLandmarks(world:Square,loader:T.TextureLoader) {
  const concrete=material(0xcac6b9),crown=material(0xe0dbcf),steel=material(0x4a5353),glass=material(0x526c73);
  const stone=material(0xb7ae99),ochre=material(0xa86f4f),shop=material(0x657d80),sill=material(0xd7cbb5);
  const sash=aperture('Kalinina paired residential sash',1);
  return kalininaCoverage.flatMap(({id})=>{
    const b=world.buildings.find(building=>building.id===id);
    if(!b)return [];
    const mass=new DetailBatch(),detail=new DetailBatch();
    footprint(b,id===book?concrete:id===mall?ochre:stone,steel,mass);
    const edge=(a:Point,e:Point)=>facade(a,e,square);
    if(id===book){
      const wings=[
        {faces:[edge([-548.66,-3475.06],[-522.69,-3477.55])],photo:photograph(loader,'kalinina-book-west.jpg')},
        {faces:[edge([-517.52,-3476.71],[-507.18,-3460.65]),edge([-507.18,-3460.65],[-504.30,-3456.46])],
          photo:photograph(loader,'kalinina-book-east.jpg')},
      ];
      const end=edge([-504.30,-3456.46],[-484.46,-3471.50]);
      for(const {faces,photo} of wings){
        const totalWidth=faces.reduce((sum,f)=>sum+f.width,0), glassWidth=totalWidth-.35;
        let passed=0;
        for(const [index,f] of faces.entries()){
          const left=index===0 ? .175 : 0, right=index===faces.length-1 ? .175 : 0;
          const width=f.width-left-right, centre=(left-right)/2;
          const u0=passed/glassWidth,u1=(passed+width)/glassWidth;
          // Each mapped face has its own outward normal. Only the horizontal
          // crop changes across the bend; the rectified image needs no skew.
          for(let floor=0;floor<10;floor++){
            const y=4.9+floor*3.01;
            skin(mass,f,photo,centre,y,.075,width,glassWidth/12,[u0,1,u1,1,u0,0,u1,0],floor);
            box(detail,f,crown,0,y-glassWidth/24-.04,.13,f.width,.12,.27);
          }
          box(mass,f,crown,0,34.86,.13,f.width,.5,.32);
          const count=Math.max(1,Math.floor(f.width/2));
          for(let i=0;i<count;i++)skin(detail,f,glass,(i+.5-count/2)*(f.width/count),1.5,.09,Math.min(1.82,f.width/count-.1),2.65);
          passed+=width;
        }
      }
      const seam=edge([-522.69,-3477.55],[-517.52,-3476.71]);
      skin(mass,seam,steel,0,17.1,.09,seam.width-.14,33.7);
      for(let i=1;i<10;i++)box(detail,seam,concrete,0,2.5+i*3.01,.15,seam.width,.17,.23);
      skin(mass,end,steel,0,17.9,.09,1.64,32.1);
      for(let j=0;j<30;j++)box(detail,end,concrete,0,2.2+j*1.04,.13,1.65,.055,.09);
      for(let i=-2;i<=2;i++)box(detail,end,crown,i*3.45,17.9,.08,.08,32.3,.11);
    }else if(id===cafe){
      const f=edge([-683.39,-3350.62],[-681.18,-3323.17]);
      const slats=photograph(loader,'kalinina-cafe-slats.jpg');
      const sign=photograph(loader,'kalinina-cafe-sign.jpg');
      const finish=f.at(0,0,0);
      const shopU=(-683.78-finish[0])*Math.cos(f.yaw)-(-3328.77-finish[2])*Math.sin(f.yaw);
      for(const side of envelope(b)){
        const bays=Math.max(1,Math.round(side.width/3.25));
        for(let i=0;i<bays;i++){
          const u=(i+.5-bays/2)*side.width/bays;
          const [px,,pz]=side.at(u,0,0);
          if(Math.hypot(px+683.78,pz+3328.77)<6.0)continue;
          skin(detail,side,sash,u,1.46,.07,side.width/bays*.79,2.21);
        }
        box(detail,side,concrete,0,2.88,.13,side.width,.35,.38);
      }
      for(let i=0;i<17;i++){
        const stripWidth=11/17;
        skin(mass,f,slats,shopU+(i-8)*stripWidth,1.46,.095,stripWidth,2.82);
      }
      box(mass,f,stone,shopU,3.43,.37,11.62,1.30,.85);
      skin(mass,f,sign,shopU,3.43,.815,11.46,11.46*96/856);
      box(detail,f,steel,shopU-3.25,1.22,.14,1.55,2.43,.23);
      skin(detail,f,glass,shopU-3.25,1.28,.27,1.26,2.12);
      for (let i=0;i<2;i++) box(detail,f,concrete,shopU-3.25,.08+i*.13,.80-i*.23,2.01,.14,.51);
    }else if(id===mall){
      const f=edge([-481.93,-3469.02],[-431.44,-3507.03]);
      box(mass,f,shop,0,5.2,.12,f.width,6.85,.25);
      const bays=Math.round(f.width/2.35);
      for(let i=0;i<=bays;i++)box(detail,f,steel,(i/bays-.5)*f.width,5.1,.27,.10,6.85,.11);
      for(const y of [3.35,5.02,6.88,8.56])box(detail,f,steel,0,y,.26,f.width,.09,.11);
      box(mass,f,crown,0,3.03,.73,f.width+.26,.25,1.58);
      for(const u of [-.37,-.20,.14,.37]){
        box(detail,f,steel,u*f.width,1.46,.18,2.82,2.77,.25);
        for(const side of [-1,1])skin(detail,f,glass,u*f.width+side*.66,1.51,.34,1.14,2.32);
      }
      for(const u of [-.36,-.17,.20])box(detail,f,crown,u*f.width,12.2,.16,3.65,1.55,.30);
    }else{
      for(const f of envelope(b)){
        const bays=Math.max(1,Math.round(f.width/3.42)),pitch=f.width/bays;
        const [fx,,fz]=f.at(0,0,0);
        const facesSquare=(square[0]-fx)*Math.sin(f.yaw)+(square[1]-fz)*Math.cos(f.yaw)>0;
        for(let j=0;j<6;j++)for(let i=0;i<bays;i++){
          const u=(i+.5)*pitch-f.width/2,y=4.85+j*2.73;
          skin(detail,f,sash,u,y,.095,1.48,1.67);
          if(facesSquare && j%2===0)box(detail,f,sill,u,y-.89,.16,1.65,.11,.28);
          if(facesSquare && j>0 && j<5 && i%6===2){
            box(detail,f,sill,u,y-.54,.44,pitch*.78,.83,.78);
          }
        }
        for(let i=0;i<bays;i++)skin(detail,f,shop,(i+.5)*pitch-f.width/2,1.72,.12,pitch*.76,2.47);
        for(const y of [3.32,20.48,22.02])box(mass,f,sill,0,y,.20,f.width,.24,.48);
      }
    }
    return [{id,mass:mass.finish(id+':mass'),detail:detail.finish(id+':detail')}];
  });
}

export function makeKalininaIsland(world: Square) {
  if (!world.surfaces.some(surface => surface.id === 'way/220039302')) return;
  const batch = new DetailBatch();
  const paving = material(0xb2aa97), lawn = material(0x778847);
  const petals = [material(0xa72739), material(0xbc3b46), material(0x8c293e)];
  const bed = material(0x614637);
  batch.add(paving, new T.CylinderGeometry(island.outer, island.outer, .12, 64), [island.x, .12, island.z]);
  batch.add(lawn, new T.CylinderGeometry(22.8, 22.8, .035, 64), [island.x, .18, island.z]);

  // Two straight paving strips frame the narrow flower border photographed in 2020.
  for (const x of [-2.3, 2.3]) batch.box(paving, [island.x + x, .205, island.z], [2.5, .025, 42.6]);
  for (const side of [-1, 1]) {
    const x = island.x + side * 12.4;
    batch.add(bed, new T.CylinderGeometry(1, 1, .027, 28).scale(4.65, 1, 3.4), [x, .21, island.z]);
    for (let row = -7; row <= 7; row++) for (let col = -10; col <= 10; col++) {
      if ((row / 7) ** 2 + (col / 10) ** 2 > 1) continue;
      const jitter = Math.sin(17.8 * col + 34.3 * row + side) * .09;
      const m = petals[Math.abs(col + 2 * row) % petals.length];
      batch.box(m, [x + col * .43 + jitter, .236, island.z + row * .44 - jitter], [.31, .034, .30]);
    }
  }
  for (const x of [-.86, .86]) for (let row = -42; row <= 42; row++) {
    batch.box(petals[Math.abs(row) % petals.length], [island.x + x, .231, island.z + row * .49], [.18, .035, .29]);
  }
  return batch.finish('Kalinina Square historic lawn and flowerbeds');
}
