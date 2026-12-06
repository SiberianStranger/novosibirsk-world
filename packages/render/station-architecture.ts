import * as T from 'three';
import { insideSurface, type Building, type Point, type Square, type StreetMap } from '../world/area';
import { metroBuildingOpenings, metroStationOpeningEdge } from '../world/metro-entrances';
import { mainRailwayStationId, suburbanRailwayStationId } from '../world/station-corridor';
import { genericBuildingSurfaces, type WallStrip } from './generic-buildings';
import { facadeProject, stationGrain, StationLettering, StationMesh, wallRect, type FaceProject } from './station-mesh';
import { buildSuburbanStationComplex, makeRailwayArchitecture, railStationFront } from './station-railway';
import { measuredStationElevation, type StationElevation } from './station-facade-measurements';

type Style = 'ribbon' | 'pilasters' | 'residence' | 'brick' | 'panel' | 'hotel' | 'shop' | 'glazed' | 'corner' | 'masonry' | 'railway';
type Frontage = {
  ids: string[]; name: string; style: Style; wall: number; trim: number; base: number;
  pitch: number; road?: Point; labels?: [string, number][];
};
const frontages: Frontage[] = [
  { ids:['29110534','62190684'],name:'Sovetskaya 20',style:'masonry',wall:0xb7aa90,trim:0xc9c1af,base:0xa4947e,pitch:3.35,road:[-266,-268],
    labels:[['АПТЕКА',0x365b50],['MUNZ',0x473a31]] },
  { ids:['256315024'],name:'BCS · Sovetskaya 37',style:'ribbon',wall:0x909c9e,trim:0xb7c3c4,base:0x6b7476,pitch:1.34,road:[-332,-288],
    labels:[['In love',0xd4d5cd],['КОФЕ БРЮТ',0x142b4b],['КУЛИКОВСКИЙ',0x543044],['KUZINA',0x27352e],['ИКОРНАЯ ЛАВКА',0x203b63],['Monro',0xb44334]] },
  { ids:['53060222'],name:'BCS west retail wing',style:'shop',wall:0x7f8c90,trim:0xb1b9b6,base:0x434e50,pitch:3.3,road:[-362,-297],
    labels:[['DOSKI',0x303b40],['PEOPLE’S',0x553736]] },
  { ids:['29161071'],name:'Vokzalnaya Magistral 19',style:'masonry',wall:0x998b74,trim:0xb6a791,base:0x766451,pitch:3.52,road:[-343,-286],
    labels:[['Ателье',0x36363a],['КОФЕ',0x474141],['ПРОДУКТЫ',0x686c58]] },
  { ids:['29110344'],name:'West Siberian Railway · Vokzalnaya 14',style:'pilasters',wall:0xd8ca96,trim:0xe4e0d1,base:0x9c4c38,pitch:3.65,road:[-455,-331] },
  { ids:['52078726'],name:'Vokzalnaya Magistral 14/2 tower',style:'glazed',wall:0x8a9da2,trim:0xb7c6c8,base:0x596970,pitch:2.35,road:[-455,-331] },
  { ids:['124087636'],name:'Vokzalnaya Magistral 15',style:'masonry',wall:0xac9a75,trim:0xc9bda1,base:0x8e4f44,pitch:3.85,road:[-469,-325] },
  { ids:['124087635'],name:'Vokzalnaya Magistral 13',style:'residence',wall:0xb5a17b,trim:0xd1c3a8,base:0x6e5140,pitch:3.58,road:[-543,-362],
    labels:[['Gipfel',0x274969],['АПТЕКА',0x2659a1]] },
  { ids:['52078722','476207207','476207208'],name:'West Siberian Railway · Vokzalnaya 12',style:'pilasters',wall:0xcdcec4,trim:0xe1e1d7,base:0x934739,pitch:3.47,road:[-615,-379] },
  { ids:['52078698'],name:'Vokzalnaya Magistral 10',style:'brick',wall:0xa45138,trim:0xb89172,base:0x6d3d31,pitch:3.52,road:[-730,-422] },
  { ids:['48119749'],name:'Bonanza · Vokzalnaya 10/1',style:'shop',wall:0x4e4b48,trim:0x817c72,base:0x454140,pitch:4,road:[-729,-420],
    labels:[['DUDNIK',0x5e3c30],['BellaMia',0x584548],['Milavitsa',0x992e3e],['ПЛАНЕТА ЗДОРОВЬЯ',0x3f6345]] },
  { ids:['121153866','29110432'],name:'Vokzalnaya Magistral 5 and adjoining apartments',style:'panel',wall:0xb3ada0,trim:0xc8c4b9,base:0x666662,pitch:3.72,road:[-978,-500] },
  { ids:['52078495','52078716','52078701','52078702','52078707','52078692','52078693','52078719','45017419'],
    name:'Vokzalnaya Magistral 4–8 residential terraces',style:'panel',wall:0x9a9991,trim:0xbebdb5,base:0xa05f48,pitch:3.28,road:[-1005,-520] },
  { ids:['45017416','52078715','52078700','52078718'],name:'Vokzalnaya Magistral 4А–8Б commercial podiums',
    style:'shop',wall:0x7d7970,trim:0xb4aca0,base:0x494b4b,pitch:4.2,road:[-1009,-524],
    labels:[['ПРОДУКТЫ',0x466b40],['АПТЕКА',0x375d70],['ФЛАГМАН',0x563d34]] },
  { ids:['89459496'],name:'Marins Park Hotel',style:'hotel',wall:0xa4aeb1,trim:0xc4cace,base:0x535c62,pitch:2.27,road:[-1350,-674] },
  { ids:['121153930','89459500'],name:'Marins Park Hotel street podium',style:'shop',wall:0x665a55,trim:0xa4afb1,base:0x363d41,pitch:3.65,
    road:[-1350,-674],labels:[['Marins Park Hotel',0x394b57],['HOTEL',0x27393b],['РЕСТОРАН',0x4a3833]] },
  { ids:['121153926','121153967'],name:'Square south retail perimeter',style:'shop',wall:0xa25248,trim:0xb7a79b,base:0x514744,pitch:3.55,
    road:[-1300,-690],labels:[['МОНРО',0xad2c31],['МАГНИТ',0xa92832]] },
  { ids:['226082645'],name:'Apelsin · Square north retail perimeter',style:'glazed',wall:0xc5c6bd,trim:0xd4d5ca,base:0x596367,pitch:3.05,road:[-1370,-740] },
  { ids:['45017420'],name:'Garin-Mikhailovsky Square 2',style:'masonry',wall:0x858479,trim:0xaaa598,base:0x616158,pitch:3.5,road:[-1326,-594],
    labels:[['ВТБ',0x24476d],['КАФЕ',0x3d4238]] },
  { ids:['52078535'],name:'Northern station-square residential perimeter',style:'masonry',wall:0x898379,trim:0xa9a293,base:0x6a6159,pitch:3.7,road:[-1474,-753] },
  { ids:['48119746'],name:'Chelyuskintsev 86 corner',style:'corner',wall:0xd1d0c6,trim:0xefede3,base:0x555c63,pitch:3.78,road:[-1409,-800] },
  { ids:['48119748'],name:'Chelyuskintsev residential wing',style:'masonry',wall:0x9d9078,trim:0xbab2a4,base:0x776d5c,pitch:3.37,
    road:[-1409,-800] },
  { ids:[mainRailwayStationId.slice(4),'1255637747','1255637748','1255637749','120279400','91275201','91275241','91275225','91275217',
    '1256577495','1256577494','1257367801','1257367802'],name:'Novosibirsk-Glavny main building',
    style:'railway',wall:0x70bdb3,trim:0xe5e2d4,base:0x696d69,pitch:3.95,road:[-1450,-703] },
  { ids:[suburbanRailwayStationId.slice(4),'1255699238','1255699239','1255699240','1255699241','1255699242','1255699243','1255699244','1255699639','453032359','457377350'],
    name:'Novosibirsk-Glavny suburban terminal',style:'railway',wall:0x67bfb2,trim:0xefede4,base:0x363b3e,pitch:3.4,road:[-1457,-624] },
];
const byId = new Map(frontages.flatMap(f => f.ids.map(id => ['way/'+id,f] as const)));
export const stationArchitectureIds: ReadonlySet<string> = new Set(byId.keys());

