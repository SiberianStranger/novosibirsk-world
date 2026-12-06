import * as T from 'three';
import { insideSurface, polyBounds, type Building, type Point, type Square } from '../world/area';
import { genericBuildingSurfaces, type WallStrip } from './generic-buildings';
import { facadeProject, StationMesh, wallRect, type FaceProject } from './station-mesh';

type Kind =
  | 'hotel' | 'clinic' | 'tower' | 'brick' | 'apartment'
  | 'cityhall-annex' | 'stalinka-gable' | 'centralnaya' | 'grillnitsa'
  | 'post-office' | 'pobeda' | 'conservatory' | 'palace-labor'
  | 'lenina-tower' | 'universam' | 'piramida' | 'krasny-podium'
  | 'stalinist-avenue' | 'oktyabrskaya' | 'kp49' | 'dom-byta'
  | 'officers-house' | 'buton' | 'kats-hall' | 'mayakovsky'
  | 'buzolina' | 'globus' | 'clock-house' | 'heritage-low';

type Profile = {
  ids: readonly string[];
  name: string;
  kind: Kind;
  wall: number;
  trim: number;
  width: number;
  aim: Point;
  baseColor?: number;
  baseFloors?: number;
  floorsOverride?: number;
  hipRoofColor?: number;
  label?: number;
};

