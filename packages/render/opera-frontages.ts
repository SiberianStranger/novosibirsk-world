import * as T from 'three';
import { insideSurface, type Building, type Point, type Square } from '../world/area';
import { genericBuildingSurfaces, type WallStrip } from './generic-buildings';
import { facadeProject, StationMesh, wallRect, type FaceProject } from './station-mesh';

type Kind = 'hotel' | 'clinic' | 'tower' | 'brick' | 'apartment';
type Profile = {ids: readonly string[]; name: string; kind: Kind; wall: number; trim: number; width: number; aim: Point; label?: number};
const profiles: Profile[] = [
  {ids:['way/144034806'],name:'Ordzhonikidze 31',kind:'hotel',wall:0xc9bfac,trim:0xe3d6c2,width:4.15,aim:[233,-258],label:0},
  {ids:['way/350622678','way/29316793'],name:'Ordzhonikidze 33 and 35',kind:'apartment',wall:0xb2a28d,trim:0xc2b7a6,width:3.15,aim:[361,-278]},
  {ids:['way/113973665'],name:'Ordzhonikidze 37',kind:'brick',wall:0x986d58,trim:0xc7ae94,width:3.15,aim:[458,-282]},
  {ids:['way/53266676'],name:'Kamenskaya 30',kind:'brick',wall:0xa76051,trim:0xd1bdb0,width:3.4,aim:[553,-64]},
  {ids:['way/405344349'],name:'Kamenskaya small frontage',kind:'brick',wall:0xba8a79,trim:0xd0bcb1,width:2.8,aim:[557,-126]},
  {ids:['way/29237695'],name:'Deputatskaya 50',kind:'brick',wall:0xa75344,trim:0xc9b3a3,width:3.3,aim:[498,-83]},
  {ids:['way/53266675','way/144131979'],name:'Deputatskaya 48',kind:'apartment',wall:0xc6bda0,trim:0xdad3bf,width:3.6,aim:[467,-72]},
  {ids:['relation/1320254','relation/17800087','relation/17800088','relation/17800089','relation/17800090','relation/17800091'],
    name:'Deputatskaya 46',kind:'tower',wall:0x605955,trim:0xb3a297,width:1.50,aim:[410,-66]},
  {ids:['relation/17800084','relation/17800085','relation/17800086'],name:'First Polyclinic',kind:'clinic',
    wall:0x87908c,trim:0xb5b9af,width:3.82,aim:[319,3],label:1},
  {ids:['way/54046019'],name:'Deputatskaya 38 west link',kind:'apartment',wall:0x817871,trim:0x9e9286,width:3.35,aim:[119,-20]},
];
export const operaFrontageIds = new Set(profiles.flatMap(p=>p.ids));

const neutralGlass = [0x475352,0x516161,0x586866,0x647273,0x657577,0x76908d];
const blueGlass = [0x2d414b,0x354956,0x3d5967,0x485f69,0x526972,0x5b7479];
const curtainGlass = [0x77786b,0x829086,0x968a78,0x8d9386];
const roofGray=0x716f68, iron=0x5f6564, doorFrame=0x484545;

type Window = {left:number; right:number; bottom:number; top:number; bay:number; row:number; entry?:boolean};

function view(s: WallStrip,b: Building) {
  const p=facadeProject(s.a,s.b);
  const q=p(s.length/2,0,.05);
  return insideSurface(q[0],q[2],b)?facadeProject(s.a,s.b,-1):p;
}

function texture(brick: boolean) {
  const data=new Uint8Array(128*128*4);
  let seed=274826;
  for(let y=0;y<128;y++)for(let x=0;x<128;x++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const joint=brick&&(y%8===0||(x+((y>>3)%2)*8)%16===0);
    const n=joint?180:242;
    const gray=n+(seed%13)-6;
    const i=(y*128+x)*4;
    data.set([gray,gray,gray,255],i);
  }
  const result=new T.DataTexture(data,128,128,T.RGBAFormat);
  result.colorSpace=T.SRGBColorSpace;
  result.magFilter=T.LinearFilter; result.minFilter=T.LinearMipmapLinearFilter;
  result.wrapS=result.wrapT=T.RepeatWrapping; result.generateMipmaps=true; result.anisotropy=4;
  result.needsUpdate=true;
  return result;
}