const glazing = [0x2b424b,0x46606d,0x596d74,0x35474f,0x6f858b,0x46515a,0x818581,0x516779];
const neutral = [0xb6b1a4,0x98958d,0x8d7968,0xc7c7bd,0x9d9e94,0x827771];
const railDark = 0x405051;

function variation(x: number, a: number, b: number) {
  return Math.abs(Math.imul(Math.round(x * 37) + a * 661, 16807) + Math.imul(b + 253, 48271)) % 101;
}

function glass(body: StationMesh, detail: StationMesh, p: FaceProject, u: number, y: number,
  width: number, height: number, frame: number, code: number, v = .014, bars = true) {
  const x0 = u-width/2, x1 = u+width/2, y0 = y-height/2, y1 = y+height/2;
  const rim = Math.min(.105, width*.10);
  wallRect(body,p,x0,y0,x1,y1,v,frame);
  wallRect(body,p,x0+rim,y0+rim,x1-rim,y1-rim,v+.006,glazing[code%glazing.length]);
  if (bars) {
    wallRect(body,p,u-.027,y0+rim,u+.027,y1-rim,v+.01,frame);
    if (code%4 === 0) wallRect(body,p,x0+rim,y+.12,x1-rim,y+.16,v+.01,frame);
    detail.box(p,u,y0-.04,v+.07,width+.14,.09,.15,frame);
  }
  if (code%7 === 0 && width > .9) {
    wallRect(detail,p,u+.055,y0+rim,u+.32,y1-rim,v+.009,0x9b9f93);
  }
}