const profiles: Profile[] = [
  // Ring 1.5 — Opera House immediate perimeter (Ordzhonikidze, Deputatskaya, Kamenskaya, Serebrennikovskaya)
  {ids:['way/144034806'],name:'Ordzhonikidze 31 (Marriott)',kind:'hotel',wall:0xd4c8b4,trim:0xe8dcc8,baseColor:0xa88f88,baseFloors:2,width:4.15,aim:[233,-258],label:0},
  {ids:['way/350622678','way/29316793'],name:'Ordzhonikidze 33 and 33/1',kind:'apartment',wall:0xa96f5d,trim:0xcfc4b4,baseColor:0x605e5c,baseFloors:2,width:3.65,aim:[361,-278]},
  {ids:['way/113973665'],name:'Ordzhonikidze 35 and 37',kind:'stalinka-gable',wall:0x8e7d6c,trim:0xd4c4a8,baseColor:0x6f655c,baseFloors:2,width:5.15,aim:[458,-282],hipRoofColor:0x6b7073},
  {ids:['way/29160890'],name:'Michurina 4 (River College)',kind:'stalinist-avenue',wall:0xd2cfc4,trim:0xe6e3d8,baseColor:0x6d6f70,baseFloors:1,width:3.65,aim:[252,-334],hipRoofColor:0x6e7376},
  {ids:['way/53266676'],name:'Kamenskaya 30',kind:'brick',wall:0xc2beb4,trim:0xdad6cb,baseColor:0x6a6c6e,baseFloors:1,width:3.4,aim:[553,-64]},
  {ids:['way/405344349'],name:'Kamenskaya 32',kind:'heritage-low',wall:0xa86454,trim:0xd8cab8,baseColor:0x58524f,baseFloors:1,width:2.9,aim:[557,-126]},
  {ids:['way/29237695'],name:'Deputatskaya 50',kind:'brick',wall:0x9e4c3e,trim:0xd4c3b2,baseColor:0x595452,baseFloors:1,width:3.6,aim:[498,-83],hipRoofColor:0x3f6152},
  {ids:['way/29237693'],name:'Kamenskaya 26–28',kind:'apartment',wall:0xd2c4ae,trim:0xe6decb,baseColor:0x8f5244,baseFloors:2,width:3.8,aim:[490,22]},
  {ids:['way/29316848'],name:'Kamenskaya academic block',kind:'stalinist-avenue',wall:0xc8bfa8,trim:0xe0d8c5,baseColor:0x686662,baseFloors:1,width:3.8,aim:[565,-215],hipRoofColor:0x43685c},
  {ids:['way/53266675','way/144131979'],name:'Deputatskaya 48 and 48/1',kind:'apartment',wall:0xc6bda0,trim:0xdad3bf,baseColor:0x686664,baseFloors:1,width:3.6,aim:[467,-72]},
  {ids:['relation/1320254','relation/17800087','relation/17800088','relation/17800089','relation/17800090','relation/17800091'],
    name:'Deputatskaya 46 (Citycenter)',kind:'tower',wall:0x3f4952,trim:0xb4b8bc,width:1.65,aim:[410,-66]},
  {ids:['relation/17800084','relation/17800085','relation/17800086'],name:'First Polyclinic',kind:'clinic',
    wall:0x78807b,trim:0xd4d7ce,baseColor:0x5b615d,baseFloors:1,width:4.45,aim:[319,3],label:1},
  {ids:['way/54046019'],name:'Deputatskaya 38 City Hall annex',kind:'cityhall-annex',wall:0x948373,trim:0xc6b9a8,baseColor:0x525356,baseFloors:1,floorsOverride:5,width:3.28,aim:[127,-12]},
  {ids:['way/54046015'],name:'Deputatskaya 38 south wing',kind:'stalinist-avenue',wall:0x9c9688,trim:0xc2bba9,baseColor:0x62605d,baseFloors:1,width:3.7,aim:[168,82],hipRoofColor:0x6b7073},
  {ids:['way/453977121','relation/6717429'],name:'Gorky rear college wings',kind:'clinic',wall:0xd6d2c4,trim:0xe8e5da,baseColor:0x726d68,baseFloors:1,width:3.9,aim:[175,132]},
  {ids:['way/29160143'],name:'Serebrennikovskaya 37–39',kind:'stalinist-avenue',wall:0xd8ceb4,trim:0xece5d5,baseColor:0x6e6a64,baseFloors:1,width:3.8,aim:[290,-28],hipRoofColor:0x78443c},
  {ids:['relation/16030693'],name:'Serebrennikovskaya 37 tower',kind:'tower',wall:0xc6bfb0,trim:0xdad5c8,baseColor:0x5c5048,baseFloors:1,width:2.6,aim:[237,-15]},
  {ids:['relation/6717428'],name:'Serebrennikovskaya 35 (Dom Aktyora)',kind:'heritage-low',wall:0xb85c48,trim:0xe8dec8,baseColor:0x5d5652,baseFloors:1,width:3.4,aim:[325,108],hipRoofColor:0x4e5458},

  // Ring 2 West — Lenina Street & Sovetskaya Street corridor
  {ids:['way/29109874'],name:'Lenina 3 (Hotel Tsentralnaya)',kind:'centralnaya',wall:0xb2aa98,trim:0xdcd8cc,baseColor:0x64686c,baseFloors:2,width:4.15,aim:[-164,-75]},
  {ids:['way/1156910388'],name:'Lenina 3 west pavilion',kind:'grillnitsa',wall:0x58443a,trim:0x242628,floorsOverride:1,width:2.2,aim:[-124,-18]},
  {ids:['relation/194981'],name:'Sovetskaya 33 / Lenina 5 (Post Office)',kind:'post-office',wall:0xcac1a8,trim:0xe4decb,baseColor:0x4e5156,baseFloors:1,floorsOverride:4,width:5.2,aim:[-224,-32]},
  {ids:['way/94532795'],name:'Lenina 7 (Cinema Pobeda)',kind:'pobeda',wall:0xd4ba84,trim:0xeeeae0,baseColor:0x4a4846,baseFloors:1,floorsOverride:2,width:4.2,aim:[-330,-32]},
  {ids:['way/29110130'],name:'Sovetskaya 31 (Glinka Conservatory)',kind:'conservatory',wall:0xe5e2d8,trim:0xf0eee6,baseColor:0x9c8d6c,baseFloors:2,floorsOverride:4,width:5.55,aim:[-190,92]},
  {ids:['way/29187487'],name:'Shchetinkina 33 (Palace of Labor / SGUWT)',kind:'palace-labor',wall:0x8c998c,trim:0xe6e6de,baseColor:0x5c615d,baseFloors:1,floorsOverride:5,width:4.1,aim:[-300,40]},
  {ids:['way/29109950'],name:'Lenina 12 / Sovetskaya 35',kind:'lenina-tower',wall:0xcab478,trim:0xeae4d6,baseColor:0x46484a,baseFloors:1,width:3.8,aim:[-240,-92]},
  {ids:['way/29109989','way/589931666'],name:'Lenina 10 (Universam)',kind:'universam',wall:0xedece6,trim:0xc83e34,baseColor:0x383c40,baseFloors:1,floorsOverride:1,width:3.6,aim:[-355,-65]},
  {ids:['way/29110135'],name:'Sovetskaya 23–25',kind:'apartment',wall:0x9e5244,trim:0xdacbb8,baseColor:0x584c48,baseFloors:2,width:3.6,aim:[-225,200]},

  // Ring 2 North — Krasny Prospekt north of Lenin Square
  {ids:['way/72994601'],name:'Krasny Prospekt 29/1 (Piramida)',kind:'piramida',wall:0xb4b8be,trim:0x364248,baseColor:0x2d3338,baseFloors:1,floorsOverride:4,width:2.8,aim:[-28,-306]},
  {ids:['way/442891933'],name:'Krasny Prospekt 31–33',kind:'krasny-podium',wall:0xc6beaa,trim:0xdcd6c6,baseColor:0x2a383c,baseFloors:2,floorsOverride:5,width:3.5,aim:[-25,-373]},
  {ids:['way/29187555'],name:'Krasny Prospekt 40',kind:'stalinist-avenue',wall:0xd4cab4,trim:0xe6dfd0,baseColor:0x5c5b58,baseFloors:1,floorsOverride:4,width:3.7,aim:[45,-325],hipRoofColor:0x75453d},
  {ids:['way/59475412','way/59475413'],name:'Krasny Prospekt 42–44',kind:'stalinist-avenue',wall:0xcfc6b2,trim:0xe4ddd0,baseColor:0x5e5d5a,baseFloors:1,floorsOverride:4,width:3.7,aim:[20,-368],hipRoofColor:0x6b7074},
  {ids:['way/114434550'],name:'Hotel Oktyabrskaya',kind:'oktyabrskaya',wall:0xc8b292,trim:0xe2d6c0,baseColor:0x5e5852,baseFloors:1,floorsOverride:12,width:3.2,aim:[18,-385]},
  {ids:['way/29110585'],name:'Krasny Prospekt 49–51',kind:'kp49',wall:0xd6caa6,trim:0xeae2ce,baseColor:0x4e5052,baseFloors:1,floorsOverride:5,width:3.6,aim:[-45,-462]},
  {ids:['way/29187725','way/29187640'],name:'Krasny Prospekt 48–50 (Dom Byta & Gymnasium 1)',kind:'dom-byta',wall:0xd8d6ce,trim:0x4d4a46,baseColor:0x3e4042,baseFloors:2,width:2.4,aim:[-35,-640]},
  {ids:['way/53625489'],name:'Krasny Prospekt 63 (House of Officers)',kind:'officers-house',wall:0x9e473a,trim:0xe4dccb,baseColor:0x666460,baseFloors:1,floorsOverride:3,width:3.8,aim:[-230,-1380],hipRoofColor:0x5c6164},

  // Ring 2 South — Krasny Prospekt south of St. Nicholas Chapel & Oktyabrskaya Magistral
  {ids:['way/350617610','relation/18311732'],name:'Krasny Prospekt 17/2 (BC Buton)',kind:'buton',wall:0x2d3c46,trim:0xc5b28a,baseColor:0x24282c,baseFloors:1,width:2.4,aim:[95,323]},
  {ids:['way/36917866'],name:'Krasny Prospekt 18/1 (Kats Concert Hall)',kind:'kats-hall',wall:0x31414c,trim:0xe6dec8,baseColor:0x3c3e42,baseFloors:1,width:3.2,aim:[120,348]},
  {ids:['way/25643579'],name:'Krasny Prospekt 15 (Mayakovsky Cinema)',kind:'mayakovsky',wall:0xd8d5cc,trim:0xeae8e0,baseColor:0x383c40,baseFloors:1,floorsOverride:2,width:2.8,aim:[90,455]},
  {ids:['way/39212535','way/1160891129','way/1160891130'],name:'Krasny Prospekt 15/1 (Buzolina House & Towers)',kind:'buzolina',wall:0xa44638,trim:0xe2d8c6,baseColor:0x584a46,baseFloors:1,width:3.5,aim:[95,370]},
  {ids:['way/29228645'],name:'Krasny Prospekt 13 (Russo-Asiatic Bank)',kind:'heritage-low',wall:0xd2c3a4,trim:0xeae2d0,baseColor:0x68625c,baseFloors:1,floorsOverride:2,width:3.8,aim:[145,501],hipRoofColor:0x6d3f38},
  {ids:['way/25643017','way/1253939768','way/1253939769','way/1253939770'],name:'Kamenskaya 1 (Globus Youth Theatre)',kind:'globus',wall:0xe6e4dc,trim:0xf2f0ea,baseColor:0x48525a,baseFloors:1,floorsOverride:2,width:3.4,aim:[510,430]},
  {ids:['way/36917868'],name:'Krasny Prospekt 11 (Clock House)',kind:'clock-house',wall:0xc6c2b8,trim:0xdedad0,baseColor:0x4c4e50,baseFloors:1,floorsOverride:6,width:3.6,aim:[150,640]},
  {ids:['way/38907536'],name:'Sovetskaya 6 (Regional Library)',kind:'clinic',wall:0xc8c4b8,trim:0xe2dfd4,baseColor:0x585a5c,baseFloors:1,floorsOverride:3,width:4.2,aim:[-15,710]},
  {ids:['way/30773222'],name:'Krasny Prospekt 18 (Oblast Administration)',kind:'palace-labor',wall:0xb2aea4,trim:0xd8d4ca,baseColor:0x585654,baseFloors:1,floorsOverride:6,width:3.8,aim:[215,809]},
];