function closestFace(walls: WallStrip[], buildings: Building[], aim: Point, buildingId: string) {
  const usable=walls.filter(s=>s.length*(s.end-s.start)>7&&s.low<.45&&buildings[s.index].id===buildingId);
  const score=(s: WallStrip)=>{
    const p=view(s,buildings[s.index]);
    const [x,,z]=p(s.length*(s.start+s.end)/2,0,0), [nx,,nz]=p(s.length*(s.start+s.end)/2,0,1);
    const facing=(aim[0]-x)*(nx-x)+(aim[1]-z)*(nz-z);
    return Math.hypot(x-aim[0],z-aim[1])+(facing<0?100:0);
  };
  return usable.sort((a,b)=>score(a)-score(b))[0];
}

function guides(wall: WallStrip, building: Building, profile: Profile, portal: boolean) {
  const low=wall.length*wall.start, high=wall.length*wall.end;
  const bays=Math.max(1,Math.round(wall.length/profile.width)), pitch=wall.length/bays;
  const floors=building.levels??Math.max(1,Math.round((building.height-building.baseHeight)/3.25));
  const ground=building.baseHeight;
  const storey=(building.height-ground)/floors;
  const hotel=profile.kind==='hotel',clinic=profile.kind==='clinic',tower=profile.kind==='tower';
  const openings: Window[]=[];
  for(let bay=0;bay<bays;bay++){
    const mid=(bay+.5)*pitch, entrance=portal&&bay===Math.floor(bays/2);
    for(let row=0;row<floors;row++){
      let half=pitch*(tower?.44:clinic?.36:hotel?.31:.285);
      const level=ground+row*storey;
      let bottom=level+storey*(tower?.14:.28), top=level+storey*(tower?.92:clinic?.88:.81);
      if(row===0&&entrance){
        bottom=ground+.07; top=ground+(hotel?4.95:2.73); half=pitch*(hotel?.49:.34);
      }else if(row===0&&hotel){
        bottom=ground+.22; top=ground+3.0; half=pitch*.42;
      }else if(row===1&&hotel&&entrance){
        bottom=ground+5.08;
      }
      const left=mid-half,right=mid+half;
      if(left>.13+low&&right<high-.13&&bottom>wall.low+.015&&top<wall.top-.018&&top>bottom+.27){
        openings.push({left,right,bottom,top,bay,row,entry:entrance&&row===0});
      }
    }
  }
  return openings;
}

