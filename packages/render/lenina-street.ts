import { segmentDistance, type Point, type Way } from '../world/area';

/** The angled bays are on Lenina's south kerb. The square car park is farther east. */
export function leninaStreet(roads: Way[]) {
  const trees: { x: number; z: number; h: number; variant: number }[] = [];
  const cars: { x: number; z: number; yaw: number }[] = [];
  const aprons: Point[][] = [], lines: Point[][] = [];
  const street = roads.find(r => r.id === 'way/1106504813');
  if (!street) return { cars, trees, aprons, lines };
  const access = roads.filter(r => r.id !== street.id && r.points.some(([x,z]) =>
    x > -230 && x < -46 && z > -103 && z < -45));
  const clear = (p: Point, margin: number) => !access.some(r => r.points.slice(1).some((q,i) =>
    segmentDistance(...p,r.points[i],q) < r.width / 2 + margin));

  // Use a single station grid across successive mapped segments so spaces cannot
  // accumulate at a vertex or change orientation when a cell clips the street.
  const section = (x: number) => {
    for (let i=1;i<street.points.length;i++) {
      const a=street.points[i-1],b=street.points[i];
      if(x<Math.min(a[0],b[0]) || x>Math.max(a[0],b[0]) || Math.abs(b[0]-a[0])<.1) continue;
      const dz=(b[1]-a[1])/(b[0]-a[0]), d=Math.hypot(1,dz);
      return {z:a[1]+dz*(x-a[0]), ux:1/d, uz:dz/d};
    }
  };
  const at = (x: number, offset: number): Point | undefined => {
    const s=section(x);
    return s && [x-s.uz*offset,s.z+s.ux*offset];
  };
  const xmin=Math.max(-208, Math.min(...street.points.map(p=>p[0]))), xmax=-61.0;
  if(xmin>=xmax)return {cars,trees,aprons,lines};
  const stations=[xmin,...street.points.map(p=>p[0]).filter(x=>x>xmin&&x<xmax).sort((a,b)=>a-b),xmax];
  for(let i=1;i<stations.length;i++){
    const a=stations[i-1],b=stations[i];
    for(const [near,far] of [[2.86,13.78],[-2.86,-5.35]]) {
      const corners=[at(a,near),at(b,near),at(b,far),at(a,far)];
      if(corners.every((p):p is Point=>!!p)) aprons.push(corners);
    }
  }
  for(let n=0,x=-63.4;x>xmin+2.5;x-=3.03,n++) {
    const center=at(x,10.60),s=section(x);
    if(!center||!s||!clear(center,2.55))continue;
    const angle=Math.atan2(-s.uz,s.ux)-.37;
    const dx=Math.sin(angle),dz=Math.cos(angle);
    const border=at(x+1.47,10.61)!;
    lines.push([[border[0]-dx*2.34,border[1]-dz*2.34],[border[0]+dx*2.34,border[1]+dz*2.34]]);
    if(n%10!==3 && n%13!==6) cars.push({x:center[0],z:center[1],yaw:angle});
  }
  for(const [n,x] of [-65,-80,-94,-110,-128,-145,-158,-174,-189,-202].entries()){
    const center=at(x,-7.20);
    if(center && clear(center,1.75)) trees.push({x:center[0],z:center[1],h:6.2+n%3*.55,variant:n%2});
  }
  return { cars, trees, aprons, lines };
}