function balcony(body: StationMesh, detail: StationMesh, p: FaceProject, u: number, y: number,
  w: number, h: number, stone: number, code: number) {
  const slab = y-h*.42, depth = .93 + (code%3)*.17, solid = neutral[code%neutral.length];
  const l=u-w/2, r=u+w/2;
  for (const s of [slab-.09,slab+.09]) body.face([p(l,s,0),p(l,s,depth),p(r,s,depth),p(r,s,0)],stone);
  wallRect(body,p,l,slab-.09,r,slab+.09,depth,stone);
  for (const x of [l,r]) body.face([p(x,slab-.09,0),p(x,slab-.09,depth),
    p(x,slab+.93,depth),p(x,slab+.93,0)],solid);
  wallRect(body,p,l,slab+.09,r,slab+.88,depth,solid);
  detail.box(p,u,slab+.91,depth,w+.06,.07,.14,railDark);
  if (code%5 !== 0) {
    glass(body,detail,p,u,y+h*.22,w-.16,h*.67,solid,code,depth+.045,false);
    for (let i = 1; i < 4; i++) wallRect(body,p,u-w/2+w*i/4-.025,slab+.91,u-w/2+w*i/4+.025,y+h*.55,depth+.059,0xc5c5bc);
  } else for (let i = 1; i < 7; i++) detail.box(p,u-w/2+w*i/7,slab+.76,depth,.028,.38,.037,railDark);
}

