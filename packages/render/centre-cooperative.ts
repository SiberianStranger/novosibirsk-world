import * as T from 'three';
import { box, quad, steps, type CentreFace, type CentreWork } from './centre-elevations';
import { StoneFacade, type FacadeOpening, type FacadeRect } from './centre-stone-facades';

type Pair = readonly [number, number];
type Facet = readonly [file: string, width: number, height: number];

const curtain = new T.MeshStandardMaterial({name:'Co-operative entrance glazing',color:0x354a4b,roughness:.34});
const bronze = new T.MeshStandardMaterial({name:'Co-operative dark entrance framing',color:0x494744,roughness:.62});
const balcony = new T.MeshStandardMaterial({name:'Co-operative balcony slab',color:0x8e908b,roughness:.87});
const guard = new T.MeshStandardMaterial({name:'Co-operative open steel balcony railing',color:0x555c5b,roughness:.65});

const avenue = {
  source: 'coop-avenue', size: [1152,355] as const, center: [192,963] as Pair, wingTop: 64,
  piers: [[386,408],[461,481],[534,554],[607,628],[681,700],[751,772]] as Pair[],
  tall: [[343,382],[416,456],[490,530],[562,603],[635,675],[709,748],[781,817]] as Pair[],
  ends: [[32,66],[151,181],[974,1009],[1087,1120]] as Pair[],
  rows: [[73,161],[184,244]] as Pair[], endRows: [[98,157],[188,242]] as Pair[],
  oriels: [[223,303],[856,932]] as Pair[], orielY: [44,249] as Pair,
  facets: [['oriel-a-left',64,218],['oriel-a-front',102,226],['oriel-a-centre-right',72,224],['oriel-a-right',64,218]] as Facet[],
  shops: [[32,65],[91,130],[147,181],[345,387],[413,461],[485,532],[558,606],[632,678],[704,751],[777,818],
    [976,1009],[1031,1064],[1084,1118]] as Pair[], doors: [[226,301],[860,933]] as Pair[],
  cap: 248,
};
const square = {
  source: 'coop-square', size: [896,366] as const, center: [91,756] as Pair, wingTop: 31,
  piers: [[289,326],[397,432],[503,540]] as Pair[],
  tall: [[228,283],[336,390],[440,496],[548,601]] as Pair[], ends: [[34,75],[779,834]] as Pair[],
  rows: [[70,143],[167,241]] as Pair[], endRows: [[74,143],[170,243]] as Pair[],
  oriels: [[97,198],[634,735]] as Pair[], orielY: [52,244] as Pair,
  facets: [['oriel-s-left',64,213],['oriel-s-front',100,225],['oriel-s-right',64,213]] as Facet[],
  shops: [[103,113],[119,158],[176,194],[223,280],[329,385],[438,497],[552,599],
    [636,650],[662,698],[709,721],[776,837]] as Pair[], doors: [[20,82],[124,155],[664,694]] as Pair[],
  cap: 246,
};

function sliced(f: CentreFace, start: number, stop: number, total: number): CentreFace {
  const span = f.span * (stop-start) / total;
  const offset = ((start+stop)/2/total-.5) * f.span;
  const [cx,,cz] = f.at(offset,0,0);
  return {span,cx,cz,yaw:f.yaw,at:(u,y,d)=>f.at(u+offset,y,d)};
}

function windowRows(columns: readonly Pair[], rows: readonly Pair[]): FacadeOpening[] {
  return rows.flatMap(([top,bottom])=>columns.map(([left,right])=>({bounds:[left,top,right,bottom]})));
}

function facadeSlab(w: CentreWork, f: CentreFace, outline: readonly (readonly [number,number])[], y: number, height: number) {
  const points=outline.map(([u,d])=>{
    const [x,,z]=f.at(u,0,d);
    return new T.Vector2(x,-z);
  });
  const shape=new T.Shape(points);
  w.mass.add(balcony,new T.ExtrudeGeometry(shape,{depth:height,bevelEnabled:false}).rotateX(-Math.PI/2),[0,f.at(0,y,0)[1],0]);
}

