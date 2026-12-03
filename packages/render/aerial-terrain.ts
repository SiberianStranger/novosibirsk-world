import * as T from 'three';
import { overviewCells as cells, overviewSize as size, overviewStep as step, overviewHeightBytes as nodeBytes,
  overviewSilhouetteOffset, overviewSilhouetteBytes, type OverviewPage } from '../world/aerial-overview';
import { TILE_SIZE, type RegionalTile } from '../world/regional-tile';
import type { RegionalWorld } from '../world/regional-world';

const nodes=cells+1;
const palette=[0xa5ad87,0xa5ad87,0xb3ad82,0x798963,0xb5b1a1,0x959f82,0x7093a4];
const tileId=(x:number,z:number)=>'r'+Math.floor(x/TILE_SIZE)+'_'+Math.floor(z/TILE_SIZE);

function material(page:OverviewPage) {
  const ground=new Uint8Array(page.buffer,nodeBytes,cells*cells);
  const rgb=new Uint8Array(cells*cells*4);
  for (let i=0;i<ground.length;i++) {
    const color=palette[ground[i]] ?? palette[0];
    rgb.set([color>>16 & 255,color>>8 & 255,color & 255,255],i*4);
  }
  const tex=new T.DataTexture(rgb,cells,cells);
  tex.colorSpace=T.SRGBColorSpace; tex.magFilter=T.LinearFilter; tex.minFilter=T.LinearFilter; tex.needsUpdate=true;
  return new T.MeshLambertMaterial({map:tex});
}