function distantWindows(mesh: StationMesh,p: FaceProject,f: Frontage,w: WallStrip,b: Building,grade: number) {
  const levels=b.levels ?? Math.max(1,Math.round((b.height-b.baseHeight)/3.2));
  const height=(b.height-b.baseHeight)/levels;
  const ribbon=f.style==='ribbon'||f.style==='glazed';
  const start=w.length*w.start,end=w.length*w.end;
  const bays=Math.max(1,Math.round(w.length/f.pitch)), pitch=w.length/bays;
  if(w.length<1.3)return;
  for(let row=0;row<levels;row++){
    const y0=b.baseHeight+height*(row+.29),y1=y0+height*(ribbon?.59:.48);
    if(y0<w.low+.02||y1>w.top-.03)continue;
    if(ribbon)wallRect(mesh,p,start,grade+y0,end,grade+y1,.018,0x667e89);
    else for(let i=0;i<bays;i++){
      const u=(i+.5)*pitch, half=pitch*(f.style==='hotel'?.34:.29);
      if(u-half<start||u+half>end)continue;
      wallRect(mesh,p,u-half,grade+y0,u+half,grade+y1,.018,glazing[variation(w.a[0],i,row)%glazing.length]);
    }
  }
}

function roofSurface(mesh: StationMesh, rings: Point[][], y: number, tint: number) {
  const loops = rings.map(ring => ring.slice(0,-1).map(([x,z]) => new T.Vector2(x,z)));
  const vertices = loops.flat();
  for (const face of T.ShapeUtils.triangulateShape(loops[0],loops.slice(1))) {
    mesh.face(face.slice().reverse().map(i => [vertices[i].x,y,vertices[i].y]),tint);
  }
}

function shellWall(skin: StationMesh, p: FaceProject, b: [number,number,number,number], grade: number, front: Frontage, w: WallStrip) {
  const [l,r,lo,hi] = b, plinth = front.style === 'pilasters' ? 3.42 : front.style === 'railway' ? 1.08 : .74;
  wallRect(skin,p,l,lo,r,Math.min(hi,grade+plinth),0,front.base);
  wallRect(skin,p,l,Math.max(grade+plinth,lo),r,hi,0,front.wall);
  if (hi >= grade+w.height-.04) wallRect(skin,p,l,hi-.20,r,hi+.025,.015,front.trim);
}

function drawStorefront(body: StationMesh, near: StationMesh, lettering: StationLettering, p: FaceProject,
  f: Frontage, w: WallStrip, grade: number, towardStreet: boolean) {
  const start = w.start*w.length, end = w.end*w.length, width = end-start;
  const fascia = grade+(f.style==='shop' ? Math.min(w.height-.15,3.06) : Math.min(w.height-.15,3.82));
  if (!towardStreet || w.low > .4 || w.top + grade < fascia || width < 2.6) return;
  const count = Math.max(1,Math.round(width/(f.style==='ribbon'?8.6:6.1))), bay = width/count;
  for (let i=0;i<count;i++) {
    const u = start+bay*(i+.5), [label,labelColor] = f.labels?.[i % f.labels.length] ?? ['',0x465050];
    const facadeHeight = fascia-grade;
    const windowHeight = facadeHeight-.88;
    const depth = f.style==='shop' ? .2 : .045;
    glass(body,near,p,u,grade+.14+windowHeight/2,bay-.37,windowHeight,0x797f79,i+8,depth,false);
    for (const k of [1,2,3,4]) wallRect(body,p,u-bay*.5+k*bay*.20-.035,grade+.26,u-bay*.5+k*bay*.20+.035,
      fascia-.44,depth+.013,0x747f7d);
    body.box(p,u,fascia-.15,depth,bay-.14,.48,.19,labelColor);
    if (label) lettering.place(label,labelColor>0xc00000 ? '#273131' : '#f2ede1',p,u,fascia-.14,bay*.82,.48,depth+.11);
    if (i%3===1) {
      body.box(p,u,fascia-.59,.45,bay*.82,.12,.91,0x3d4952);
      body.box(p,u,grade+.08,.27,bay*.91,.16,.56,0x9b9690);
    }
  }
}

