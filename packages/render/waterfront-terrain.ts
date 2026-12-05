import * as T from 'three';
import polygonClipping from 'polygon-clipping';
import { insideRing, insideSurface, polyBounds, type Point, type Square, type Way } from '../world/area';
import type { WaterfrontProfile } from '../world/waterfront';
import { withGroundGrain } from './street-ground-material';

const cell = 128;
const step = 2;
type Bounds = ReturnType<typeof polyBounds>;
const wetRings = (world: Square) => world.surfaces.filter(s=>s.kind==='water'&&s.water==='river').map(s=>s.rings);
const intersects = (a:Bounds,b:Bounds,pad=0) => a.minX<b.maxX+pad && a.maxX>b.minX-pad && a.minZ<b.maxZ+pad && a.maxZ>b.minZ-pad;

function rectangle(x:number,z:number,width:number): Point[] {
  return [[x,z],[x+width,z],[x+width,z+width],[x,z+width],[x,z]];
}

function paintTerrain(world: Square, profile: WaterfrontProfile, x: number, z: number) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=512;
  const ctx=canvas.getContext('2d')!;
  const scale=canvas.width/cell;
  ctx.setTransform(scale,0,0,scale,-x*scale,-z*scale);
  ctx.fillStyle='#a9a397';ctx.fillRect(x,z,cell,cell);
  const bounds=polyBounds(rectangle(x,z,cell));
  const fill=(rings:Point[][],style:string)=>{
    ctx.beginPath();
    for(const ring of rings) {
      ctx.moveTo(...ring[0]);
      for(const p of ring.slice(1))ctx.lineTo(...p);
      ctx.closePath();
    }
    ctx.fillStyle=style;ctx.fill('evenodd');
  };
  const stroke=(points:Point[],width:number,color:string)=>{
    if(points.length<2)return;
    ctx.beginPath();ctx.moveTo(...points[0]);
    for(const p of points.slice(1))ctx.lineTo(...p);
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  };
  const local=world.surfaces.filter(s=>intersects(bounds,polyBounds(s.rings[0]),6));
  const mappedGreen=local.filter(s=>s.kind==='park'||s.kind==='grass'||s.kind==='wood');
  for(const s of mappedGreen) fill(s.rings,s.kind==='wood'?'#78816d':s.kind==='grass'?'#8e9970':'#8b926f');
  let seed=Math.abs((x*961+z*683)|0);
  const random=()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  };
  for(let i=0;i<380;i++){
    const px=x+random()*cell,pz=z+random()*cell;
    const {side}=profile.coordinate(px,pz);
    if(side<8 || !mappedGreen.some(s=>insideSurface(px,pz,s)))continue;
    ctx.fillStyle=random()>.52?'rgba(135,151,94,.25)':'rgba(89,106,70,.2)';
    ctx.beginPath();ctx.ellipse(px,pz,.6+random()*2.9,1.05+random()*4.3,.46,0,Math.PI*2);ctx.fill();
  }
  for(const s of local) {
    if(s.kind==='paving')fill(s.rings,'#b6aea2');
    if(s.kind==='parking')fill(s.rings,'#918d86');
  }
  ctx.lineCap=ctx.lineJoin='round';
  const localWay=(way:Way)=>intersects(bounds,polyBounds(way.points),way.width);
  for(const road of world.roads) {
    if(road.bridge || (road.layer??0)!==0 || !localWay(road))continue;
    stroke(road.points,road.width+.55,'#c0baae');
    stroke(road.points,road.width,'#807c74');
    if(road.kind==='primary'||road.kind==='secondary'){
      ctx.setLineDash([3.0,6.3]);stroke(road.points,.12,'#ddd6c8');ctx.setLineDash([]);
    }
  }
  for(const path of world.paths) {
    if((path.layer??0)<0 || path.kind==='steps'||!localWay(path))continue;
    const main=path.name==='Центральная аллея'||path.name==='Липовая аллея';
    const cycling=path.kind==='cycleway';
    if(!cycling)stroke(path.points,path.width+.42,'#a9a093');
    stroke(path.points,path.width+(main?1.4:0),cycling?'#a26e69':main?'#c4bbae':'#bfb7aa');
  }
  const start=Math.max(0,profile.coordinate(x+cell/2,z+cell/2).station-cell*1.22);
  const end=Math.min(profile.length,start+cell*2.48);
  const line=(lateral:number)=> {
    const points:Point[]=[];
    for(let s=start;s<end;s+=3.2)points.push(profile.pointAt(s,lateral));
    points.push(profile.pointAt(end,lateral));return points;
  };
  const promenade=line(-.65);
  stroke(promenade,9.8,'#a59d91');
  stroke(promenade,9.5,'#c7bfb0');
  stroke(line(5.78),3.25,'#a36560');
  stroke(line(4.12),.28,'#bba673');
  ctx.setLineDash([1.65,2.4]);stroke(line(5.78),.105,'#ede3d5');ctx.setLineDash([]);
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;
  return texture;
}

