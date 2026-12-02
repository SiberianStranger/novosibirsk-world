import type { PersonPoint } from './people';

const gridStep = .45;
const radius = 3.6;
const maxOpened = 220;
const directions = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]] as const;
const hypot = (a:PersonPoint,b:PersonPoint) => Math.hypot(a.x-b.x,a.z-b.z);

function direct(a:PersonPoint,b:PersonPoint,open:(x:number,z:number)=>boolean) {
  const pieces=Math.max(1,Math.ceil(hypot(a,b)/.22));
  for (let i=1;i<=pieces;i++) {
    const t=i/pieces;
    if (!open(a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t)) return false;
  }
  return true;
}

/** Connect a short last-mile pair around local obstacles. Authored paths handle the long links. */
export function localPeoplePath(start:PersonPoint,target:PersonPoint,open:(x:number,z:number)=>boolean): PersonPoint[] | undefined {
  if (direct(start,target,open)) return [target];
  const span=hypot(start,target);
  if (span>22 || span<.03 || !open(target.x,target.z)) return;
  const dx=(target.x-start.x)/span,dz=(target.z-start.z)/span;
  const width=Math.floor(radius/gridStep);
  const end=Math.ceil(span/gridStep);
  const at=(i:number,j:number):PersonPoint => ({x:start.x+(i*dx-j*dz)*gridStep,z:start.z+(i*dz+j*dx)*gridStep});
  type Node={i:number;j:number;pos:PersonPoint;cost:number;score:number;previous?:Node};
  const openList:Node[]=[{i:0,j:0,pos:start,cost:0,score:span}];
  const costs=new Map<string,number>([['0/0',0]]);
  for (let n=0;n<maxOpened && openList.length;n++) {
    openList.sort((a,b)=>b.score-a.score);
    const node=openList.pop()!;
    if (costs.get(node.i+'/'+node.j)!<node.cost) continue;
    if (hypot(node.pos,target)<.92 && direct(node.pos,target,open)) {
      const path=[target];
      for (let prior:Node|undefined=node;prior?.previous;prior=prior.previous) path.push(prior.pos);
      path.reverse();
      const simplified:PersonPoint[]=[];
      let from=start;
      for (let index=0;index<path.length;index++) {
        if (index+1<path.length && direct(from,path[index+1],open)) continue;
        from=path[index];
        simplified.push(from);
      }
      return simplified;
    }
    for (const [di,dj] of directions) {
      const i=node.i+di,j=node.j+dj;
      if (i < -3 || i > end+3 || Math.abs(j)>width) continue;
      const key=i+'/'+j,cost=node.cost+Math.hypot(di,dj)*gridStep;
      if (cost >= (costs.get(key)??Infinity)) continue;
      const pos=at(i,j);
      if (!direct(node.pos,pos,open)) continue;
      costs.set(key,cost);
      openList.push({i,j,pos,cost,score:cost+hypot(pos,target),previous:node});
    }
  }
}