function drawRows(body: StationMesh, near: StationMesh, p: FaceProject, f: Frontage, w: WallStrip, b: Building,
  grade: number, towards: boolean) {
  const lo = w.low+grade, hi = w.top+grade, start = w.start*w.length, end = w.end*w.length;
  const levels = b.levels ?? Math.max(1,Math.round((b.height-b.baseHeight)/3.2));
  const step = (b.height-b.baseHeight)/levels;
  const cols = Math.max(1,Math.round(w.length/f.pitch)), bay = w.length/cols;
  const residential = f.style==='residence' || f.style==='panel';
  const ribbon = f.style==='ribbon', glazed = f.style==='glazed', pilasters = f.style==='pilasters', hotel = f.style==='hotel';
  const corner=f.style==='corner';
  if (w.length<1.28 || levels<1) return;
  for (let row=0; row<levels; row++) {
    if (row===0 && towards && f.labels && (ribbon || residential || f.style==='masonry' || f.style==='shop')) continue;
    if (f.style==='shop' && (row===0 || b.height<4)) continue;
    const line = grade+b.baseHeight+step*(row+.56), height = Math.min(2.65,step * (ribbon?.48:glazed||corner?.77:pilasters?.56:hotel?.45:.48));
    if (line-height/2 < lo+.14 || line+height/2 > hi-.19) continue;
    if (ribbon) {
      wallRect(body,p,start,line-height/2-.1,end,line+height/2+.1,.009,0x657780);
      wallRect(body,p,start,line-height/2-.14,end,line-height/2-.065,.022,0x4d5658);
    }
    if (f.style==='panel' || hotel || glazed) wallRect(body,p,start,line-step*.52,end,line-step*.52+.035,.013,0x777d7d);
    for (let col=0; col<cols; col++) {
      const u = (col+.5)*bay, style = variation(w.a[0],col,row);
      const wWindow = bay * (ribbon?.94:glazed?.91:corner?.65:pilasters?.58:hotel?.62:.58);
      if (u-wWindow/2 < start || u+wWindow/2 > end) continue;
      if (glazed && row!==0 && style%21===0) continue;
      glass(body,near,p,u,line,wWindow,height,f.trim,style,.020,!ribbon&&!hotel&&!glazed);
      if (residential && towards && row>0 && col%5!==2 && (col%5===0 || col%5===1) && style%9!==1 && bay>2.5)
        balcony(body,near,p,u,line,bay*.86,step,f.trim,style);
      if ((ribbon && style%5===0 || f.style==='masonry' && row>0 && style%7===0) && towards) {
        near.box(p,u+.18,line-height*.5-.18,.15,.62,.43,.34,0x9da19c);
        wallRect(near,p,u-.09,line-height*.5-.31,u+.10,line-height*.5-.12,.329,0x585f5d);
      }
      if (f.style==='panel' && row===levels-1 && col%7===0 && u+.63<end)
        body.box(p,u,line+step*.75,-.62,1.7,1,2.1,f.base);
    }
  }
  if (pilasters || f.style==='brick') {
    for (let u=0;u<end-.14;u+=bay) {
      if (u<start+.1 || hi-lo<3) continue;
      const low = Math.max(lo,grade+(pilasters?3.4:3.12));
      body.box(p,u,(low+hi-.2)/2,.095,pilasters?.56:.38,hi-.2-low,.24,pilasters?f.trim:0x9a4935);
    }
  }
  if (f.style==='masonry' || f.style==='brick' || pilasters || corner) for (const y of [grade+3.34,grade+b.height-.64,grade+b.height-.19]) {
    if (y>lo+.05 && y<hi) body.box(p,(start+end)/2,y,.055,end-start,.13,.22,f.trim);
  }
}

