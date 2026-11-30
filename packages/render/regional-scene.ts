import * as T from 'three';
import type { Point, StreetMap } from '../world/area';
import type { RegionalTile, RegionWay } from '../world/regional-tile';
import type { RegionalWorld } from '../world/regional-world';

const terrainColors: Record<string,string> = {
  water:'#7093a4', wood:'#798963', park:'#94a87a', grass:'#a4b88b', farmland:'#b3ad82',
  paving:'#bbb7ab', parking:'#999b97', residential:'#b5b1a1', industrial:'#aaa69d', meadow:'#a3ae79',
};

function groundTexture(tile:RegionalTile) {
  const {data}=tile, size=1024, canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='#a5ad87'; ctx.fillRect(0,0,size,size);
  ctx.setTransform(.5,0,0,.5,-data.bounds.minX/2,-data.bounds.minZ/2);
  function line(points:Point[]) {
    ctx.moveTo(...points[0]);
    for (let i=1;i<points.length;i++) ctx.lineTo(...points[i]);
  }
  for (const s of data.surfaces) {
    if (!terrainColors[s.kind]) continue;
    ctx.fillStyle=terrainColors[s.kind]; ctx.beginPath();
    for (const ring of s.rings) {line(ring);ctx.closePath();}
    ctx.fill('evenodd');
  }
  ctx.lineJoin=ctx.lineCap='round';
  const stroke=(way:RegionWay,color:string,width:number)=>{
    if (way.tunnel || (way.layer ?? 0)<0) return;
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();line(way.points);ctx.stroke();
  };
  for (const way of data.paths) stroke(way,'#c8c4b8',way.width);
  for (const way of data.roads) stroke(way,'#bdbbad',way.width+1.5);
  for (const way of data.roads) stroke(way,way.kind==='track'?'#a89d7d':'#777c7b',way.width);
  for (const way of data.rail) stroke(way,'#776d66',1.65);
  ctx.globalCompositeOperation='destination-in';
  ctx.fillStyle='#fff';ctx.beginPath();
  for (const polygon of data.coverage) for (const ring of polygon) {line(ring);ctx.closePath();}
  ctx.fill('evenodd');
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;
  return texture;
}

