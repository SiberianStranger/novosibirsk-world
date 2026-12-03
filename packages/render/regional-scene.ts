import * as T from 'three';
import {jubileeShopFront} from './jubilee-shop';
import { northArchitecture } from './north-architecture';
import type { Point, StreetMap } from '../world/area';
import type { RegionalTile, RegionWay } from '../world/regional-tile';
import type { RegionalWorld } from '../world/regional-world';
import { roadFaces } from '../world/regional-road';
import { bridgeSections, footbridgeStructure, foundationEdge, buildingDatum, terrainTriangles } from '../world/physical-terrain';

const terrainColors: Record<string,string> = {
  water:'#7093a4', wood:'#798963', park:'#94a87a', grass:'#a4b88b', farmland:'#b3ad82',
  paving:'#bbb7ab', parking:'#999b97', residential:'#b5b1a1', industrial:'#aaa69d', meadow:'#a3ae79',
};

function groundTexture(tile:RegionalTile) {
  const {data}=tile, canvas=document.createElement('canvas');
  const hasRoads=data.roads.length+data.paths.length+data.rail.length>0;
  const size=tile.spacing===32 || hasRoads ? 1024 : 512;
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='#a5ad87'; ctx.fillRect(0,0,size,size);
  const scale=size/2048;
  ctx.setTransform(scale,0,0,scale,-data.bounds.minX*scale,-data.bounds.minZ*scale);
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
    if (way.tunnel || (way.layer ?? 0)<0 || (way.bridge && way.deckHeightsM)) return;
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();line(way.points);ctx.stroke();
  };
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
  const {vertices,indices}=terrainTriangles(tile,(x,z)=>legacy.legacyCovered(x,z)||!tile.covers(x,z));
  const uv:number[]=[];
  const {nodes}=tile, cells=nodes-1;
  for (let z=0;z<nodes;z++) for (let x=0;x<nodes;x++) {
    uv.push(x/cells,1-z/cells);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(new T.BufferAttribute(indices,1));geometry.computeVertexNormals();
  const material=new T.MeshLambertMaterial({map:groundTexture(tile),alphaTest:.3});
  const mesh=new T.Mesh(geometry,material);
  mesh.receiveShadow=true;
  return mesh;
}