export const operaFrontageIds = new Set(profiles.flatMap(p=>p.ids));

const neutralGlass = [0x475352,0x516161,0x586866,0x647273,0x657577,0x76908d];
const blueGlass = [0x293c47,0x314653,0x3a5463,0x445b66,0x4d646e,0x567076];
const warmLitGlass = [0xd8b47c,0xe2c28e,0xcfa66e,0xdec094];
const curtainGlass = [0x77786b,0x829086,0x968a78,0x8d9386];
const roofGray=0x716f68, iron=0x5f6564, doorFrame=0x484545, darkArch=0x252729;

type Window = {left:number; right:number; bottom:number; top:number; bay:number; row:number; entry?:boolean; arch?:boolean; archway?:boolean};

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

function closestFace(walls: WallStrip[], buildings: Building[], aim: Point, buildingId?: string) {
  const usable=walls.filter(s=>s.length*(s.end-s.start)>7&&s.low<.45&&(!buildingId||buildings[s.index].id===buildingId));
  const score=(s: WallStrip)=>{
    const p=view(s,buildings[s.index]);
    const [x,,z]=p(s.length*(s.start+s.end)/2,0,0), [nx,,nz]=p(s.length*(s.start+s.end)/2,0,1);
    const facing=(aim[0]-x)*(nx-x)+(aim[1]-z)*(nz-z);
    return Math.hypot(x-aim[0],z-aim[1])+(facing<0?100:0);
  };
  return usable.sort((a,b)=>score(a)-score(b))[0];
}

function isCurtainKind(kind: Kind) {
  return kind==='tower'||kind==='piramida'||kind==='buton'||kind==='kats-hall'||kind==='dom-byta';
}

function effectiveFloors(b: Building, profile: Profile) {
  if (b.id === 'way/1160891129') return 14;
  if (b.id === 'way/39212535' || b.id === 'way/1160891130') return 2;
  if (b.id === 'way/29187640') return 4;
  if (b.id === 'way/29187725') return 7;
  if (profile.floorsOverride) return profile.floorsOverride;
  return b.levels ?? Math.max(1, Math.round((b.height - b.baseHeight) / 3.25));
}

function guides(wall: WallStrip, building: Building, profile: Profile, portal: boolean) {
  const low=wall.length*wall.start, high=wall.length*wall.end;
  // Ordzhonikidze 35/37 blank west gable end-wall (verified in 55_Ordzhonikidze 37.jpg).
  if (profile.kind === 'stalinka-gable' && wall.length < 22 && wall.a[0] < 455) return [];
  const bays = profile.kind === 'cityhall-annex' && wall.length > 20 ? 7
    : profile.kind === 'conservatory' && wall.length > 50 ? 11
    : Math.max(1, Math.round(wall.length / profile.width));
  const pitch = wall.length / bays;
  const floors = effectiveFloors(building, profile);
  const ground = building.baseHeight;
  const topLimit = profile.kind === 'cityhall-annex' ? building.height - 2.3 : building.height;
  const storey = (topLimit - ground) / floors;
  const hotel = profile.kind === 'hotel', clinic = profile.kind === 'clinic' || profile.kind === 'post-office';
  const curtain = isCurtainKind(profile.kind);
  const shopGround = ['centralnaya','krasny-podium','kp49','stalinist-avenue','universam','grillnitsa','mayakovsky'].includes(profile.kind);
  const openings: Window[] = [];
  for(let bay=0;bay<bays;bay++){
    const mid=(bay+.5)*pitch;
    const entrance = (portal && bay === (profile.kind === 'cityhall-annex' ? 1 : Math.floor(bays/2))) ||
      (profile.kind === 'officers-house' && portal && bay === Math.floor(bays/2));
    const archway = (profile.kind === 'cityhall-annex' && portal && bay === 5) ||
      (profile.kind === 'officers-house' && portal && bay === Math.floor(bays/2));
    for(let row=0;row<floors;row++){
      let half=pitch*(curtain?.43:clinic?.36:hotel?.31:shopGround&&row===0?.38:.285);
      const level=ground+row*storey;
      let bottom=level+storey*(curtain?.13:shopGround&&row===0?.08:.27);
      let top=level+storey*(curtain?.91:clinic?.86:shopGround&&row===0?.86:.81);
      if(row===0&&archway){
        bottom=ground+.05; top=ground+3.65; half=pitch*.38;
      }else if(row===0&&entrance){
        bottom=ground+.07; top=ground+(hotel?4.95:2.85); half=pitch*(hotel?.49:.34);
      }else if(row===0&&(hotel||profile.kind==='post-office'||profile.kind==='buzolina'||profile.kind==='heritage-low')){
        bottom=ground+.22; top=ground+Math.min(storey*.84,3.05); half=pitch*.36;
      }else if(row===1&&hotel&&entrance){
        bottom=ground+5.08;
      }else if(profile.kind==='mayakovsky'&&row===1){
        bottom=ground+storey*.08; top=ground+storey*1.92; half=pitch*.45;
      }
      const left=mid-half,right=mid+half;
      const arch = (hotel && row === 0 && !entrance) ||
        (profile.kind === 'post-office' && row === 0) ||
        (profile.kind === 'conservatory' && portal && row === 2 && bay === Math.floor(bays/2)) ||
        ((profile.kind === 'heritage-low' || profile.kind === 'buzolina') && row === 1);
      if(left>.13+low&&right<high-.13&&bottom>wall.low+.015&&top<wall.top-.018&&top>bottom+.27){
        openings.push({left,right,bottom,top,bay,row,entry:entrance&&row===0,arch,archway:archway&&row===0});
      }
    }
  }
  return openings;
}

