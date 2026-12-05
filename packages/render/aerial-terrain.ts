import * as T from 'three';
import { overviewCells as cells, overviewSize as size, overviewStep as step, type OverviewPage } from '../world/aerial-overview';
import { TILE_SIZE, type RegionalTile } from '../world/regional-tile';
import type { RegionalWorld } from '../world/regional-world';
import { streetGroundColors } from './street-ground-material';

const nodes=cells+1;
const nodeBytes=nodes*nodes*2;
const palette=[streetGroundColors.soil,streetGroundColors.soil,0xb3ad82,streetGroundColors.wood,0xb5b1a1,0x959f82,0x7093a4];
const tileId=(x:number,z:number)=>'r'+Math.floor(x/TILE_SIZE)+'_'+Math.floor(z/TILE_SIZE);

function material(page:OverviewPage) {
  const ground=new Uint8Array(page.buffer,nodeBytes);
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
  const land=new Uint8Array(page.buffer,nodeBytes);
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

export function aerialTerrain(world:RegionalWorld) {
  const root=new T.Group();
  root.name='Aerial terrain overview';
  const meshes=new Map<string,{mesh:T.Mesh<T.BufferGeometry,T.MeshLambertMaterial>;signature:string}>();
  function sync(detail:ReadonlyMap<string,RegionalTile>) {
    for (const [id,{mesh}] of meshes) if (!world.overview.resident.has(id)) {
      root.remove(mesh); mesh.geometry.dispose(); mesh.material.map?.dispose(); mesh.material.dispose(); meshes.delete(id);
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
        old.mesh.geometry.dispose(); old.mesh.geometry=geometry; old.signature=signature;
      } else {
        const mesh=new T.Mesh(geometry,material(page));
        mesh.position.set(x,0,z); mesh.name=id;
        root.add(mesh); meshes.set(id,{mesh,signature});
      }
      // Keep separate page assemblies on separate animation frames.
      break;
    }
  }
  return {root,sync};
}
