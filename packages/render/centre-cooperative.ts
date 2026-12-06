import * as T from 'three';
import { box, quad, steps, type CentreFace, type CentreWork } from './centre-elevations';
import { StoneFacade, type FacadeOpening, type FacadeRect } from './centre-stone-facades';
import { cooperativeAvenue, cooperativeSquare, type OrielSurvey } from './centre-cooperative-measurements';

const balcony = new T.MeshStandardMaterial({name:'Co-operative balcony slab',color:0x8e908b,roughness:.87});
const guard = new T.MeshStandardMaterial({name:'Co-operative open steel balcony railing',color:0x555c5b,roughness:.65});

function sliced(f: CentreFace, start: number, stop: number, total: number): CentreFace {
  const span = f.span * (stop-start) / total;
  const offset = ((start+stop)/2/total-.5) * f.span;
  const [cx,,cz] = f.at(offset,0,0);
  return {span,cx,cz,yaw:f.yaw,at:(u,y,d)=>f.at(u+offset,y,d)};
}

function facadeSlab(w: CentreWork, f: CentreFace, outline: readonly (readonly [number,number])[], y: number, height: number) {
  const points=outline.map(([u,d])=>{
    const [x,,z]=f.at(u,0,d);
    return new T.Vector2(x,-z);
  });
  const shape=new T.Shape(points);
  w.mass.add(balcony,new T.ExtrudeGeometry(shape,{depth:height,bevelEnabled:false}).rotateX(-Math.PI/2),[0,f.at(0,y,0)[1],0]);
}

function facetedWindowBay(w: CentreWork, facade: StoneFacade, survey: OrielSurvey) {
  const { outline, head, foot, panes } = survey;
  const f = facade.face;
  for (const [i, openings] of panes.entries()) {
    const [a, ad] = outline[i], [b, bd] = outline[i+1];
    const [ax,,az] = f.at(facade.u(a),0,ad), [bx,,bz] = f.at(facade.u(b),0,bd);
    const dx = bx-ax, dz = bz-az, span = Math.hypot(dx,dz), cx = (ax+bx)/2, cz = (az+bz)/2;
    const base = f.at(0,0,0)[1];
    const face: CentreFace = {
      span,cx,cz,yaw:Math.atan2(-dz,dx),
      at:(u,y,d)=>[cx+(dx*u-dz*d)/span,y+base,cz+(dz*u+dx*d)/span],
    };
    // Sashes belong to their individual plane and storey. The original image
    // crop includes the photographed muntins. Each plane meets its neighbours
    // at its measured break, including the narrower turn-back on each side.
    const bay = new StoneFacade(w,face,facade.stone,facade.art,facade.size,[a,b],.09);
    bay.wall(openings.map(bounds=>({bounds, door:true})),head,foot);
  }
  const profile = outline.map(([x,d])=>[facade.u(x),d] as const);
  for(const [y,h,expansion] of [[facade.y(foot)-.12,.15,.13],[facade.y(head)-.04,.13,.06]] as const){
    const widened=profile.map(([u,d],i)=>[u+(i===0?-.08:i===profile.length-1?.08:0),d+expansion] as const);
    facadeSlab(w,f,[[profile[0][0]-.08,.12],...widened,[profile.at(-1)![0]+.08,.12]],y,h);
  }
}

function wingBalcony(w: CentreWork, f: CentreFace, u: number, y: number, width: number) {
  const depth=1.04, front=.23+depth;
  w.mass.box(balcony,f.at(u,y-.10,(front+.09)/2),[width,.20,front-.09],f.yaw);
  w.mass.box(balcony,f.at(u,y-.21,(front+.17)/2),[width-.10,.09,front-.17],f.yaw);
  for(const h of [.18,.84]) {
    w.mass.box(guard,f.at(u,y+h,front-.055),[width-.10,.048,.050],f.yaw);
    for(const side of [-1,1])w.mass.box(guard,f.at(u+side*(width/2-.055),y+h,(front+.18)/2),[.050,.048,front-.286],f.yaw);
  }
  const pickets=Math.ceil(width/.20);
  for(let i=0;i<=pickets;i++){
    const x=u+(i/pickets-.5)*(width-.11);
    box(w,f,guard,x,y+.49,front-.055,.025,.69,.025);
  }
  for(const side of [-1,1])for(let i=1;i<=5;i++){
    box(w,f,guard,u+side*(width/2-.055),y+.49,.22+i*(front-.275)/6,.025,.69,.025);
  }
  for(const offset of [-.30,.30])box(w,f,balcony,u+offset*width,y-.33,.48,.20,.25,.58);
}

function lettering(w: CentreWork, facade: StoneFacade, row: number, bounds: FacadeRect, depth: number) {
  const [a,t,b,s]=bounds, f=facade.face;
  const ink=w.centre('coop-lettering.png'); ink.alphaTest=.25; ink.alphaToCoverage=true;
  // Atlas tiles are 48 px high and each has a 4 px mip border.
  const top=1-(row*48+4)/384,bottom=1-(row*48+44)/384;
  quad(w.mass,ink,[f.at(facade.u(a),facade.y(t),depth),f.at(facade.u(b),facade.y(t),depth),
    f.at(facade.u(a),facade.y(s),depth),f.at(facade.u(b),facade.y(s),depth)],
    [0,top,1,top,0,bottom,1,bottom]);
}