export function aerialTerrainGeometry(world:RegionalWorld,page:OverviewPage,detail:ReadonlyMap<string,RegionalTile>) {
  const {x,z}=page;
  const weight=world.transitionWeight({minX:x,minZ:z,maxX:x+size,maxZ:z+size});
  const view=new DataView(page.buffer);
  const land=new Uint8Array(page.buffer,nodeBytes,cells*cells);
  const position:number[]=[];
  const uv:number[]=[];
  const index:number[]=[];
  const vertex=(px:number,y:number,pz:number)=>{
    position.push(px-x,y,pz-z); uv.push((px-x)/size,(pz-z)/size); return position.length/3-1;
  };
  for (let r=0;r<nodes;r++) for (let c=0;c<nodes;c++) {
    const px=x+c*step,pz=z+r*step;
    const raw=view.getUint16((r*nodes+c)*2,true);
    const sampled=raw===65535 ? 0 : (raw*.01-world.manifest.referenceHeightM)*weight(px,pz)-.12;
    // At a selected fine tile's edge, its filtered terrain is authoritative.
    let tile:RegionalTile|undefined;
    if (px%TILE_SIZE===0 || pz%TILE_SIZE===0) {
      for (const [dx,dz] of [[-.01,-.01],[.01,-.01],[-.01,.01],[.01,.01]]) {
        tile=detail.get(tileId(px+dx,pz+dz));
        if (tile) break;
      }
    }
    vertex(px,tile?.terrain(px,pz) ?? sampled,pz);
  }
  for (let r=0;r<cells;r++) for (let c=0;c<cells;c++) {
    const px=x+c*step,pz=z+r*step;
    if (!land[r*cells+c] || detail.has(tileId(px+step/2,pz+step/2))) continue;
    const i=r*nodes+c;
    const sides=[
      [px,pz,0,step,i,px-.01,pz+step/2],
      [px,pz+step,step,0,i+nodes,px+step/2,pz+step+.01],
      [px+step,pz+step,0,-step,i+nodes+1,px+step+.01,pz+step/2],
      [px+step,pz,-step,0,i+1,px+step/2,pz-.01],
    ];
    const adjacent=sides.map(([, , , , ,nx,nz])=>detail.get(tileId(nx,nz)));
    if (!adjacent.some(Boolean)) {
      index.push(i,i+nodes,i+1,i+1,i+nodes,i+nodes+1);
      continue;
    }
    const edge:number[]=[];
    sides.forEach(([sx,sz,dx,dz,corner],side)=>{
      edge.push(corner);
      const tile=adjacent[side];
      if (!tile) return;
      for (let offset=tile.spacing;offset<step;offset+=tile.spacing) {
        const qx=sx+dx*offset/step,qz=sz+dz*offset/step;
        edge.push(vertex(qx,tile.terrain(qx,qz),qz));
      }
    });
    const centre=vertex(px+step/2,(position[(i+1)*3+1]+position[(i+nodes)*3+1])/2,pz+step/2);
    for (let j=0;j<edge.length;j++) index.push(centre,edge[j],edge[(j+1)%edge.length]);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(position,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(index); geometry.computeVertexNormals();
  return geometry;
}

const houseColors=[new T.Color(0xb9b19e),new T.Color(0x9c9e95)];

function addSilhouettes(mesh:T.Mesh,page:OverviewPage,world:RegionalWorld,
  detail:ReadonlyMap<string,RegionalTile>,box:T.BufferGeometry,wall:T.MeshLambertMaterial) {
  if (!page.silhouettes) return;
  const view=new DataView(page.buffer);
  const land=new Uint8Array(page.buffer,nodeBytes,cells*cells);
  const positions=mesh.geometry.getAttribute('position');
  const heightAt=(x:number,z:number)=>{
    const u=Math.max(0,Math.min(cells,x/step)),v=Math.max(0,Math.min(cells,z/step));
    const c=Math.min(cells-1,Math.floor(u)),r=Math.min(cells-1,Math.floor(v)),i=r*nodes+c;
    const a=u-c,b=v-r;
    if (a+b<=1) return (1-a-b)*positions.getY(i)+a*positions.getY(i+1)+b*positions.getY(i+nodes);
    return (a+b-1)*positions.getY(i+nodes+1)+(1-a)*positions.getY(i+nodes)+(1-b)*positions.getY(i+1);
  };
  const candidates=new T.InstancedMesh(box,wall,page.silhouettes);
  candidates.name='Distant mapped buildings';
  const matrix=new T.Matrix4();
  let count=0;
  for (let i=0;i<page.silhouettes;i++) {
    const offset=overviewSilhouetteOffset+i*overviewSilhouetteBytes;
    const x=view.getUint16(offset,true),z=view.getUint16(offset+2,true);
    const width=view.getUint8(offset+4),depth=view.getUint8(offset+5),height=view.getUint8(offset+6);
    if (x>=size || z>=size || !width || !depth || !height || !land[Math.floor(z/step)*cells+Math.floor(x/step)]) continue;
    const corners=[[x-width/2,z-depth/2],[x+width/2,z-depth/2],[x-width/2,z+depth/2],[x+width/2,z+depth/2]];
    if (corners.some(([px,pz])=>world.legacy.legacyCovered(page.x+px,page.z+pz) ||
        detail.has(tileId(page.x+px,page.z+pz)))) continue;
    const base=Math.min(...corners.map(([px,pz])=>heightAt(px,pz)));
    const h=height+Math.max(0,heightAt(x,z)-base);
    matrix.makeScale(width,h,depth).setPosition(x,base+h/2,z);
    candidates.setMatrixAt(count,matrix);
    candidates.setColorAt(count++,houseColors[view.getUint8(offset+7)] ?? houseColors[0]);
  }
  if (!count) {candidates.dispose();return;}
  candidates.count=count;
  mesh.add(candidates);
  return candidates;
}

export function aerialTerrain(world:RegionalWorld) {
  const root=new T.Group();
  root.name='Aerial terrain overview';
  const box=new T.BoxGeometry(1,1,1),wall=new T.MeshLambertMaterial();
  const meshes=new Map<string,{mesh:T.Mesh<T.BufferGeometry,T.MeshLambertMaterial>;houses?:T.InstancedMesh;signature:string}>();
  function sync(detail:ReadonlyMap<string,RegionalTile>) {
    for (const [id,{mesh,houses}] of meshes) if (!world.overview.resident.has(id)) {
      root.remove(mesh); houses?.dispose(); mesh.geometry.dispose(); mesh.material.map?.dispose(); mesh.material.dispose(); meshes.delete(id);
    }
    for (const [id,page] of world.overview.resident) {
      const {x,z}=page;
      const nearby=new Map([...detail].filter(([,t])=>{
        const b=t.data.bounds;
        return b.maxX>=x && b.maxZ>=z && b.minX<=x+size && b.minZ<=z+size;
      }));
      const signature=[...nearby.keys()].join(',');
      const old=meshes.get(id);
      if (old?.signature===signature) continue;
      const geometry=aerialTerrainGeometry(world,page,nearby);
      if (old) {
        if (old.houses) {old.mesh.remove(old.houses);old.houses.dispose();}
        old.mesh.geometry.dispose(); old.mesh.geometry=geometry; old.signature=signature;
        old.houses=addSilhouettes(old.mesh,page,world,nearby,box,wall);
      } else {
        const mesh=new T.Mesh(geometry,material(page));
        mesh.position.set(x,0,z); mesh.name=id;
        const houses=addSilhouettes(mesh,page,world,nearby,box,wall);
        root.add(mesh); meshes.set(id,{mesh,houses,signature});
      }
      // Keep separate page assemblies on separate animation frames.
      break;
    }
  }
  return {root,sync};
}