function facade(body: StationMesh, glass: StationMesh, litGlass: StationMesh, detail: StationMesh, distant: StationMesh, p: FaceProject,
  wall: WallStrip, b: Building, profile: Profile, portal: boolean) {
  const start=wall.start*wall.length,end=wall.end*wall.length;
  const openings=guides(wall,b,profile,portal);
  const floors=effectiveFloors(b,profile);
  const ground=b.baseHeight, totalH=b.height-ground;
  const splitY = profile.baseColor && profile.baseFloors
    ? Math.min(wall.top, ground + totalH * Math.min(.62, profile.baseFloors / Math.max(1, floors)))
    : wall.low;

  const wallTintAt = (yMid: number) => (profile.baseColor && yMid < splitY) ? profile.baseColor : profile.wall;
  if (splitY > wall.low + .05 && splitY < wall.top - .05 && profile.baseColor) {
    wallRect(distant, p, start, wall.low, end, splitY, 0, profile.baseColor);
    wallRect(distant, p, start, splitY, end, wall.top, 0, profile.wall);
  } else {
    wallRect(distant, p, start, wall.low, end, wall.top, 0, profile.wall);
  }

  const rawCourses = [wall.low, wall.top, ...openings.flatMap(slot => [slot.bottom, slot.top])];
  if (splitY > wall.low + .02 && splitY < wall.top - .02) rawCourses.push(splitY);
  const courses = [...new Set(rawCourses)].sort((a, b) => a - b);
  for(let i=1;i<courses.length;i++){
    const low=courses[i-1], high=courses[i], yMid=(low+high)/2;
    const row=openings.filter(s=>s.bottom<=low+.001&&s.top>=high-.001).sort((a,b)=>a.left-b.left);
    let left=start;
    const tint = wallTintAt(yMid);
    for(const opening of row){
      wallRect(body,p,left,low,opening.left,high,0,tint);
      left=opening.right;
    }
    wallRect(body,p,left,low,end,high,0,tint);
  }

  const clinic=profile.kind==='clinic'||profile.kind==='post-office', hotel=profile.kind==='hotel';
  const curtain=isCurtainKind(profile.kind);
  const depth=curtain?.065:hotel?.23:clinic?.16:.19;
  const bays=Math.max(1,Math.round(wall.length/profile.width)), pitch=wall.length/bays;

  // Vertical architectural piers / pilasters / steel fins by typology.
  if (['conservatory','post-office','officers-house','stalinist-avenue','cityhall-annex','hotel'].includes(profile.kind) && wall.length > 14) {
    const pTop = b.height - .35, pBot = profile.kind === 'conservatory' ? splitY : ground + .35;
    if (pTop > pBot + 1.5) {
      for (let k = 0; k <= bays; k++) {
        const u = k * pitch;
        if (u > start + .25 && u < end - .25) {
          body.box(p, u, (pTop + pBot) / 2, .08, .44, pTop - pBot, .18, profile.trim);
        }
      }
    }
  }
  if (profile.kind === 'grillnitsa' || profile.kind === 'dom-byta') {
    const step = profile.kind === 'grillnitsa' ? 1.45 : 1.85;
    for (let u = start + .4; u < end - .3; u += step) {
      detail.box(p, u, (wall.low + wall.top) / 2, .11, .09, wall.top - wall.low - .12, .22, profile.trim);
    }
  }
  if (profile.kind === 'buton') {
    // Champagne-gold diagonal lattice mullions over dark reflective curtain wall (14_Chapel.jpg).
    const diagStep = 3.8;
    for (let u = start; u < end - 1.2; u += diagStep) {
      const u2 = Math.min(end, u + diagStep);
      for (let y = wall.low + 3.2; y < wall.top - 3.0; y += 6.2) {
        const y2 = Math.min(wall.top - .2, y + 6.2);
        detail.face([p(u,y,.09),p(u+.14,y,.09),p(u2,y2,.09),p(u2-.14,y2,.09)], profile.trim);
        detail.face([p(u2-.14,y,.09),p(u2,y,.09),p(u+.14,y2,.09),p(u,y2,.09)], profile.trim);
      }
    }
  }

  for(const slot of openings){
    const {left,right,bottom,top,bay,row}=slot;
    const m=(left+right)/2, y=(bottom+top)/2, width=right-left, h=top-bottom;
    const jambTint = slot.archway ? darkArch : profile.trim;
    body.face([p(left,bottom,0),p(left,bottom,-depth),p(left,top,-depth),p(left,top,0)],jambTint);
    body.face([p(right,bottom,-depth),p(right,bottom,0),p(right,top,0),p(right,top,-depth)],jambTint);
    body.face([p(left,bottom,-depth),p(right,bottom,-depth),p(right,bottom,0),p(left,bottom,0)],jambTint);
    body.face([p(left,top,0),p(right,top,0),p(right,top,-depth),p(left,top,-depth)],jambTint);

    if (slot.archway) {
      wallRect(distant, p, left, bottom, right, top, .085, darkArch);
      wallRect(glass, p, left, bottom, right, top, -depth - .002, darkArch);
      continue;
    }

    const colors = hotel || curtain ? blueGlass : neutralGlass;
    const hash = Math.abs((bay * 17 + row * 31 + Math.round(wall.a[0] * 3) + Math.round(wall.a[1] * 5)));
    const key = hash % colors.length;
    const isNightLit = !slot.entry && (row === 0 ? hash % 3 !== 0 : hash % 10 < 3);
    const middle = slot.entry ? doorFrame : isNightLit ? warmLitGlass[hash % warmLitGlass.length] : colors[key];
    wallRect(distant, p, left, bottom, right, top, .085, slot.entry ? doorFrame : colors[key]);
    wallRect(isNightLit ? litGlass : glass, p, left, bottom, right, top, -depth - .002, middle);

    if(!curtain&&(key===2||key===4)&&!slot.entry&&!isNightLit){
      wallRect(glass,p,left+.10,bottom+.12,m-.08,top-.09,-depth+.008,curtainGlass[key%curtainGlass.length]);
    }
    const frame=clinic?0xd8dad0:slot.entry?doorFrame:hotel?0x6c625b:curtain?0x50585e:0xc4c0b2;
    const rim=clinic?.08:.067;
    const d=-depth+.021;
    wallRect(glass,p,left,bottom,left+rim,top,d,frame);
    wallRect(glass,p,right-rim,bottom,right,top,d,frame);
    wallRect(glass,p,left,bottom,right,bottom+rim,d,frame);
    wallRect(glass,p,left,top-rim,right,top,d,frame);
    const vBars = profile.kind === 'post-office' && row > 0 ? [.2, .4, .6, .8]
      : clinic ? [.25, .50, .75]
      : profile.kind === 'cityhall-annex' && row > 0 ? [.33, .67]
      : [.5];
    for(const fraction of vBars){
      const x=left+width*fraction;
      wallRect(glass,p,x-.025,bottom,x+.025,top,d+.004,frame);
    }
    if(clinic||hotel||profile.kind==='cityhall-annex'){
      const hBars = profile.kind === 'post-office' && row > 0 ? [.25, .50, .75]
        : clinic ? [.34, .67]
        : [.64];
      for(const fraction of hBars){
        const cross=bottom+h*fraction;
        wallRect(glass,p,left,cross-.022,right,cross+.022,d+.003,frame);
      }
    }
    if(slot.arch&&!slot.entry){
      const radius=width/2, rise=Math.min(radius*.52,.78), arch: [number,number,number][]=[];
      for(let k=0;k<=10;k++){
        const angle=Math.PI*k/10;
        arch.push(p(m+radius*Math.cos(angle),top-.045+rise*Math.sin(angle),.021));
      }
      (isNightLit ? litGlass : glass).face(arch,middle);
      for(let k=1;k<arch.length;k++){
        const a=Math.PI*(k-1)/10,b2=Math.PI*k/10;
        body.face([p(m+radius*Math.cos(a),top-.045+rise*Math.sin(a),.030),
          p(m+(radius+.14)*Math.cos(a),top-.045+(rise+.14)*Math.sin(a),.082),
          p(m+(radius+.14)*Math.cos(b2),top-.045+(rise+.14)*Math.sin(b2),.082),
          p(m+radius*Math.cos(b2),top-.045+rise*Math.sin(b2),.030)],profile.trim);
      }
    }
    if(!curtain&&!slot.entry)detail.box(p,m,bottom-.025,.025,width+.14,.065,.14,profile.trim);

    // Measured balcony patterns per residential/hotel typology.
    const hasBalcony = (
      (profile.kind === 'apartment' && row > 1 && bay % 4 === 1) ||
      (profile.kind === 'stalinka-gable' && row >= 2 && (bay === 0 || bay === 2 || bay === 5 || bay === 7)) ||
      (profile.kind === 'kp49' && row >= 1 && row <= 3 && bay % 5 === 2) ||
      (profile.kind === 'oktyabrskaya' && row >= 2 && row <= 10 && (bay === 0 || bay === Math.floor(bays / 2))) ||
      (profile.kind === 'clock-house' && row >= 1 && row <= 5 && (bay === 0 || bay === bays - 1))
    ) && wall.low < .5;
    if(hasBalcony){
      const bDepth=.92, edge=bottom-.20;
      distant.box(p,m,edge+.27,.40,width+.26,.78,.82,row%3===0?0xa6a19b:0x8d9184);
      glass.box(p,m,edge-.065,bDepth/2,width+.28,.14,bDepth,profile.trim);
      glass.box(p,m,edge+.39,bDepth-.04,width+.28,.78,.08,profile.kind==='kp49'?0xe8e4d8:(row%3===0?0xa6a19b:0x8d9184));
      detail.box(p,m,edge+.81,bDepth-.04,width+.31,.055,.09,iron);
      for(const x of [left-.14,right+.14])glass.box(p,x,edge+.39,bDepth/2,.085,.78,bDepth,profile.trim);
    }
  }

  // City Hall annex (way/54046019) 3 square attic vents + portico + ramp (city_hall_wing_36.png).
  if (profile.kind === 'cityhall-annex' && portal) {
    const atticY = b.height - 1.15;
    for (const bi of [1, 3, 5]) {
      const u = (bi + .5) * pitch;
      body.box(p, u, atticY, .04, .92, .74, .12, profile.trim);
      wallRect(glass, p, u - .36, atticY - .28, u + .36, atticY + .28, .06, darkArch);
    }
    const portU = 1.5 * pitch;
    for (const dx of [-.95, .95]) body.box(p, portU + dx, 1.95, .52, .36, 3.6, .36, profile.trim);
    body.box(p, portU, 3.88, .48, 2.55, .28, .92, profile.trim);
    detail.box(p, 3.0 * pitch, .42, .45, 5.2, .56, .76, 0x84544c);
    detail.box(p, 3.0 * pitch, .92, .80, 5.2, .05, .05, iron);
  }

  // Palace of Labor sculpted classical bas-relief band between 3F & 4F (43_Дворец труда.JPG).
  if (profile.kind === 'palace-labor' && totalH > 12) {
    const fy = ground + totalH * .60;
    body.box(p, (start + end) / 2, fy, .07, end - start, .72, .16, profile.trim);
    for (let u = start + 1.2; u < end - 1.2; u += 1.65) {
      detail.box(p, u, fy, .16, .62, .48, .08, 0xd8d5c8);
    }
  }

  // Kats Concert Hall silver canopy columns with circular disc reflectors + cream entrance portico (29_Kats.jpg).
  if (profile.kind === 'kats-hall' && portal) {
    const portMid = (start + end) * .62;
    body.box(p, portMid, 3.85, 1.85, 11.4, 6.2, 3.6, profile.trim);
    wallRect(glass, p, portMid - 4.4, .85, portMid + 4.4, 5.4, 3.68, 0x26343d);
    detail.box(p, portMid, .42, 4.4, 10.6, .84, 1.8, 0x56585c);
    for (let u = start + 3.5; u < portMid - 7.5; u += 4.6) {
      detail.box(p, u, 3.4, 1.45, .22, 6.8, .22, 0xb8bec2);
      detail.box(p, u, 6.85, 1.45, 1.48, .14, 1.48, 0xd6dce0);
    }
  }

  // Conservatory 4-column Ionic entrance portico & House of Officers 4-column upper portico.
  if ((profile.kind === 'conservatory' || profile.kind === 'officers-house') && portal) {
    const mid = (start + end) / 2, spanW = 10.8;
    const baseColY = profile.kind === 'officers-house' ? ground + 3.8 : ground + .3;
    const colH = profile.kind === 'officers-house' ? 5.6 : splitY - ground - .5;
    for (const frac of [-.42, -.14, .14, .42]) {
      body.box(p, mid + frac * spanW, baseColY + colH / 2, .56, .58, colH, .58, profile.trim);
      detail.box(p, mid + frac * spanW, baseColY + colH - .14, .60, .82, .26, .72, profile.trim);
    }
    body.box(p, mid, baseColY + colH + .32, .54, spanW + .8, .56, 1.12, profile.trim);
  }

  // Universam raised corrugated white fascia parapet + red entrance canopy (96_Улица Ленина 1.jpg).
  if (profile.kind === 'universam' && portal) {
    const mid = (start + end) / 2;
    body.box(p, mid, b.height + .95, .14, end - start, 1.9, .32, profile.wall);
    wallRect(distant, p, start, b.height, end, b.height + 1.9, .10, profile.wall);
    for (let u = start + .8; u < end - .8; u += 1.4) {
      detail.box(p, u, b.height + .95, .31, .08, 1.75, .06, 0xd4d2ca);
    }
    body.box(p, end - 5.2, 2.85, .85, 7.6, .48, 1.7, profile.trim);
  }

  const coursesY = hotel ? [4.28, 5.28, totalH - 3.38, totalH - .33]
    : clinic ? [3.04, 3.25, totalH - .19]
    : splitY > wall.low + .2 ? [splitY - ground, totalH - .24]
    : curtain ? [totalH - .3]
    : [.56, totalH - .26];
  for(const y of coursesY){
    const absY = ground + y;
    if(absY>wall.low+.15&&absY<wall.top-.08){
      body.box(p,(start+end)/2,absY,.06,end-start,.18,hotel?.32:.24,profile.trim);
      wallRect(distant,p,start,absY-.08,end,absY+.08,.096,profile.trim);
    }
  }
}