export function cooperativeElevation(w: CentreWork, f: CentreFace, onAvenue: boolean) {
  const layout=onAvenue?cooperativeAvenue:cooperativeSquare;
  const texture=w.centre(layout.source), stone=w.centre('coop-plaster');
  if(stone.map)stone.map.wrapS=stone.map.wrapT=T.RepeatWrapping;
  const [width,height]=layout.size, [first,last]=layout.center;
  const levels: FacadeOpening[]=[
    ...[...layout.firstOfficeFloor,...layout.secondOfficeFloor].map(bounds=>({bounds})),
    ...layout.oriels.map(({outline,head,foot}): FacadeOpening=>({
      bounds:[outline[0][0],head,outline.at(-1)![0],foot],void:true,
    })),
    ...layout.shops.map(({opening}): FacadeOpening=>({bounds:opening,door:true})),
  ];
  const overall=new StoneFacade(w,f,stone,texture,layout.size,[0,width],.225);
  for(const [l,r,t] of [[0,first,layout.wingTop],[first,last,0],[last,width,layout.wingTop]]){
    const office=new StoneFacade(w,sliced(f,l,r,width),stone,texture,layout.size,[l,r],.225);
    office.wall(levels,t);
    office.belt(t,t+4,.17);
    office.belt(t+4,t+7,.09);
  }
  for(const [a,b] of layout.piers)overall.pier(a,b,70,layout.cap-.5,.54);
  overall.belt(layout.cap,layout.cap+6,.12);
  for(const oriel of layout.oriels)facetedWindowBay(w,overall,oriel);
  let plinthStart=0;
  for(const [shopIdx,{opening:[a,t,b,s],steps:hasSteps,sill}] of layout.shops.entries()){
    const [start,end]=[overall.u(a),overall.u(b)], u=(start+end)/2, span=end-start;
    if(sill)w.mass.box(balcony,f.at(u,overall.y(s)-.055,.24),[span+.11,.11,.52],f.yaw);
    if(hasSteps){
      steps(w,f,u,span+.18);
      // Curved projecting concrete entrance canopy over both avenue portals (2022 photo 14 & rect 17).
      if(onAvenue){
        const canopyW=span+.72, canopyY=overall.y(t)+.34;
        facadeSlab(w,f,[
          [u-canopyW/2,.18],[u-canopyW*.44,.94],[u-canopyW*.18,1.18],[u+canopyW*.18,1.18],[u+canopyW*.44,.94],[u+canopyW/2,.18],
        ],canopyY,.16);
        w.detail.box(guard,f.at(u,canopyY-.03,.66),[canopyW-.16,.05,.88],f.yaw);
      }
    }
    // Projecting 3-sided cornice hood and base apron on the faceted storefront bays (04 shops 4..7, 17 shops 4 & 10).
    const bayShop=onAvenue?(shopIdx===4||shopIdx===10):(shopIdx>=4&&shopIdx<=7);
    if(bayShop){
      const hoodY=overall.y(t)+.04;
      facadeSlab(w,f,[
        [start-.06,.16],[start+.22,.48],[end-.22,.48],[end+.06,.16],
      ],hoodY,.12);
      facadeSlab(w,f,[
        [start-.05,.16],[start+.20,.44],[end-.20,.44],[end+.05,.16],
      ],.02,.34);
    }
    if(s>height-7){
      overall.belt(height-7,height,.085,plinthStart,a);
      plinthStart=b;
    }
  }
  overall.belt(height-7,height,.085,plinthStart,width);
  // Recessed spandrel panels between first and second office floors & rainwater downspouts (04 & 17).
  const spandrelRows=onAvenue?layout.secondOfficeFloor.slice(2,9):layout.secondOfficeFloor.slice(1,5);
  for(const [a,,b] of spandrelRows){
    const mid=(a+b)/2, topY=onAvenue?166:150, botY=onAvenue?177:160;
    for(const [x0,x1] of [[a+2,mid-2],[mid+2,b-2]] as const){
      overall.block([x0,topY,x1,botY],.17,.225,stone);
    }
  }
  for(const pipeX of onAvenue?[191,965]:[91,748]){
    box(w,f,guard,overall.u(pipeX),w.h*.46,.26,.055,w.h*.88,.055);
  }
  if(onAvenue){
    for(const [a,b] of [[25,187],[968,1128]]) wingBalcony(w,f,(overall.u(a)+overall.u(b))/2,overall.y(171),overall.u(b)-overall.u(a));
    lettering(w,overall,1,[511,20,652,32],.248);
    lettering(w,overall,2,[476,37,686,48],.247);
    lettering(w,overall,6,[1021,251,1073,263],.248);
  }else{
    lettering(w,overall,0,[296,28,539,52],.248);
  }
  // Thin stone relief tiles fit the façade at the crest locations. The deep
  // relief and signage are supported by separate geometry on each wall.
  for(const [a,b] of onAvenue?[[425,444],[717,735]]:[[244,266],[565,590]]){
    const plaque=[a,23,b,51] as const;
    overall.block(plaque,.218,.29,stone,true);
    overall.patch(plaque,plaque,.295);
  }
  for(const [a,b,t] of [[0,first,layout.wingTop],[first,last,0],[last,width,layout.wingTop]]){
    const left=overall.u(a)+.07,right=overall.u(b)-.07,y=overall.y(t);
    const count=Math.max(1,Math.ceil((right-left)/1.15));
    w.mass.box(guard,f.at((left+right)/2,y+.48,.075),[right-left,.040,.045],f.yaw);
    for(let n=0;n<=count;n++)box(w,f,guard,left+(right-left)*n/count,y+.25,.075,.035,.47,.039);
  }
}