function facade(body: StationMesh, glass: StationMesh, detail: StationMesh, distant: StationMesh, p: FaceProject,
  wall: WallStrip, b: Building, profile: Profile, portal: boolean) {
  const start=wall.start*wall.length,end=wall.end*wall.length;
  const openings=guides(wall,b,profile,portal);
  wallRect(distant,p,start,wall.low,end,wall.top,0,profile.wall);
  const courses=[...new Set([wall.low,wall.top,...openings.flatMap(slot=>[slot.bottom,slot.top])])].sort((a,b)=>a-b);
  for(let i=1;i<courses.length;i++){
    const low=courses[i-1], high=courses[i];
    const row=openings.filter(s=>s.bottom<=low&&s.top>=high).sort((a,b)=>a.left-b.left);
    let left=start;
    for(const opening of row){
      wallRect(body,p,left,low,opening.left,high,0,profile.wall);
      left=opening.right;
    }
    wallRect(body,p,left,low,end,high,0,profile.wall);
  }
  const clinic=profile.kind==='clinic',hotel=profile.kind==='hotel',tower=profile.kind==='tower';
  const depth=tower?.065:hotel?.23:clinic?.16:.19;
  for(const slot of openings){
    const {left,right,bottom,top,bay,row}=slot;
    const m=(left+right)/2, y=(bottom+top)/2, width=right-left, h=top-bottom;
    body.face([p(left,bottom,0),p(left,bottom,-depth),p(left,top,-depth),p(left,top,0)],profile.trim);
    body.face([p(right,bottom,-depth),p(right,bottom,0),p(right,top,0),p(right,top,-depth)],profile.trim);
    body.face([p(left,bottom,-depth),p(right,bottom,-depth),p(right,bottom,0),p(left,bottom,0)],profile.trim);
    body.face([p(left,top,0),p(right,top,0),p(right,top,-depth),p(left,top,-depth)],profile.trim);
    const colors=hotel||tower?blueGlass:neutralGlass;
    const key=Math.abs((bay*13+row*7+Math.round(wall.a[0])))%colors.length;
    const middle=slot.entry?doorFrame:colors[key];
    wallRect(distant,p,left,bottom,right,top,.085,middle);
    wallRect(glass,p,left,bottom,right,top,-depth-.002,middle);
    if(!tower&&(key===2||key===4)&&!slot.entry){
      wallRect(glass,p,left+.10,bottom+.12,m-.08,top-.09,-depth+.008,curtainGlass[key%curtainGlass.length]);
    }
    const frame=clinic?0xd3d5ca:slot.entry?doorFrame:hotel?0x6c625b:tower?0x887b72:0xb5b2a3;
    const rim=clinic?.08:.067;
    const d=-depth+.021;
    wallRect(glass,p,left,bottom,left+rim,top,d,frame);
    wallRect(glass,p,right-rim,bottom,right,top,d,frame);
    wallRect(glass,p,left,bottom,right,bottom+rim,d,frame);
    wallRect(glass,p,left,top-rim,right,top,d,frame);
    for(const fraction of clinic?[.25,.50,.75]:[.5]){
      const x=left+width*fraction;
      wallRect(glass,p,x-.026,bottom,x+.026,top,d+.004,frame);
    }
    if(clinic||hotel){
      for(const fraction of clinic?[.34,.67]:[.68]){
        const cross=bottom+h*fraction;
        wallRect(glass,p,left,cross-.023,right,cross+.023,d+.003,frame);
      }
    }
    if(hotel&&row===0&&!slot.entry){
      const radius=width/2, rise=Math.min(radius*.51,.78), arch: [number,number,number][]=[];
      for(let k=0;k<=12;k++){
        const angle=Math.PI*k/12;
        arch.push(p(m+radius*Math.cos(angle),top-.045+rise*Math.sin(angle),.021));
      }
      glass.face(arch,middle);
      for(let k=1;k<arch.length;k++){
        const a=Math.PI*(k-1)/12,b=Math.PI*k/12;
        body.face([p(m+radius*Math.cos(a),top-.045+rise*Math.sin(a),.030),
          p(m+(radius+.14)*Math.cos(a),top-.045+(rise+.14)*Math.sin(a),.082),
          p(m+(radius+.14)*Math.cos(b),top-.045+(rise+.14)*Math.sin(b),.082),
          p(m+radius*Math.cos(b),top-.045+rise*Math.sin(b),.030)],profile.trim);
      }
      wallRect(glass,p,m-.025,top-.05,m+.025,top+rise-.05,.024,frame);
    }
    if(!tower&&!slot.entry)detail.box(p,m,bottom-.025,.025,width+.14,.065,.14,profile.trim);
    if(profile.kind==='apartment'&&row>0&&bay%4===1&&wall.low<.5){
      const depth=.91, edge=bottom-.20;
      distant.box(p,m,edge+.27,.40,width+.26,.78,.82,row%3===0?0xa6a19b:0x8d9184);
      glass.box(p,m,edge-.065,depth/2,width+.28,.14,depth,profile.trim);
      glass.box(p,m,edge+.39,depth-.04,width+.28,.78,.08,row%3===0?0xa6a19b:0x8d9184);
      detail.box(p,m,edge+.81,depth-.04,width+.31,.055,.09,iron);
      for(const x of [left-.14,right+.14])glass.box(p,x,edge+.39,depth/2,.085,.78,depth,profile.trim);
    }
  }
  const height=b.height-b.baseHeight;
  const coursesY=hotel?[4.28,5.28,height-3.38,height-.33]:clinic?[3.04,3.25,height-.19]:tower?[height-.3]:[.56,height-.27];
  for(const y of coursesY){
    if(y>wall.low+.15&&y<wall.top-.11){
      body.box(p,(start+end)/2,y,.032,end-start,.13,hotel?.30:.19,profile.trim);
      wallRect(distant,p,start,y-.065,end,y+.065,.096,profile.trim);
    }
  }
}