class Faces {
  constructor(private origin:Point) {}
  private vertices:number[]=[];
  private uvs:number[]=[];
  private indices:number[]=[];
  vertex(x:number,y:number,z:number,u:number,v:number) {
    this.uvs.push(u,v);this.vertices.push(x-this.origin[0],y,z-this.origin[1]);return this.vertices.length/3-1;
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
function laneTexture(lanes:number) {
  const canvas=document.createElement('canvas');
  canvas.width=lanes*96;canvas.height=256;
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='#606466';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#dbd9cc';
  for(let lane=1;lane<lanes;lane++) ctx.fillRect(lane*96-2,0,4,64);
  for(const u of [5,canvas.width-8]) ctx.fillRect(u,0,3,256);
  const texture=new T.CanvasTexture(canvas);
  texture.wrapT=T.RepeatWrapping;texture.anisotropy=8;texture.colorSpace=T.SRGBColorSpace;
  return texture;
}

function buildingMeshes(tile:RegionalTile,houses:RegionalTile['localBuildings'],group:T.Group,wall:T.Material,roof:T.Material){
  const origin:Point=[tile.data.bounds.minX,tile.data.bounds.minZ];
  const walls=new Faces(origin),plinths=new Faces(origin),roofs=new Faces(origin);
  for (const house of houses) {
    const ring=house.rings[0];
    const base=buildingDatum(ring,(x,z)=>tile.footprintHeight(x,z),Math.min(32,tile.spacing),house.id), top=base+Math.max(house.height,house.baseHeight+.1);
    if(house.id==='way/51916603')group.add(jubileeShopFront(base,top-base,origin));
    const landmark=northArchitecture(house,base,origin,(x,z)=>tile.footprintHeight(x,z));
    if(landmark)group.add(landmark);
    const loops=house.rings.map(loop=>{
      const pts=loop.map(([x,z])=>new T.Vector2(x,z));
      if (pts.length>2 && pts[0].equals(pts[pts.length-1])) pts.pop();
      return pts;
    });
    for (const loop of loops) for (let i=0;i<loop.length;i++) {
      const a=loop[i],c=loop[(i+1)%loop.length],u=a.distanceTo(c)/14;
      const firstFloor=house.baseHeight>0 ? base+house.baseHeight : Math.min(top,base+.42);
      const floors=house.levels ?? Math.max(1,Math.round((top-firstFloor)/3.2));
      if(house.baseHeight<=0){
        const edge=foundationEdge([a.x,a.y],[c.x,c.y],Math.min(32,tile.spacing));
        for(let j=1;j<edge.length;j++){
          const [px,pz]=edge[j-1],[qx,qz]=edge[j];
          plinths.quad(plinths.vertex(px,tile.footprintHeight(px,pz)-.3,pz,0,0),plinths.vertex(qx,tile.footprintHeight(qx,qz)-.3,qz,0,0),
            plinths.vertex(qx,firstFloor,qz,0,0),plinths.vertex(px,firstFloor,pz,0,0));
        }
      }
      if(!landmark) walls.quad(walls.vertex(a.x,firstFloor,a.y,0,0),walls.vertex(c.x,firstFloor,c.y,u,0),
        walls.vertex(c.x,top,c.y,u,floors/2),walls.vertex(a.x,top,a.y,0,floors/2));
    }
    if(landmark)continue;
    const triangles=T.ShapeUtils.triangulateShape(loops[0],loops.slice(1));
    const points=loops.flat().map(p=>roofs.vertex(p.x,top,p.y,p.x/8,p.y/8));
    for (const [i,j,k] of triangles) roofs.triangle(points[k],points[j],points[i]);
  }
  plinths.add(group,roof);walls.add(group,wall);roofs.add(group,roof);
}

function structures(tile:RegionalTile, group:T.Group, wall:T.Material, roof:T.Material, deck:T.Material, pavement:T.Material, track:T.Material, path:T.Material, marked:(lanes:number)=>T.Material) {
  const b=tile.data.bounds, origin:Point=[b.minX,b.minZ];
  const bridges=new Faces(origin);
  const roadGroups=new Map<T.Material,Faces>();
  const paths=new Set(tile.data.paths);
  for (const way of [...tile.data.paths,...tile.data.roads]) {
    const lanes=Number(way.lanes);
    const arterial=['motorway','trunk','primary','secondary','tertiary'].includes(way.kind);
    const material=paths.has(way) ? path : arterial && Number.isInteger(lanes) && lanes>=2 && lanes<=8 ? marked(lanes) :
      way.kind==='track' ? track : pavement;
    let faces=roadGroups.get(material);
    if(!faces) roadGroups.set(material,faces=new Faces(origin));
    const road=faces;
    roadFaces(tile,way,(polygon,uv)=>{
      const indices=polygon.map(([x,z])=>road.vertex(x,tile.terrain(x,z),z,...uv(x,z)));
      for(let i=2;i<indices.length;i++) road.triangle(indices[0],indices[i-1],indices[i]);
    });
  }
  for(const [material,faces] of roadGroups) faces.add(group,material);
  for (const way of [...tile.data.roads,...tile.data.paths]) {
    if (!way.bridge || !way.deckHeightsM) continue;
    let prevL=0,prevR=0;
    bridgeSections(way,(i,t,x,z)=>Math.max(tile.terrain(x,z),tile.deckAt(way,i,t,x,z))+.035,
      (x,y,z,nx,nz,j)=>{
        const l=bridges.vertex(x+nx,y,z+nz,0,j), r=bridges.vertex(x-nx,y,z-nz,1,j);
        if(j)bridges.quad(prevL,l,r,prevR);
        prevL=l;prevR=r;
      });
    if(tile.data.paths.includes(way)) footbridgeStructure(way,
      (i,t,x,z)=>Math.max(tile.terrain(x,z),tile.deckAt(way,i,t,x,z))+.035,
      (x,z)=>tile.terrain(x,z),tile.data.roads,
      (a,b,c,d)=>bridges.quad(bridges.vertex(...a,0,0),bridges.vertex(...b,0,0),bridges.vertex(...c,0,0),bridges.vertex(...d,0,0)));
  }
  bridges.add(group,deck);
  buildingMeshes(tile,tile.localBuildings,group,wall,roof);
}

export function regionalScene(world:RegionalWorld,facade:T.Texture) {
  const root=new T.Group(), meshes=new Map<string,T.Group>();
  const wall=new T.MeshLambertMaterial({map:facade,side:T.DoubleSide});
  const roof=new T.MeshLambertMaterial({color:0x97948d,side:T.DoubleSide});
  const deck=new T.MeshLambertMaterial({color:0x848887,side:T.DoubleSide});
  const surfaceMaterial=(color:number)=>new T.MeshLambertMaterial({color,side:T.DoubleSide,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
  const pavement=surfaceMaterial(0x777c7b),track=surfaceMaterial(0xa89d7d);
  const path=surfaceMaterial(0xc8c4b8);path.polygonOffsetFactor=-.5;path.polygonOffsetUnits=-1;
  const shared=new Set<T.Material>([wall,roof,deck,pavement,track,path]);
  const laneMaterials=new Map<number,T.MeshLambertMaterial>();
  const marked=(lanes:number)=>{
    let material=laneMaterials.get(lanes);
    if(!material){
      material=surfaceMaterial(0xffffff);material.map=laneTexture(lanes);
      laneMaterials.set(lanes,material);shared.add(material);
    }
    return material;
  };
  const seamGroups=new Map<string,{group:T.Group;signature:string}>();
  function disposeGroup(group:T.Group) {
    group.traverse(o=>{
      if (!(o instanceof T.Mesh)) return;
      o.geometry.dispose();
      if (!shared.has(o.material)) {o.material.map?.dispose();o.material.dispose();}
    });
  }
  function syncBuildings(tile:RegionalTile,parent:T.Group){
    if(!tile.seamBuildings.length)return;
    const previous=seamGroups.get(tile.id);
    if(previous?.signature===tile.footprintSignature)return;
    const group=new T.Group();
    buildingMeshes(tile,tile.seamBuildings,group,wall,roof);
    if(previous){
      parent.remove(previous.group);
      disposeGroup(previous.group);
    }
    parent.add(group);seamGroups.set(tile.id,{group,signature:tile.footprintSignature});
  }
  const drawn=new Set<string>();
  let revision=-1;
  function sync(){
    if (revision===world.revision) return;
    for (const [id,group] of meshes) if (!world.resident.has(id)) {
      root.remove(group);meshes.delete(id);seamGroups.delete(id);
      disposeGroup(group);
    }
    for (const [id,tile] of world.resident) {
      const existing=meshes.get(id);
      if(existing){syncBuildings(tile,existing);continue;}
      const group=new T.Group();
      group.name=id;
      group.position.set(tile.data.bounds.minX,0,tile.data.bounds.minZ);
      const terrain=terrainMesh(tile,world.legacy);
      terrain.onAfterRender=()=>{drawn.add(id);};
      group.add(terrain);
      structures(tile,group,wall,roof,deck,pavement,track,path,marked);
      syncBuildings(tile,group);
      meshes.set(id,group);root.add(group);
      // Keep mesh construction for separate tiles on separate animation frames.
      if (meshes.size<world.resident.size) return;
    }
    revision=world.revision;
  }
  return {root,sync,drawn};
}