function measuredRows(body: StationMesh, near: StationMesh, distant: StationMesh, lettering: StationLettering,
  p: FaceProject, f: Frontage, w: WallStrip, grade: number, elevation: StationElevation) {
  const [x,,z]=p(0,0,0), [rx,,rz]=p(w.length,0,0), [ox,,oz]=p(0,0,1);
  const reversed=(rx-x)*(oz-z)<(rz-z)*(ox-x);
  const [from,to]=elevation.run ?? [0,1000];
  const along=(x:number)=>w.length*(reversed?(to-x):(x-from))/(to-from);
  const y=(t:number)=>grade+w.height*(1-t/1000);
  const left=w.start*w.length, right=w.end*w.length;
  const lower=grade+w.low, upper=grade+w.top;
  const rectangle=(l:number,t:number,r:number,b:number)=>{
    const a=along(l), c=along(r);
    return [Math.max(left,Math.min(a,c)),Math.max(lower,y(b)),
      Math.min(right,Math.max(a,c)),Math.min(upper,y(t))] as const;
  };
  for(const {vertical:[head,sill],openings} of elevation.courses){
    for(const [l,r,lights=1,railing] of openings){
      const [a,b,c,d]=rectangle(l,head,r,sill);
      if(c-a<.045||d-b<.09)continue;
      const centre=(a+c)/2, height=d-b, wide=c-a;
      const pane=glazing[(Math.round(l*13+head*31))%glazing.length];
      wallRect(distant,p,a,b,c,d,.018,pane);
      wallRect(body,p,a,b,c,d,.024,f.trim);
      const frame=Math.min(.053,wide*.095,height*.10);
      wallRect(body,p,a+frame,b+frame,c-frame,d-frame,.028,pane);
      for(let n=1;n<lights;n++){
        const u=along(l+(r-l)*n/lights);
        if(u>a+frame&&u<c-frame)wallRect(body,p,u-.019,b+frame,u+.019,d-frame,.034,f.trim);
      }
      if(railing && height>.4){
        // Solid balcony fronts mask part of the tall opening only where the
        // photo shows a balcony stack. Sash dimensions remain unchanged.
        const deck=b+.04, depth=railing==='open'?.88:1.02;
        body.box(p,centre,deck-.09,depth/2,wide+.13,.18,depth,f.trim);
        wallRect(body,p,a,deck,c,deck+.48,depth,f.trim);
        if(railing==='glazed')wallRect(body,p,a,deck+.49,c,d,depth+.023,0x616e71);
        else for(let n=1;n<7;n++){
          const u=a+wide*n/7;
          wallRect(near,p,u-.018,deck+.48,u+.018,deck+.85,depth+.026,railDark);
        }
      }
    }
  }
  for(const [l,r] of elevation.stripPiers??[]){
    const [a,b,c,d]=rectangle(l,214,r,788);
    if(c>a&&d>b)body.box(p,(a+c)/2,(b+d)/2,.10,c-a,d-b,.24,f.trim);
  }
  for(const {glass:[l,t,r,b],sign,label,tint=0x52534e} of elevation.shops??[]){
    const [a,low,c,top]=rectangle(l,t,r,b);
    if(c-a>.05&&top-low>.09){
      wallRect(body,p,a,low,c,top,.048,0x394a4d);
      wallRect(distant,p,a,low,c,top,.018,0x435257);
      for(let x=l+23;x<r-2;x+=23){
        const post=along(x);
        if(post>a+.04&&post<c-.04)wallRect(body,p,post-.028,low,post+.028,top,.06,0x777f77);
      }
    }
    if(!sign)continue;
    const [sl,st,sr,sb]=sign;
    const [sa,slo,sc,shi]=rectangle(sl,st,sr,sb);
    if(sc-sa<.05||shi-slo<.05)continue;
    wallRect(body,p,sa,slo,sc,shi,.065,tint);
    wallRect(distant,p,sa,slo,sc,shi,.021,tint);
    if(label&&sl>=from&&sr<=to&&Math.abs(sc-sa-Math.abs(along(sr)-along(sl)))<.03){
      lettering.place(label,tint>0xc00000?'#313631':'#f2eee6',p,(sa+sc)/2,(slo+shi)/2,
        (sc-sa)*.89,(shi-slo)*.92,.079);
    }
  }
}