function terrainMesh(tile:RegionalTile,legacy:StreetMap) {
  const {minX,minZ}=tile.data.bounds;
  const positions:number[]=[],uv:number[]=[],indices:number[]=[];
  for (let z=0;z<=64;z++) for (let x=0;x<=64;x++) {
    const i=z*65+x;
    positions.push(minX+x*32,tile.heights[i],minZ+z*32); uv.push(x/64,1-z/64);
    if (x===64 || z===64 || legacy.legacyCovered(minX+x*32+16,minZ+z*32+16)) continue;
    indices.push(i,i+65,i+1,i+1,i+65,i+66);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  const material=new T.MeshLambertMaterial({map:groundTexture(tile),alphaTest:.3});
  const mesh=new T.Mesh(geometry,material);
  mesh.receiveShadow=true;
  return mesh;
}

class Faces {
  private vertices:number[]=[];
  private uvs:number[]=[];
  private indices:number[]=[];
  vertex(x:number,y:number,z:number,u:number,v:number) {
    this.uvs.push(u,v);this.vertices.push(x,y,z);return this.vertices.length/3-1;
  }
  triangle(a:number,b:number,c:number) { this.indices.push(a,b,c); }
  quad(a:number,b:number,c:number,d:number) {this.indices.push(a,b,c,a,c,d);}
  add(group:T.Group,material:T.Material) {
    if (!this.indices.length) return;
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.vertices,3));g.setAttribute('uv',new T.Float32BufferAttribute(this.uvs,2));
    g.setIndex(this.indices);g.computeVertexNormals();group.add(new T.Mesh(g,material));
  }
}
function structures(tile:RegionalTile, group:T.Group, wall:T.Material, roof:T.Material, deck:T.Material) {
  const walls=new Faces(),roofs=new Faces(),bridges=new Faces(), b=tile.data.bounds;
  for (const house of tile.data.buildings) {
    const ring=house.rings[0], cx=ring[0][0],cz=ring[0][1];
    // A crossing building is repeated in its colliding tiles. Draw the copy that owns its first vertex.
    if (cx<b.minX || cx>=b.maxX || cz<b.minZ || cz>=b.maxZ) continue;
    const base=tile.terrain(cx,cz), top=base+house.height;
    const loops=house.rings.map(loop=>{
      const pts=loop.map(([x,z])=>new T.Vector2(x,z));
      if (pts.length>2 && pts[0].equals(pts[pts.length-1])) pts.pop();
      return pts;
    });
    for (const loop of loops) for (let i=0;i<loop.length;i++) {
      const a=loop[i],c=loop[(i+1)%loop.length],u=a.distanceTo(c)/14;
      const lowA=house.baseHeight>0 ? base+house.baseHeight : tile.terrain(a.x,a.y)-.3;
      const lowC=house.baseHeight>0 ? base+house.baseHeight : tile.terrain(c.x,c.y)-.3;
      walls.quad(walls.vertex(a.x,lowA,a.y,0,lowA/6),walls.vertex(c.x,lowC,c.y,u,lowC/6),
        walls.vertex(c.x,top,c.y,u,top/6),walls.vertex(a.x,top,a.y,0,top/6));
    }
    const triangles=T.ShapeUtils.triangulateShape(loops[0],loops.slice(1));
    const points=loops.flat().map(p=>roofs.vertex(p.x,top,p.y,p.x/8,p.y/8));
    for (const [i,j,k] of triangles) roofs.triangle(points[k],points[j],points[i]);
  }
  for (const way of [...tile.data.roads,...tile.data.paths]) {
    if (!way.bridge || !way.deckHeightsM) continue;
    for (let i=1;i<way.points.length;i++) {
      const a=way.points[i-1],b=way.points[i],dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);
      if (!length) continue;
      const nx=-dz/length*way.width/2,nz=dx/length*way.width/2,n=Math.ceil(length/8);
      let prevL=0,prevR=0;
      for (let j=0;j<=n;j++) {
        const t=j/n,x=a[0]+t*dx,z=a[1]+t*dz;
        const y=Math.max(tile.terrain(x,z),tile.deckAt(way,i,t,x,z))+.035;
        const l=bridges.vertex(x+nx,y,z+nz,0,j), r=bridges.vertex(x-nx,y,z-nz,1,j);
        if(j)bridges.quad(prevL,l,r,prevR);
        prevL=l;prevR=r;
      }
    }
  }
  walls.add(group,wall);roofs.add(group,roof);bridges.add(group,deck);
}

export function regionalScene(world:RegionalWorld,facade:T.Texture) {
  const root=new T.Group(), meshes=new Map<string,T.Group>();
  const wall=new T.MeshLambertMaterial({map:facade,side:T.DoubleSide});
  const roof=new T.MeshLambertMaterial({color:0x97948d,side:T.DoubleSide});
  const deck=new T.MeshLambertMaterial({color:0x848887,side:T.DoubleSide});
  const drawn=new Set<string>();
  let revision=-1;
  function sync(){
    if (revision===world.revision) return;
    for (const [id,group] of meshes) if (!world.resident.has(id)) {
      root.remove(group);meshes.delete(id);
      group.traverse(o=>{
        if (!(o instanceof T.Mesh)) return;
        o.geometry.dispose();
        if (o.material!==wall && o.material!==roof && o.material!==deck) {o.material.map?.dispose();o.material.dispose();}
      });
    }
    for (const [id,tile] of world.resident) {
      if (meshes.has(id)) continue;
      const group=new T.Group();
      group.name=id;
      const terrain=terrainMesh(tile,world.legacy);
      terrain.onAfterRender=()=>{drawn.add(id);};
      group.add(terrain);
      structures(tile,group,wall,roof,deck);
      meshes.set(id,group);root.add(group);
      // Keep mesh construction for separate tiles on separate animation frames.
      if (meshes.size<world.resident.size) return;
    }
    revision=world.revision;
  }
  return {root,sync,drawn};
}