function terrainChunk(world:Square,profile:WaterfrontProfile,dry:Point[][][],tileX:number,tileZ:number,grain:T.Texture) {
  const tileRings=polygonClipping.intersection(dry,[rectangle(tileX,tileZ,cell)]);
  if(!tileRings.length)return;
  const positions:number[]=[],uvs:number[]=[];
  const partBounds=tileRings.map(part=>({part,bounds:polyBounds(part[0])}));
  function point([x,z]:Point) {
    positions.push(x-tileX,profile.groundHeight(x,z)??.035,z-tileZ);
    uvs.push((x-tileX)/cell,1-(z-tileZ)/cell);
  }
  const isInside=(p:Point) => partBounds.some(({part,bounds})=>
    p[0]>=bounds.minX&&p[0]<=bounds.maxX&&p[1]>=bounds.minZ&&p[1]<=bounds.maxZ&&
    insideRing(...p,part[0])&&!part.slice(1).some(loop=>insideRing(...p,loop)));
  const outcomes=new Map<string,boolean>();
  const inside=(p:Point) => {
    const key=p.join('/');
    let value=outcomes.get(key);
    if(value===undefined){value=isInside(p);outcomes.set(key,value);}
    return value;
  };
  for(let z=tileZ;z<tileZ+cell;z+=step)for(let x=tileX;x<tileX+cell;x+=step) {
    const a:Point=[x,z],b:Point=[x+step,z],c:Point=[x,z+step],d:Point=[x+step,z+step];
    for(const triangle of [[a,c,b],[b,c,d]]) {
      const valid=triangle.map(inside);
      if(valid.every(Boolean)){triangle.forEach(point);continue;}
      if(!valid.some(Boolean)&&!isInside([triangle.reduce((s,p)=>s+p[0]/3,0),triangle.reduce((s,p)=>s+p[1]/3,0)]))continue;
      for(const polygon of polygonClipping.intersection(tileRings,[[...triangle,triangle[0]]])) {
        const rings=polygon.map(loop=>loop.slice(0,-1).map(p=>new T.Vector2(...p)));
        const points=rings.flat();
        for(const face of T.ShapeUtils.triangulateShape(rings[0],rings.slice(1))) for(const i of face.slice().reverse())
          point([points[i].x,points[i].y]);
      }
    }
  }
  if(!positions.length)return;
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));
  g.computeVertexNormals();g.computeBoundingSphere();
  const material=withGroundGrain(new T.MeshLambertMaterial({map:paintTerrain(world,profile,tileX,tileZ),
    color:0xf6f3ed,side:T.DoubleSide}),grain);
  const mesh=new T.Mesh(g,material);
  mesh.position.set(tileX,0,tileZ);
  mesh.name='Waterfront profiled paving, asphalt and gardens';
  mesh.receiveShadow=true;
  return mesh;
}

export async function makeWaterfrontTerrain(world:Square,profile:WaterfrontProfile,grain:T.Texture,
  yieldIfBusy:()=>Promise<void>|undefined) {
  const root=new T.Group();root.name='Mikhailovskaya Embankment terrain';
  const b=profile.bounds;
  const dry=polygonClipping.difference([profile.ring],...wetRings(world));
  for(let z=Math.floor(b.minZ/cell)*cell;z<b.maxZ;z+=cell)for(let x=Math.floor(b.minX/cell)*cell;x<b.maxX;x+=cell) {
    const pause=yieldIfBusy();if(pause)await pause;
    const chunk=terrainChunk(world,profile,dry,x,z,grain);
    if(chunk)root.add(chunk);
  }
  return root;
}