function streetElevations(body: StationMesh, near: StationMesh, distant: StationMesh, lettering: StationLettering, surface: StationMesh,
  b: Building, grade: number, f: Frontage, w: WallStrip) {
  const probe = facadeProject(w.a,w.b);
  const mid = w.length*(w.start+w.end)/2, [px,,pz]=probe(mid,0,.18);
  const p = insideSurface(px,pz,b) ? facadeProject(w.a,w.b,-1) : probe;
  const [x,,z] = p(mid,0,0), [a,,c] = p(mid,0,1);
  const facing = Boolean(f.road && (f.road[0]-x)*(a-x)+(f.road[1]-z)*(c-z)>0);
  const bounds: [number,number,number,number] = [w.start*w.length,w.end*w.length,w.low+grade,w.top+grade];
  const opening = metroBuildingOpenings.get(b.id);
  const [left,right,low,high] = bounds;
  if (opening && low < opening.top) {
    const cut = metroStationOpeningEdge(opening, w.a, w.b).map(({from,to,arch}) => ({
      left: Math.max(left, from*w.length), right: Math.min(right, to*w.length), arch,
    })).filter(part => part.left < part.right);
    if (cut.some(part => part.arch)) {
      if (high > opening.top) shellWall(surface,p,[left,right,opening.top,high],grade,f,w);
      for (const part of cut) if (!part.arch)
        shellWall(surface,p,[part.left,part.right,low,Math.min(high,opening.top)],grade,f,w);
      return;
    }
  }
  shellWall(surface,p,bounds,grade,f,w);
  const railMain = f.ids.includes(mainRailwayStationId.slice(4));
  const railSub = f.ids.includes(suburbanRailwayStationId.slice(4));
  if (railMain || railSub) {
    railStationFront(body,near,lettering,p,b,w,grade,[x,z],facing,railMain);
    return;
  }
  const measured=measuredStationElevation(b.id,w.a,w.b);
  if(measured)measuredRows(body,near,distant,lettering,p,f,w,grade,measured);
  else {
    distantWindows(distant,p,f,w,b,grade);
    drawRows(body,near,p,f,w,b,grade,facing);
    drawStorefront(body,near,lettering,p,f,w,grade,facing);
  }
  const [l,r] = bounds, wide = r-l;
  if (f.style==='corner' && w.top>=b.height-.12 && wide>12) {
    const atCorner=(a:Point)=>Math.hypot(a[0]+1394.57,a[1]+819.06)<.05;
    const axis=atCorner(w.a) ? l+1.75 : atCorner(w.b) ? r-1.75 : undefined;
    if (axis!==undefined) {
      body.box(p,axis,grade+4.35,-.89,3.04,8.7,2.52,f.trim);
      glass(body,near,p,axis,grade+4.32,2.38,7.12,0x8394a3,3,.453);
      for (const j of [-1.37,1.37]) body.box(p,axis+j,grade+4.8,.39,.18,9.6,.28,f.trim);
      body.box(p,axis,grade+8.45,.38,2.18,.31,.32,0xaab3b3);
    }
  }
  if (!facing || w.top < b.height-.12 || wide < 12 || b.height<11) return;
  if (f.style==='ribbon' && wide>24) {
    body.box(p,mid,grade+b.height+.32,.08,wide-.8,.11,.22,0x7a8d98);
    for(let j=l+1;j<r;j+=3.1) near.box(p,j,grade+b.height+.76,.08,.07,.85,.09,0x68767d);
    lettering.place('ФИНАНСОВАЯ ГРУППА БКС','#263c66',p,mid,grade+b.height+1.06,wide*.86,1.72,.145);
  }
  if (f.name==='Vokzalnaya Magistral 15' && wide>27) {
    body.box(p,mid,grade+2.45,.1,5.6,4.9,.22,0x965f50);
    for (const k of [-1,1]) glass(body,near,p,mid+k*.88,grade+1.36,1.27,2.55,0x6f5749,k+10,.24,false);
    glass(body,near,p,mid,grade+4,1.75,1.17,f.trim,12,.24);
  }
  if (f.style==='pilasters' && wide>17) {
    lettering.place('ЗАПАДНО-СИБИРСКАЯ ЖЕЛЕЗНАЯ ДОРОГА','#625331',p,mid,grade+b.height-.88,wide*.91,.96,.066);
    lettering.place('РЖД','#b32e30',p,mid,grade+b.height+.46,4.3,1.13,.11);
  }
  if (f.style==='hotel' && wide>30) {
    for(let j=l+1;j<r;j+=3) near.box(p,j,grade+b.height+.55,.02,.045,.94,.05,f.trim);
    lettering.place('Marins Park Hotel','#263f6c',p,mid,grade+4.5,wide*.66,2.15,.16,'italic 700 40px Georgia');
  }
  if (f.style==='brick' && wide>16) {
    const h=grade+b.height;
    for(let u=l+Math.min(4,wide*.2);u<r-2;u+=12.1)
      body.box(p,u,h+.57,-1.98,Math.min(5.2,r-u),1.14,3.4,0x94513d);
  }
  if (f.name==='Garin-Mikhailovsky Square 2' && wide>24) {
    const axis = l+Math.min(wide*.27,13), crown = grade+b.height;
    for (let j=-3;j<=3;j++) near.box(p,axis+j*2.4,crown-5.4,.21,.54,7.7,.44,f.trim);
    body.face([p(axis-9,crown,.28),p(axis+9,crown,.28),p(axis,crown+2.47,.28)],f.trim);
    body.box(p,axis,crown-.12,.24,18.2,.24,.62,0x81796b);
  }
}