function addPitchedCap(body: StationMesh, distant: StationMesh, b: Building, tint: number, rise = 1.75) {
  const box = polyBounds(b.rings[0]);
  const w = box.maxX - box.minX, d = box.maxZ - box.minZ;
  if (w < 6 || d < 6) return;
  const cx = (box.minX + box.maxX) / 2, cz = (box.minZ + box.maxZ) / 2;
  const y0 = b.height, y1 = b.height + rise;
  const inset = Math.min(w, d) * .22;
  if (w >= d) {
    const r0 = box.minX + inset, r1 = box.maxX - inset;
    for (const mesh of [body, distant]) {
      mesh.face([[box.minX,y0,box.minZ],[box.maxX,y0,box.minZ],[r1,y1,cz],[r0,y1,cz]], tint);
      mesh.face([[box.maxX,y0,box.maxZ],[box.minX,y0,box.maxZ],[r0,y1,cz],[r1,y1,cz]], tint);
      mesh.face([[box.minX,y0,box.maxZ],[box.minX,y0,box.minZ],[r0,y1,cz]], tint);
      mesh.face([[box.maxX,y0,box.minZ],[box.maxX,y0,box.maxZ],[r1,y1,cz]], tint);
    }
  } else {
    const r0 = box.minZ + inset, r1 = box.maxZ - inset;
    for (const mesh of [body, distant]) {
      mesh.face([[box.minX,y0,box.maxZ],[box.minX,y0,box.minZ],[cx,y1,r0],[cx,y1,r1]], tint);
      mesh.face([[box.maxX,y0,box.minZ],[box.maxX,y0,box.maxZ],[cx,y1,r1],[cx,y1,r0]], tint);
      mesh.face([[box.minX,y0,box.minZ],[box.maxX,y0,box.minZ],[cx,y1,r0]], tint);
      mesh.face([[box.maxX,y0,box.maxZ],[box.minX,y0,box.maxZ],[cx,y1,r1]], tint);
    }
  }
}