function roof(mesh: StationMesh, rings: Point[][], y: number, tint: number) {
  const loops=rings.map(r=>r.slice(0,-1).map(([x,z])=>new T.Vector2(x,z)));
  const points=loops.flat();
  for(const indices of T.ShapeUtils.triangulateShape(loops[0],loops.slice(1))){
    mesh.face(indices.map(i=>[points[i].x,y,points[i].y]),tint);
  }
}

function entry(detail: StationMesh, decor: StationMesh, distant: StationMesh, p: FaceProject, wall: WallStrip, height: number,
  profile: Profile) {
  const span=wall.length, bay=Math.max(1,Math.round(span/profile.width));
  const mid=(Math.floor(bay/2)+.5)*span/bay;
  const hotel=profile.kind==='hotel', isClinic=profile.kind==='clinic';
  if(mid<wall.start*span+.7||mid>wall.end*span-.7)return;
  const width=Math.min(hotel?10.6:5.4,(wall.end-wall.start)*span*.84);
  if(hotel){
    distant.box(p,mid,4.70,1.51,width,.52,3.14,0xb89c87);
    detail.box(p,mid,4.83,1.51,width,.39,3.13,0xa5877b);
    detail.box(p,mid,4.58,1.51,width-.14,.12,3.15,0xd8cbb6);
    detail.box(p,mid,3.96,.42,Math.min(width*.61,5.55),.76,.18,0xae9e8b);
    for(const side of [-1,1]){
      distant.box(p,mid+side*(width/2-.5),2.28,2.67,.82,4.55,.67,0xa5998a);
      detail.box(p,mid+side*(width/2-.5),2.26,2.67,.77,4.53,.64,0xb4a394);
      detail.box(p,mid+side*(width/2-.5),.21,2.67,.96,.41,.83,0x99897e);
    }
    for(const x of [-.30,0,.30])detail.box(p,mid+x*width,4.49,1.84,.33,.08,.29,0xd3cab0);
    for(const x of [-.33,0,.33]){
      const u=mid+x*span/bay*.93;
      detail.box(p,u,1.53,-.12,span/bay*.26,2.69,.10,0x726458);
      wallRect(detail,p,u-.41,.67,u+.41,2.91,-.064,0x384c4c);
      detail.box(p,u+.37,1.26,-.02,.066,.30,.055,0xbeb2a0);
    }
    for(const side of [-1,1]){
      const x=mid+side*(width/2-.55);
      detail.box(p,x,2.23,2.67,.81,.34,.68,0xc1a699);
      detail.box(p,x,4.29,2.67,.94,.39,.78,0xc1a699);
    }
  }else if(isClinic){
    distant.box(p,mid,2.89,.47,width,.19,1.02,profile.trim);
    detail.box(p,mid,2.89,.47,width,.19,1.02,profile.trim);
    for(const side of [-1,1]){
      detail.box(p,mid+side*width*.34,.48,.93,.045,.93,.045,iron);
      detail.box(p,mid+side*width*.34,.93,.80,.045,.046,1.63,iron);
    }
  }
  const y=hotel?3.96:height-.86;
  const dimension=hotel?Math.min(width*.46,4.8):Math.min(width+2,7.4);
  const row=profile.label!, top=1-(row*48+4)/96,bottom=1-(row*48+44)/96;
  const rise=hotel?.28:.24, depth=hotel?.53:.025;
  const a=p(mid-dimension/2,y-rise,depth),b=p(mid+dimension/2,y-rise,depth);
  const c=p(mid+dimension/2,y+rise,depth),d=p(mid-dimension/2,y+rise,depth);
  const axis=p(1,0,0),origin=p(0,0,0),out=p(0,0,1);
  const inverted=(axis[0]-origin[0])*(out[2]-origin[2])<(axis[2]-origin[2])*(out[0]-origin[0]);
  const [l,r]=inverted?[1,0]:[0,1];
  decor.face([a,b,c,d],hotel?0xbb312c:0xffebbe,[[l,bottom],[r,bottom],[r,top],[l,top]]);
}