function facetedWindowBay(w: CentreWork, facade: StoneFacade, edges: Pair, times: Pair, art: readonly Facet[]) {
  const [a,b]=edges, [t,s]=times, f=facade.face;
  const proportions=art.length===4?[0,.19,.50,.81,1]:[0,.25,.75,1];
  const depths=art.length===4?[.235,.81,1.01,.81,.235]:[.235,.83,.83,.235];
  const outline=proportions.map((p,i)=>[facade.u(a+(b-a)*p),depths[i]] as const);
  const lower=facade.y(s), top=facade.y(t), height=top-lower;
  for(const [i,[name,width,pixels]] of art.entries()){
    const first=outline[i],last=outline[i+1];
    const [ax,,az]=f.at(first[0],0,first[1]), [bx,,bz]=f.at(last[0],0,last[1]);
    const dx=bx-ax,dz=bz-az,span=Math.hypot(dx,dz),cx=(ax+bx)/2,cz=(az+bz)/2,yaw=Math.atan2(-dz,dx);
    const base=f.at(0,lower,0)[1];
    // Each facet carries only its own sash. All resulting UVs are front-on
    // rectangles on that facet even when the supporting wall changes normal.
    const face: CentreFace={span,cx,cz,yaw,at:(u,y,d)=>[cx+(dx*u-dz*d)/span,y+base,cz+(dz*u+dx*d)/span]};
    const bay=new StoneFacade({...w,h:height},face,facade.stone,w.centre(name),[width,pixels],[0,width],.10);
    const courses=art.length===4?[[.035,.14,.040,.112],[.18,.48,.225,.42],[.64,.96,.678,.86]]:
      [[.05,.425,.09,.33],[.55,.956,.61,.80]];
    const apertures: FacadeOpening[]=courses.map(([top,bottom,at,ab])=>({
      bounds:[width*.09,pixels*top,width*.91,pixels*bottom], art:[width*.21,pixels*at,width*.80,pixels*ab],
    }));
    bay.wall(apertures);
    for(const opening of apertures){
      const [l,yt,r,yb]=opening.bounds;
      const y=(bay.y(yt)+bay.y(yb))/2;
      if(span>1.1)box(w,face,w.m.frame,0,y,.065,.044,bay.y(yt)-bay.y(yb),.055);
      if(yb-yt>pixels*.23)box(w,face,w.m.frame,0,y-.12,.067,bay.u(r)-bay.u(l),.039,.054);
    }
  }
  for(const [y,h,expansion] of [[lower-.12,.15,.13],[top-.04,.13,.06]] as const){
    const widened=outline.map(([u,d],i)=>[u+(i===0?-.08:i===outline.length-1?.08:0),d+expansion] as const);
    facadeSlab(w,f,[[outline[0][0]-.08,.12],...widened,[outline.at(-1)![0]+.08,.12]],y,h);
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
  const layout=onAvenue?avenue:square;
  const texture=w.centre(layout.source), stone=w.centre('coop-plaster');
  if(stone.map)stone.map.wrapS=stone.map.wrapT=T.RepeatWrapping;
  const glazingArt=w.centre('coop-store-glazing');
  glazingArt.roughness=.40;
  const [width,height]=layout.size, [first,last]=layout.center;
  const [ot,ob]=layout.orielY;
  const glazing=onAvenue?layout.shops:layout.shops.filter((_,i)=>i!==1&&i!==8);
  const tallSashes=windowRows(layout.tall,layout.rows);
  const wingSashes=windowRows(layout.ends,layout.endRows);
  if(onAvenue)for(const sash of wingSashes){
    const [a,t,b,s]=sash.bounds;
    if(t===98)sash.art=[a+1,100,b-1,149];
  }
  const levels: FacadeOpening[]=[...tallSashes,...wingSashes,
    ...layout.oriels.map(([a,b]): FacadeOpening=>({bounds:[a,ot,b,ob],void:true})),
    ...glazing.map(([a,b]): FacadeOpening=>({bounds:[a,271,b,height-11],material:bronze,door:true})),
    ...layout.doors.map(([a,b]): FacadeOpening=>({bounds:[a,272,b,height-2],door:true,material:bronze})),
  ];
  const overall=new StoneFacade(w,f,stone,texture,layout.size,[0,width],.225);
  for(const [l,r,t] of [[0,first,layout.wingTop],[first,last,0],[last,width,layout.wingTop]]){
    const office=new StoneFacade(w,sliced(f,l,r,width),stone,texture,layout.size,[l,r],.225);
    office.wall(levels,t);
    office.belt(t,t+4,.17);
    office.belt(t+4,t+7,.09);
  }
  for(const [a,b] of layout.piers){
    overall.pier(a,b,70,layout.cap-.5,.54);
  }
  overall.belt(layout.cap,layout.cap+6,.12);
  overall.belt(height-8,height,.085);
  for(const bounds of layout.oriels)facetedWindowBay(w,overall,bounds,layout.orielY,layout.facets);
  // The transparent signs are mounted in front of a full sash with transoms,
  // separate lower glazing and a sloping stone sill.
  const store=new StoneFacade(w,f,stone,glazingArt,layout.size,[0,width],.225);
  for(const [n,[a,b]] of glazing.entries()){
    const [start,end]=[overall.u(a),overall.u(b)], u=(start+end)/2, span=end-start;
    const top=overall.y(271),bottom=overall.y(height-11),y=(top+bottom)/2,h=top-bottom;
    const sx=(n%4)*width*.25;
    store.patch([a+1,273,b-1,height-12],[sx+width*.012,3,sx+width*.238,height-3],.038);
    for(const edge of [start+.035,end-.035])box(w,f,w.m.frame,edge,y,.079,.059,h,.084);
    for(const localY of [bottom,top,top-h*.29])box(w,f,w.m.frame,u,localY,.079,span,.048,.087);
    if(span>1.25)box(w,f,w.m.frame,u,y-h*.14,.079,.043,h*.72,.067);
    w.mass.box(balcony,f.at(u,bottom-.055,.24),[span+.11,.11,.52],f.yaw);
  }
  for(const [a,b] of layout.doors){
    const u=(overall.u(a)+overall.u(b))/2, doorWidth=overall.u(b)-overall.u(a);
    const heightTop=overall.y(272), bottom=overall.y(height-2);
    for(const n of [-.33,0,.33]){
      const d=doorWidth/3-.105;
      box(w,f,curtain,u+n*doorWidth,(heightTop+bottom)/2+.25,.055,d,heightTop-bottom-.50,.055);
      box(w,f,w.m.steel,u+n*doorWidth+.07,1.18,.108,.034,.30,.07);
    }
    if(onAvenue)steps(w,f,u,doorWidth+.18);
  }
  if(onAvenue){
    for(const [a,b] of [[25,187],[968,1128]]) wingBalcony(w,f,(overall.u(a)+overall.u(b))/2,overall.y(168),overall.u(b)-overall.u(a));
    lettering(w,overall,1,[505,19,654,32],.248);
    lettering(w,overall,2,[477,36,684,48],.247);
    for(const [a,b] of [[35,63],[97,125],[149,178]])lettering(w,overall,3,[a,275,b,294],.236);
    lettering(w,overall,4,[412,270,460,291],.236);
    lettering(w,overall,4,[487,270,533,291],.236);
    overall.block([633,270,678,291],.23,.259,new T.MeshStandardMaterial({color:0x99312b}),true);
    lettering(w,overall,5,[637,272,674,289],.263);
    lettering(w,overall,6,[1014,253,1076,266],.248);
  }else{
    lettering(w,overall,0,[295,27,540,52],.248);
    for(const [a,b] of [[225,279],[336,380],[443,494],[553,597],[774,837]]){
      overall.block([a,269,b,295],.225,.255,bronze,true);
      lettering(w,overall,3,[a+1,270,b-1,294],.258);
    }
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
