import * as T from 'three';
import { finish, graphic, MetroMesh } from './metro-mesh';

// Original straight-stroke alphabet for the raised metal letters on the track walls.
const strokes: Record<string, string[]> = {
  П:['00 08 68 60'], Л:['00 38 60'], О:['10 06 18 58 66 61 50 10'],
  Щ:['08 00 60 68','38 30','60 70 7-2'], А:['00 38 60','14 54'],
  Д:['10 28 58 60','00 70','00 0-2','70 7-2'], Ь:['08 00 40 62 54 04'],
  Е:['68 08 00 60','04 54'], Н:['00 08','60 68','04 64'], И:['08 00 68 60'],
  К:['00 08','68 04 60'], Р:['00 08 48 66 44 04'], С:['67 48 18 06 02 20 60'],
  Ы:['08 00 30 52 34 04','70 78'], Й:['08 00 68 60','19 3: 59'], Т:['08 68','38 30'],
};

export function raisedStationName(m: MetroMesh, label:string, side:number, z:number, y:number, metal:T.Material,
  wallX=8.035,unit=.050) {
  const text=label.toUpperCase(), start=-text.length*8.6*unit/2;
  for (let i=0;i<text.length;i++) {
    for(const path of strokes[text[i]]??[]){
      const points=path.split(' ').map(pair=>{
        const u=Number(pair[0]), v=pair[1]===':'?10:Number(pair.slice(1));
        return [side*wallX,y+v*unit,z+side*(start+(i*8.6+u)*unit)] as [number,number,number];
      });
      for(let j=1;j<points.length;j++)m.strip(metal,points[j-1],points[j],.095,.065);
    }
  }
}

export function directionBoard(krasny:boolean){
  return graphic('Double-faced station direction board',896,240,(c,w,h)=>{
    c.fillStyle='#e6e2d7';c.fillRect(0,0,w,h);c.fillStyle='#94372f';c.fillRect(13,12,w-26,63);
    c.textAlign='center';c.fillStyle='#fff6e6';c.font='bold 35px Arial,sans-serif';
    c.fillText('К ПОЕЗДАМ ДО СТАНЦИЙ',w/2,56);c.fillText('1',54,56);c.fillText('2',w-54,56);
    c.fillStyle='#443f39';c.fillRect(w/2-1,85,2,137);c.font='bold 23px Arial,sans-serif';
    const left=krasny?['ПЛОЩАДЬ ЛЕНИНА','ОКТЯБРЬСКАЯ','ПЛОЩАДЬ МАРКСА']:['ОКТЯБРЬСКАЯ','РЕЧНОЙ ВОКЗАЛ','СТУДЕНЧЕСКАЯ','ПЛОЩАДЬ МАРКСА'];
    const right=krasny?['ГАГАРИНСКАЯ','ЗАЕЛЬЦОВСКАЯ']:['КРАСНЫЙ ПРОСПЕКТ','ГАГАРИНСКАЯ','ЗАЕЛЬЦОВСКАЯ'];
    for(const [column,labels] of [left,right].entries())for(const [line,label] of labels.entries())
      c.fillText(label,w*(column===0?.25:.75),105+line*33,w*.41);
    for(const side of [-1,1]){
      const x=side<0?7:w-7;c.fillStyle='#9d3b32';c.beginPath();c.moveTo(x,140);c.lineTo(x-side*30,86);c.lineTo(x-side*30,194);c.closePath();c.fill();
    }
  });
}

export function stationPylons(m:MetroMesh,positions:readonly number[],board:T.Material,base:T.Material,timber:T.Material,metal:T.Material,frame:T.Material){
  const screen=graphic('Station information monitor',320,160,(c,w,h)=>{
    c.fillStyle='#303944';c.fillRect(0,0,w,h);c.fillStyle='#8cabb2';c.fillRect(7,8,w-14,29);
    c.fillStyle='#e1e2d6';c.fillRect(22,68,w-118,7);c.fillRect(22,92,w-69,7);
  });
  for(const z of positions){
  m.box(base,0,.26,z,1.65,.50,.91);m.box(timber,0,.53,z,1.89,.12,1.12);
  m.box(metal,0,1.67,z,.43,2.26,.42);
  for(const side of [-1,1])for(let k=-2;k<=2;k++)m.box(frame,k*.074,1.55,z+side*.223,.020,1.97,.024);
  for(const side of [-1,1]){
    m.box(frame,0,2.36,z+side*.24,2.26,.58,.082);
    m.add(board,new T.PlaneGeometry(2.22,.55).rotateY(side<0?Math.PI:0),[0,2.36,z+side*.288]);
  }
  m.box(metal,0,2.85,z,.11,.38,.11);
  m.box(frame,0,3.12,z,.83,.46,.12);
  for(const side of [-1,1])m.add(screen,new T.PlaneGeometry(.75,.38).rotateY(side<0?Math.PI:0),[0,3.12,z+side*.072]);
  }
}