export async function makeStationArchitecture(world: Square, map: StreetMap, yieldIfBusy: () => Promise<void> | undefined,
  authoredBuildings: ReadonlySet<string>) {
  const root = new T.Group(), lettering = new StationLettering(), replacedIds = new Set<string>();
  root.name = 'Railway station corridor buildings';
  const stone=stationGrain('plaster'), brick=stationGrain('brick');
  const detail: { near: T.Mesh; body: T.Mesh; far: T.Mesh; center: T.Vector3; railway: boolean; radius: number }[] = [];
  for (const f of frontages) {
    const buildings = world.buildings.filter(b => !authoredBuildings.has(b.id) && byId.get(b.id) === f);
    if (!buildings.length) continue;
    const pause = yieldIfBusy(); if (pause) await pause;
    buildings.forEach(b=>replacedIds.add(b.id));
    const skin = new StationMesh(), body = new StationMesh(), near = new StationMesh(), top = new StationMesh(), distant = new StationMesh();
    const grade = buildings.map(b=>map.elevation(...b.rings[0][0]));
    if (f.ids.includes(suburbanRailwayStationId.slice(4))) {
      buildSuburbanStationComplex(skin, body, near, top, distant, lettering);
    } else {
      const { walls, roofs } = genericBuildingSurfaces(buildings);
      for (const w of walls) streetElevations(body,near,distant,lettering,skin,buildings[w.index],grade[w.index],f,w);
      if (f.style==='railway') buildings.forEach((b,i)=>makeRailwayArchitecture(body,near,lettering,b,grade[i]));
      for (const r of roofs) roofSurface(top,r.rings,r.height+grade[r.index],f.style==='railway' ? 0x5b7774 : 0x666965);
    }
    const shell = skin.finish(f.name+' exterior',f.style==='brick' ? brick : stone);
    const structures = body.finish(f.name+' windows and structure');
    const fine = near.finish(f.name+' close details');
    const roof = top.finish(f.name+' roof');
    const far = distant.finish(f.name+' distant windows');
    shell.castShadow = true; roof.castShadow = true;
    far.visible=false;
    root.add(shell,structures,roof,fine,far);
    const sphere=shell.geometry.boundingSphere!;
    detail.push({near:fine,body:structures,far,center:sphere.center,railway:f.style==='railway',radius:sphere.radius});
  }
  root.add(lettering.finish('Station corridor attached lettering'));
  return {root,replacedIds,update(x: number,z: number) {
    for (const {near,body,far,center,railway,radius} of detail) {
      const distance=Math.max(0,Math.hypot(x-center.x,z-center.z)-Math.min(100,radius*.42));
      near.visible=distance<(near.visible?158:146);
      body.visible=railway||distance<(body.visible?248:231);
      far.visible=!body.visible;
    }
  }};
}
