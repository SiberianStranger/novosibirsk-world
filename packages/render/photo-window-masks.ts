import { cooperativeAvenue, cooperativeSquare } from './centre-cooperative-measurements';
import { windowSeed } from './weather/window-occupancy';

type Rect = readonly [number,number,number,number];
type Range = readonly [number,number];
// Native dimensions of the shipped rectifications. No source photographs
// are decoded, copied or classified by colour in the night pass.
export const photoWindows = {
  'coop-avenue':[1152,355,'way/29110441'], 'coop-square':[896,366,'way/29110441'],
  'hall-front':[1024,448,'way/29160127'], 'hall-side':[576,443,'way/29160127'],
  'university-front':[1024,522,'way/29110443'], 'university-end':[576,450,'way/29110443'],
  bank:[896,336,'way/77790917'], 'bank-return':[208,246,'way/77790917'],
  telecom:[1024,416,'way/61733444'],
  'kalinina-book-west':[768,64,'way/53163510'], 'kalinina-book-east':[768,64,'way/53163510'],
  'trade-house-facade':[2048,296,'way/25657749'], 'trade-house-metro':[440,230,'way/25657749'],
} as const;
export type PhotoKey = keyof typeof photoWindows;
export function isPhotoKey(key:string):key is PhotoKey {
  return Object.prototype.hasOwnProperty.call(photoWindows,key);
}

