import * as T from 'three';
import polygonClipping, { type MultiPolygon, type Polygon } from 'polygon-clipping';
import { polyBounds, type Point, type Square, type StreetMap } from '../world/area';
import { terrainTriangles } from '../world/physical-terrain';
import { railEarthwork } from '../world/rail-earthwork';
import { obMetroPortalCut } from '../world/ob-bridges';
import type { RegionalTile } from '../world/regional-tile';
import { groundRectangle, intersects } from './surface-partition';

type Bounds = Square['bounds'];
export type GroundCover = { bounds: Bounds; rings: Polygon };

export function legacyGroundCover(legacy: StreetMap): GroundCover[] {
  const grid=legacy.data.playableCells;
  const bounds=grid ? grid.ids.map(id=>{
    const [x,z]=id.slice(1).split('_').map(Number);
    return {minX:x*grid.size,minZ:z*grid.size,maxX:(x+1)*grid.size,maxZ:(z+1)*grid.size};
  }) : [legacy.data.bounds];
  return bounds.map(b=>({bounds:b,rings:groundRectangle(b.minX,b.minZ,b.maxX,b.maxZ)}));
}

export function regionalGroundCover(tile: RegionalTile, city: readonly GroundCover[]): GroundCover[] {
  const masks=city.filter(part=>intersects(part.bounds,tile.data.bounds)).map(part=>part.rings);
  if(intersects(obMetroPortalCut.bounds,tile.data.bounds)) masks.push([obMetroPortalCut.ring]);
  return polygonClipping.difference(tile.data.coverage,...masks)
    .map(rings=>({bounds:polyBounds(rings[0]),rings}));
}

/** Triangulate a clipped patch while keeping its holes. The caller supplies the
 * height function so both consumers follow the same heightfield. */
export function groundFaces(rings: Polygon, addVertex: (p:Point)=>number, emit: (a:number,b:number,c:number)=>void) {
  const shape=rings.map(ring=>{
    const loop=ring.map(point=>new T.Vector2(...point));
    if (loop[0]?.equals(loop.at(-1)!)) loop.pop();
    return loop;
  });
  const faces=T.ShapeUtils.triangulateShape(shape[0],shape.slice(1));
  const points=shape.flat().map(p=>addVertex([p.x,p.y]));
  for (const [a,b,c] of faces) emit(points[c],points[b],points[a]);
}

export function clipRegionalTerrain(tile:RegionalTile, legacy:StreetMap, cover:readonly GroundCover[]) {
  const { bounds }=tile.data;
  const { nodes,spacing }=tile;
  const cells=nodes-1;
  const edges=new Set<number>();
  for (const {rings} of cover) for (const ring of rings) for (let i=1;i<ring.length;i++) {
    const [a,b]=[ring[i-1],ring[i]];
    if(a[0]===b[0] && a[0]%spacing===0 || a[1]===b[1] && a[1]%spacing===0) continue;
    const minX=Math.max(0,Math.floor((Math.min(a[0],b[0])-bounds.minX)/spacing));
    const maxX=Math.min(cells-1,Math.floor((Math.max(a[0],b[0])-bounds.minX)/spacing));
    const minZ=Math.max(0,Math.floor((Math.min(a[1],b[1])-bounds.minZ)/spacing));
    const maxZ=Math.min(cells-1,Math.floor((Math.max(a[1],b[1])-bounds.minZ)/spacing));
    // Revisit only squares a contour may touch. The common full-tile interior
    // retains its indexed heightfield and needs no boolean operations.
    for(let r=minZ;r<=maxZ;r++) for(let c=minX;c<=maxX;c++) edges.add(r*cells+c);
  }
  const omit = (x: number, z: number) => {
    const i=Math.floor((x-bounds.minX)/spacing)+cells*Math.floor((z-bounds.minZ)/spacing);
    return edges.has(i)||legacy.legacyCovered(x,z)||!tile.covers(x,z);
  };
  const earthwork = legacy.railway && railEarthwork(tile,legacy.railway);
  const grid = earthwork ? earthwork.triangles(omit) : terrainTriangles(tile,omit);
  if(!edges.size) return grid;
  const vertices=Array.from(grid.vertices),indices=Array.from(grid.indices);
  const index=new Map<string,number>();
  const vertex=([x,z]:Point)=>{
    const key=x+','+z, prior=index.get(key);
    if(prior!==undefined) return prior;
    const c=(x-bounds.minX)/spacing,r=(z-bounds.minZ)/spacing;
    if(Number.isInteger(c)&&Number.isInteger(r)) return r*nodes+c;
    const i=vertices.length/3;
    vertices.push(x-bounds.minX,earthwork?.groundAt(x,z)??tile.terrain(x,z),z-bounds.minZ);
    index.set(key,i);
    return i;
  };
  for(const cell of edges) {
    const col=cell%cells,row=Math.floor(cell/cells),x=bounds.minX+col*spacing,z=bounds.minZ+row*spacing;
    const local=cover.filter(p=>intersects(p.bounds,{minX:x,minZ:z,maxX:x+spacing,maxZ:z+spacing}));
    if(!local.length) continue;
    const divisions=earthwork?.divisionsAt(col,row)??1,pitch=spacing/divisions,polygons=local.map(p=>p.rings);
    for (let j=0;j<divisions;j++) for (let i=0;i<divisions;i++) {
      const left=x+i*pitch,right=x+(i+1)*pitch,top=z+j*pitch,bottom=z+(j+1)*pitch;
      const a:Point=[left,top], b:Point=[left,bottom], c:Point=[right,top], d:Point=[right,bottom];
      for(const triangle of [[a,b,c],[c,b,d]]) {
        const clipped:MultiPolygon=polygonClipping.intersection([triangle],polygons);
        for(const part of clipped) groundFaces(part,vertex,(a,b,c)=>indices.push(a,b,c));
      }
    }
  }
  return { vertices:Float32Array.from(vertices),indices:Uint32Array.from(indices) };
}