export function makeOperaFrontages(world: Square, loader: T.TextureLoader) {
  const buildings=world.buildings.filter(b=>operaFrontageIds.has(b.id));
  if(!buildings.length)return [];
  const plaster=texture(false), brick=texture(true);
  const atlas=loader.load((import.meta.env?.BASE_URL??'./')+'scenery/centre/opera-lettering.png');
  atlas.colorSpace=T.SRGBColorSpace; atlas.anisotropy=4;
  const {walls,roofs}=genericBuildingSurfaces(buildings);
  return profiles.flatMap(profile=>{
    const group=buildings.filter(b=>profile.ids.includes(b.id));
    if(!group.length)return [];
    const body=new StationMesh(),glass=new StationMesh(),detail=new StationMesh(),sign=new StationMesh(),distant=new StationMesh();
    const selected=walls.filter(w=>profile.ids.includes(buildings[w.index].id));
    const portal=profile.label===undefined?undefined:closestFace(selected,buildings,profile.aim,profile.ids[0]);
    for(const w of selected){
      const b=buildings[w.index], project=view(w,b);
      facade(body,glass,detail,distant,project,w,b,profile,w===portal);
      if(w===portal)entry(detail,sign,distant,project,w,b.height,profile);
    }
    for(const r of roofs.filter(r=>profile.ids.includes(buildings[r.index].id))){
      roof(body,r.rings,r.height,roofGray);
      roof(distant,r.rings,r.height,roofGray);
    }
    const mass=new T.Group(), near=new T.Group();
    mass.name='Opera perimeter · '+profile.name;
    near.name=mass.name+' close details';
    mass.add(body.finish(mass.name+' masonry',profile.kind==='brick'?brick:plaster),glass.finish(mass.name+' sash and projections'));
    const close=detail.finish(near.name);
    if(close.geometry.index!.count)near.add(close);
    else close.geometry.dispose();
    if(portal){
      const label=sign.finish(mass.name+' period sign',atlas);
      label.material.alphaTest=.25;label.material.alphaToCoverage=true;
      mass.add(label);
    }
    const far=distant.finish(mass.name+' distant frontage');
    const center=new T.Box3().setFromObject(mass).getCenter(new T.Vector3());
    const lodging=new T.Group();
    lodging.add(mass,near);
    lodging.position.copy(center).negate();
    far.position.copy(lodging.position);
    const lod=new T.LOD();
    lod.position.copy(center);
    const size=new T.Box3().setFromObject(mass).getSize(new T.Vector3());
    lod.addLevel(lodging,0);
    lod.addLevel(far,Math.max(128,Math.max(size.x,size.z)*.66),.10);
    far.visible=false;
    return [{id:group[0].id, ids:group.map(b=>b.id), mass, detail:near, far, lod}];
  });
}