function addLandmarkSuperstructures(body: StationMesh, glass: StationMesh, litGlass: StationMesh, detail: StationMesh, distant: StationMesh, profile: Profile, group: Building[]) {
  const main = group[0];
  if (profile.kind === 'pobeda') {
    // Cinema Pobeda (way/94532795, 38_Pobeda.jpg):
    // 1) 8-column Corinthian portico along [-342.68,-11.03] -> [-318.77,-15.87] rising to 10.2 m
    // 2) 13.2 m dark reflective glass cinema hall behind the portico (2GIS corroborated 13.2 m vs OSM 6.4 m).
    const portP = facadeProject([-342.68, -11.03], [-318.77, -15.87], -1);
    const span = Math.hypot(-318.77 + 342.68, -15.87 + 11.03);
    body.box(portP, span / 2, 7.8, -4.8, span + .4, 2.8, 9.6, profile.wall);
    distant.box(portP, span / 2, 7.8, -4.8, span + .4, 2.8, 9.6, profile.wall);
    body.box(portP, span / 2, 9.55, -4.6, span + 1.1, .95, 10.4, profile.trim);
    distant.box(portP, span / 2, 9.55, -4.6, span + 1.1, .95, 10.4, profile.trim);
    for (let i = 0; i < 8; i++) {
      const u = .85 + i * (span - 1.7) / 7;
      body.box(portP, u, 4.55, .15, .74, 8.7, .74, profile.trim);
      detail.box(portP, u, 8.85, .15, 1.02, .42, 1.02, profile.trim);
      detail.box(portP, u, .35, .15, .94, .48, .94, profile.baseColor ?? 0x52504e);
      if (i === 0 || i === 1 || i === 5 || i === 6) {
        const bu = u + (span - 1.7) / 14;
        detail.box(portP, bu, 5.4, .05, 1.45, 4.6, .08, i % 2 === 0 ? 0x9e3b2e : 0x2f5478);
      }
    }
    // Rear 13.2 m dark reflective glass auditorium volume.
    const hallP = facadeProject([-357.5, -1.5], [-299.5, -12.5], -1);
    const hallW = 54.0, hallD = 28.0, hallH = 13.2;
    body.box(hallP, hallW / 2, hallH / 2, -hallD / 2 - 4.5, hallW, hallH, hallD, 0x24313a);
    distant.box(hallP, hallW / 2, hallH / 2, -hallD / 2 - 4.5, hallW, hallH, hallD, 0x24313a);
    for (let c = 0; c < 18; c++) {
      const cu = (c + .5) * hallW / 18;
      wallRect(glass, hallP, cu - 1.25, 6.6, cu + 1.25, 12.8, -4.45, blueGlass[c % blueGlass.length]);
      detail.box(hallP, cu - 1.45, 9.7, -4.42, .08, 6.4, .10, 0x5d6870);
    }
  } else if (profile.kind === 'globus') {
    // Globus Youth Theatre (way/25643017, 34 & 59_Театр Глобус.jpg):
    // Iconic 23.1 m white-marble hyperbolic sailboat fin + asymmetric blue-slate saddle roof + 5 porthole oculi.
    const box = polyBounds(main.rings[0]);
    const cx = (box.minX + box.maxX) / 2, cz = (box.minZ + box.maxZ) / 2;
    const sailP = facadeProject([cx - 22, cz + 8], [cx + 22, cz - 8], 1);
    // Asymmetric blue-slate saddle roof shell rising above the 9.6 m foyer drum.
    body.box(sailP, 22, 11.4, 0, 38, 3.6, 34, 0x4b5c6b);
    distant.box(sailP, 22, 11.4, 0, 38, 3.6, 34, 0x4b5c6b);
    // Towering 23.1 m white-marble triangular sailboat fin with vertical ribs.
    for (let step = 0; step < 7; step++) {
      const y0 = 9.6 + step * 1.92, h = 1.96, w = 28 - step * 3.1;
      body.box(sailP, 18 + step * .8, y0 + h / 2, 0, w, h, 5.4 - step * .35, profile.wall);
    }
    distant.box(sailP, 20, 16.2, 0, 19, 13.4, 4.6, profile.wall);
    for (let r = 0; r < 9; r++) {
      detail.box(sailP, 8 + r * 2.6, 15.2, 2.65, .24, 11.0 - r * .7, .24, profile.trim);
      detail.box(sailP, 8 + r * 2.6, 15.2, -2.65, .24, 11.0 - r * .7, .24, profile.trim);
    }
    for (let o = 0; o < 5; o++) {
      detail.box(sailP, 24 + o * 3.1, 7.2, 17.2, 1.35, 1.35, .18, 0x2c3c48);
    }
  } else if (profile.kind === 'oktyabrskaya') {
    // Hotel Oktyabrskaya penthouse tower shaft (45.8 m) with signature giant circular oculus (PastVu 578599.jpg).
    const box = polyBounds(main.rings[0]);
    const cx = (box.minX + box.maxX) / 2, cz = (box.minZ + box.maxZ) / 2;
    const topP = facadeProject([cx - 5.5, cz + 2.2], [cx + 5.5, cz - 2.2], 1);
    body.box(topP, 5.8, main.height + 3.7, 0, 11.2, 7.4, 8.4, profile.wall);
    distant.box(topP, 5.8, main.height + 3.7, 0, 11.2, 7.4, 8.4, profile.wall);
    body.box(topP, 5.8, main.height + 7.5, 0, 11.8, .32, 9.0, profile.trim);
    const oc: [number, number, number][] = [];
    for (let k = 0; k < 16; k++) {
      const a = k * Math.PI * 2 / 16;
      oc.push(topP(5.8 + 2.1 * Math.cos(a), main.height + 3.8 + 2.1 * Math.sin(a), 4.26));
    }
    litGlass.face(oc, warmLitGlass[0]);
  } else if (profile.kind === 'lenina-tower') {
    // Lenina 12 / Sovetskaya 35 12-storey (38.8 m) corner tower rising from the SW wing (96_Улица Ленина 1.jpg).
    const towP = facadeProject([-301.5, -72.0], [-281.5, -76.2], 1);
    const tw = 20.4, td = 16.2, y0 = main.height, th = 22.8;
    body.box(towP, tw / 2, y0 + th / 2, -td / 2, tw, th, td, 0xd8c89e);
    distant.box(towP, tw / 2, y0 + th / 2, -td / 2, tw, th, td, 0xd8c89e);
    body.box(towP, 2.2, y0 + th / 2 + .8, -td / 2, 4.4, th + 1.6, td + .6, 0xebe8df);
    for (let r = 0; r < 7; r++) {
      const ry = y0 + 1.6 + r * 3.1;
      for (let c = 0; c < 4; c++) {
        const cu = 6.2 + c * 3.3;
        wallRect(r % 3 === c % 2 ? litGlass : glass, towP, cu - 1.2, ry - .85, cu + 1.2, ry + .85, .08, r % 3 === c % 2 ? warmLitGlass[1] : blueGlass[2]);
        detail.box(towP, cu, ry - 1.05, .42, 2.8, .56, .78, 0xcab47c);
      }
    }
  } else if (profile.kind === 'clock-house') {
    // Constructivist Clock House (way/36917868, Krasny Prospekt 11): square corner rooftop clock tower + dial.
    const box = polyBounds(main.rings[0]);
    const clkP = facadeProject([box.maxX - 9, box.minZ + 2], [box.maxX - 1, box.minZ + 2], -1);
    body.box(clkP, 4, main.height + 3.4, -4, 7.6, 6.8, 7.6, profile.trim);
    distant.box(clkP, 4, main.height + 3.4, -4, 7.6, 6.8, 7.6, profile.trim);
    const dial: [number, number, number][] = [];
    for (let k = 0; k < 12; k++) {
      const a = k * Math.PI * 2 / 12;
      dial.push(clkP(4 + 1.55 * Math.cos(a), main.height + 4.1 + 1.55 * Math.sin(a), .08));
    }
    litGlass.face(dial, 0xf5ecd2);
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
    // 4 white flagpoles in front of Marriott SE porte-cochere (53_Novosibirsk Marriott Hotel 01.jpg).
    for(const fIdx of [-1.5,-.5,.5,1.5]){
      detail.box(p,mid+fIdx*1.85,3.8,3.45,.055,7.6,.055,0xeaeae6);
    }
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
  if (profile.label === undefined) return;
  const y=hotel?3.96:height-.86;
  const dimension=hotel?Math.min(width*.46,4.8):Math.min(width+2,7.4);
  const row=profile.label, top=1-(row*48+4)/96,bottom=1-(row*48+44)/96;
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
  const plasterMat = new T.MeshLambertMaterial({ name: 'Central frontage plaster', vertexColors: true, side: T.DoubleSide, map: plaster });
  const brickMat = new T.MeshLambertMaterial({ name: 'Central frontage brick', vertexColors: true, side: T.DoubleSide, map: brick });
  const plainMat = new T.MeshLambertMaterial({ name: 'Central frontage sash and trim', vertexColors: true, side: T.DoubleSide });
  const litMat = new T.MeshLambertMaterial({ name: 'Central frontage night windows', vertexColors: true, side: T.DoubleSide });
  litMat.emissive.setHex(0xffcc8e);
  litMat.emissiveIntensity = 0;
  litMat.userData.nightEmission = 0.78;
  const signMat = new T.MeshLambertMaterial({
    name: 'Central frontage period sign', vertexColors: true, side: T.DoubleSide, map: atlas,
    alphaTest: .25, alphaToCoverage: true,
  });
  const useShared = (mesh: T.Mesh<T.BufferGeometry, T.Material>, shared: T.MeshLambertMaterial) => {
    mesh.material.dispose();
    mesh.material = shared;
    return mesh;
  };
  const {walls,roofs}=genericBuildingSurfaces(buildings);
  return profiles.flatMap(profile=>{
    const group=buildings.filter(b=>profile.ids.includes(b.id));
    if(!group.length)return [];
    const body=new StationMesh(),glass=new StationMesh(),litGlass=new StationMesh(),detail=new StationMesh(),sign=new StationMesh(),distant=new StationMesh();
    const selected=walls.filter(w=>profile.ids.includes(buildings[w.index].id));
    const portal=closestFace(selected,buildings,profile.aim,group[0].id);
    for(const w of selected){
      const b=buildings[w.index], project=view(w,b);
      facade(body,glass,litGlass,detail,distant,project,w,b,profile,w===portal);
      if(w===portal&&(profile.label!==undefined||profile.kind==='hotel'||profile.kind==='clinic')){
        entry(detail,sign,distant,project,w,b.height,profile);
      }
    }
    const rTint = profile.hipRoofColor ?? roofGray;
    for(const r of roofs.filter(r=>profile.ids.includes(buildings[r.index].id))){
      roof(body,r.rings,r.height,rTint);
      roof(distant,r.rings,r.height,rTint);
    }
    if (profile.hipRoofColor) {
      addPitchedCap(body, distant, group[0], profile.hipRoofColor, group[0].height > 18 ? 1.85 : 1.45);
    }
    addLandmarkSuperstructures(body, glass, litGlass, detail, distant, profile, group);

    const isBrick = ['brick','officers-house','buzolina','oktyabrskaya','centralnaya'].includes(profile.kind);
    const mass=new T.Group(), near=new T.Group();
    mass.name='Opera perimeter · '+profile.name;
    near.name=mass.name+' close details';
    mass.add(useShared(body.finish(mass.name+' masonry'), isBrick ? brickMat : plasterMat));
    const glassMesh = glass.finish(mass.name+' sash and projections');
    if (glassMesh.geometry.index!.count) mass.add(useShared(glassMesh, plainMat));
    else { glassMesh.material.dispose(); glassMesh.geometry.dispose(); }
    const litMesh = litGlass.finish(mass.name+' night windows');
    if (litMesh.geometry.index!.count) mass.add(useShared(litMesh, litMat));
    else { litMesh.material.dispose(); litMesh.geometry.dispose(); }

    const close=detail.finish(near.name);
    if(close.geometry.index!.count)near.add(useShared(close, plainMat));
    else { close.material.dispose(); close.geometry.dispose(); }
    if(portal&&profile.label!==undefined){
      const label=sign.finish(mass.name+' period sign');
      if(label.geometry.index!.count) mass.add(useShared(label, signMat));
      else { label.material.dispose(); label.geometry.dispose(); }
    }
    const far=useShared(distant.finish(mass.name+' distant frontage'), plainMat);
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