export function photoMask(key: PhotoKey) {
  const [width,height,owner]=photoWindows[key];
  const data=new Uint8Array(width*height*2);
  const rooms=new Map<string,number>();
  const zones:[string[],string[]]=[[],[]];
  // DataTexture starts at the bottom. Source coordinates are from the top.
  const index=(x:number,y:number)=>((height-1-y)*width+x)*2;
  function exclude([l,t,r,b]:Rect){
    for(let y=Math.max(0,Math.floor(t));y<Math.min(height,b);y++)
      data.fill(0,index(Math.max(0,Math.floor(l)),y),index(Math.min(width,Math.ceil(r)),y));
  }
  function pane(rect:Rect, verticals:readonly number[]=[], horizontals:readonly number[]=[],
    tag=rect.join('/'), shop=false, rim=1){
    const [l,t,r,b]=rect;
    if(l<0||t<0||r>width||b>height||r<=l||b<=t)throw new Error('Invalid photo aperture '+key+'/'+rect);
    const room=owner+'/'+key+'/'+tag;
    const zone=zones[shop?1:0];
    if(!rooms.has(room)){
      if(zone.length>=127)throw new Error('Photo threshold capacity exceeded '+key);
      zone.push(room);
      rooms.set(room,zone.length+(shop?128:0));
    }
    const code=rooms.get(room)!;
    const phase=windowSeed(room+'/curtain');
    for(let y=Math.ceil(t+rim);y<Math.floor(b-rim);y++){
      if(horizontals.some(bar=>Math.abs(y+.5-bar)<1.35))continue;
      const v=(y-t)/(b-t);
      for(let x=Math.ceil(l+rim);x<Math.floor(r-rim);x++){
        if(verticals.some(bar=>Math.abs(x+.5-bar)<1.25))continue;
        const u=(x-l)/(r-l),i=index(x,y);
        const edge=Math.min(1,(x-l)/3,(r-x)/3,(y-t)/3,(b-y)/3);
        data[i]=Math.round(255*edge*(.79-.27*v+.085*Math.cos((u+phase)*5.8)));
        data[i+1]=code;
      }
    }
  }
  const rows=(cols:readonly Range[],levels:readonly Range[],xs:readonly number[],ys:readonly number[])=>{
    for(const [l,r] of cols)for(const [t,b] of levels)
      pane([l,t,r,b],xs.filter(x=>x>l&&x<r),ys.filter(y=>y>t&&y<b));
  };
  if(key==='coop-avenue'||key==='coop-square'){
    const avenue=key==='coop-avenue', f=avenue?cooperativeAvenue:cooperativeSquare;
    const bars=avenue?[45,56,165,175,355,373,430,447,502,518,575,592,647,663,717,734,790,806,987,997,1097,1109]:
      [47,63,245,271,351,378,455,484,562,593,796,817];
    const cross=avenue?[96,139,220]:[112,217];
    for(const rect of [...f.firstOfficeFloor,...f.secondOfficeFloor])pane(rect,bars,cross,undefined,false,2);
    f.oriels.forEach((bay,i)=>bay.panes.forEach(face=>face.forEach((rect,row)=>
      pane(rect,[],avenue?[123,211]:[112,217],'oriel/'+i+'/'+row,false,1))));
    // Mixed graphics and shop glazing. Protect the complete fascia, not
    // just the lettering. Opaque doorways and poster panels stay dark.
    for(const [i,shop] of f.shops.entries()){
      if(shop.steps || (avenue&&[7,10].includes(i)) || (!avenue&&[0,1,2,3,8,9,10,11].includes(i))) continue;
      const [l,t,r,b]=shop.opening;
      if(avenue){
        const cut=i===4?[348,370,376]:[];
        pane([l,Math.max(t,294),r,b],cut,[],'shop/'+i,true,3);
      }else{
        const sideLights=[[223,230,266,282],[327,335,371,385],[439,448,483,499],[544,554,594,606]][i-4];
        const [a,c,d,e]=sideLights;
        for(const [x0,x1] of [[a,c],[d,e]])pane([x0,299,x1,341],[],[],'shop/'+i,true,1);
        pane([c+3,298,d-3,310],[],[],'shop/'+i,true,1);
      }
    }
    for(const shop of f.shops)for(const [l,t,r,b] of shop.signs??[])exclude([l-2,t-2,r+2,b+2]);
    if(avenue)for(const rect of [[412,306,461,341],[485,307,534,340],[558,269,606,353],
      [776,266,823,338],[92,310,128,340],[703,266,751,298]] as const)exclude(rect);
    else exclude([434,311,504,348]);
  }else if(key==='hall-front'){
    const xs=[76,119,162,264,278,343,357,435,506,521,594,671,687,755,769,849,899,952];
    const ys=[233,313,333,396];
    rows([[66,86],[110,128],[153,172],[840,859],[890,910],[943,961]],
      [[95,118],[151,176],[218,252],[293,341],[374,418]],xs,ys);
    rows([[253,289],[332,368],[421,447],[494,532],[581,607],[661,697],[744,779]],
      [[95,118],[151,176],[218,252],[293,337]],xs,ys);
    rows([[254,286],[334,367],[663,696],[746,777]],[[374,418]],xs,ys);
  }else if(key==='hall-side'){
    const xs=[134,214,291,369,446],ys=[233,306,323,400];
    rows([[121,148],[200,227],[278,305],[356,383],[434,460]],[[91,116],[149,175],[217,252],[294,344]],xs,ys);
    rows([[121,148],[200,227],[356,383],[434,460]],[[379,429]],xs,ys);
  }else if(key==='university-front'){
    const xs=[30,92,111,131,194,255,271,327,375,427,443,500,514,573,586,641,698,756,769,831,893,910,929,994];
    const ys=[128,139,210,220,288,296,356,376,393,449,472,487];
    const centre=[[243,283],[313,341],[362,389],[416,454],[488,526],[561,598],[629,654],[685,710],[744,782]] as const;
    rows(centre,[[115,162],[195,238],[272,312],[347,400]],xs,ys);
    rows(centre.slice(1,-1),[[435,501]],xs,ys);
    rows([[24,38],[77,148],[187,202],[820,833],[877,947],[987,1001]],
      [[103,153],[189,232],[269,309],[436,503]],xs,ys);
    rows([[24,38],[76,88],[104,122],[136,148],[187,202],[820,833],[876,891],[903,921],[932,947],[987,1001]],
      [[358,399]],xs,ys);
    exclude([470,432,483,478]);
  }else if(key==='university-end'){
    const xs=[39,106,130,153,224,302,376,448,523],ys=[104,120,175,187,243,255,306,323,383,406];
    rows([[28,51],[88,172],[213,236],[283,324],[357,396],[431,471],[506,542]],
      [[89,130],[160,200],[228,268],[296,341]],xs,ys);
    rows([[28,51],[88,172],[213,236],[357,396],[431,471]],[[369,426]],xs,ys);
    exclude([126,292,137,344]);
  }else if(key==='bank'){
    const xs=[208,221,251,306,338,393,426,480,512,566,599,654,688,743,775,831,861];
    rows([[198,263],[295,350],[382,438],[469,524],[555,611],[643,700],[732,789],[821,873]],
      [[60,118],[139,199]],xs,[101,183,186]);
    rows([[205,263],[296,350],[382,437],[470,524],[556,611],[644,700]],[[238,309]],xs,[291]);
    rows([[24,68],[104,153],[733,788],[823,873]],[[238,274]],[32,59,113,145,742,777,833,862],[258]);
    rows([[145,154]],[[60,117],[139,200]],[],[100,183]);
  }else if(key==='bank-return'){
    rows([[15,53],[88,128],[160,198]],[[46,123],[155,235]],[32,108,179],[90,179,206]);
  }else if(key==='telecom'){
    // Stay inside the blue panes. The pale structural pattern and the
    // centre portal in this rectification are opaque.
    for(const [l,r] of [[20,40],[55,76],[94,115],[194,215],[232,253],[270,291],[308,329],
      [655,676],[693,714],[731,752],[771,792],[900,921],[937,958],[975,996]] as const){
      for(const [t,b] of [[85,126],[148,189],[209,250],[269,307]] as const){
        if(t>85 && (l<94||l>921))continue;
        if(t===269 && l!==94 && l!==900)continue;
        pane([l,t,r,b],[],[106,166,228,286]);
      }
    }
    for(let i=0;i<23;i++)pane([3+44*i,320,43+44*i,376],[],[346]);
  }else if(key==='kalinina-book-east'||key==='kalinina-book-west'){
    const frames=key==='kalinina-book-east'?[1,14,29,44,57,83,96,117,145,176,192,220,248,275,289,317,340,368,385,414,441,474,486,511,542,569,585,612,642,670,684,709,738,767]:
      [1,28,60,84,94,120,150,175,191,220,249,275,288,318,344,371,391,416,445,473,485,514,544,568,587,617,644,671,682,708,737,766];
    for(const [i,[l,r]] of ([[2,82],[96,174],[193,273],[290,367],[391,471],[488,567],[589,669],[685,765]] as const).entries())
      pane([l,5,r,56],frames,[15,45],'bay/'+i,false,2);
    if(key==='kalinina-book-west')exclude([716,46,747,64]);
  }else if(key==='trade-house-metro'){
    for(const [l,r] of [[13,77],[96,148],[242,288],[357,388],[403,426]] as const)
      pane([l,116,r,223],[],[130,151],'entry/'+l,true,3);
    exclude([10,118,151,165]);exclude([342,120,430,164]);exclude([195,190,294,230]);
  }else{
    // Trade House: measured columns in the 2048 x 296 photograph. Keep the
    // three projecting attic windows, arch spandrels, wires and poster bays separate.
    for(const [l,r] of [[49,72],[95,117],[139,161],[208,229],[250,271],[294,315],
      [359,373],[397,427],[451,463],[518,538],[564,584],[608,628],[680,701],[725,745],[770,791],
      [1240,1261],[1285,1306],[1330,1351],[1404,1425],[1449,1469],[1494,1515],
      [1572,1587],[1610,1642],[1666,1680],[1727,1748],[1772,1793],[1818,1839],
      [1888,1909],[1935,1955],[1982,2003]] as const){
      const tall=l===359||l===397||l===451||l===1572||l===1610||l===1666;
      pane([l,153,r,tall?214:200],[l+(r-l)*.32,l+(r-l)*.67],[165,194]);
    }
    for(const [l,r] of [[834,850],[881,896],[926,943],[1089,1105],[1135,1151],[1181,1197]] as const){
      pane([l,110,r,125],[(l+r)/2]);pane([l,142,r,197],[(l+r)/2],[161]);
    }
    for(const [l,r] of [[981,996],[1002,1025],[1031,1046]] as const)
      pane([l,149,r,196],[(l+r)/2],[],'arched-hall');
    for(const [l,r] of [[395,426],[1613,1640]] as const)pane([l,87,r,114],[(l+r)/2],[99]);
    for(const [l,r] of [[766,793],[924,944],[980,1046],[1085,1109],[1179,1200],[1239,1265],[1334,1354],[1402,1426],[1495,1516]] as const)
      pane([l,249,r,291],[1000,1027],[263],'lower/'+l,true,3);
    for(const rect of [[202,151,222,179],[827,143,850,191],[1173,267,1188,293],[981,283,1002,296],[1327,277,1358,295],[762,281,798,294],[1451,153,1466,201],[1569,160,1587,181],[604,243,636,294]] as const)exclude(rect);
  }
  // Stratify the thresholds by zone. An unfortunate seed must not leave a
  // whole elevation unlit. Moving the camera never changes the ordering.
  const rank=new Uint8Array(256);
  for(const zone of zones){
    zone.sort((a,b)=>windowSeed(a)-windowSeed(b));
    zone.forEach((name,i)=>{
      const slot=rooms.get(name)!;
      rank[slot]=(slot&128)+1+Math.floor((i+.5)*127/zone.length);
    });
  }
  for(let i=1;i<data.length;i+=2)data[i]=rank[data[i]];
  return {width,height,data,rooms:rooms.size};
}
