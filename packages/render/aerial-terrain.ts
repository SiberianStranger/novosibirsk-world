import * as T from 'three';
import polygonClipping from 'polygon-clipping';
import { overviewCells as cells, overviewSize as size, overviewStep as step, overviewHydroRecord,
  overviewHydroSide, overviewSilhouetteBytes, overviewSilhouetteOffset, type OverviewPage } from '../world/aerial-overview';
import type { Point } from '../world/area';
import { foundationEdge } from '../world/physical-terrain';
import { TILE_SIZE, type RegionalTile } from '../world/regional-tile';
import type { RegionalWorld } from '../world/regional-world';
import { streetGroundColors, streetWaterColor, withWaterShading } from './street-ground-material';
import { groundRectangle, intersects } from './surface-partition';
import { groundFaces, legacyGroundCover, regionalGroundCover, type GroundCover } from './terrain-coverage';

const nodes=cells+1;
const nodeBytes=nodes*nodes*2;
const palette=[streetGroundColors.soil,streetGroundColors.soil,0xb3ad82,streetGroundColors.wood,0xb5b1a1,0x959f82,streetWaterColor];
const tileId=(x:number,z:number)=>'r'+Math.floor(x/TILE_SIZE)+'_'+Math.floor(z/TILE_SIZE);

function hydroTexture(page:OverviewPage) {
  if(!page.hydroTiles) return;
  const data=new Uint8Array(page.buffer);
  const offset=overviewSilhouetteOffset+page.silhouettes*overviewSilhouetteBytes+2;
  const slots=Array.from({length:page.hydroTiles},(_,i)=>data[offset+i*overviewHydroRecord]);
  const xs=slots.map(slot=>slot%16),zs=slots.map(slot=>Math.floor(slot/16));
  const x=Math.min(...xs), z=Math.min(...zs),side=overviewHydroSide;
  const columns=Math.max(...xs)-x+1,rows=Math.max(...zs)-z+1;
  const width=columns*side,height=rows*side, pixels=new Uint8Array(width*height);
  for(let i=0;i<slots.length;i++) {
    const px=(xs[i]-x)*side,pz=(zs[i]-z)*side;
    const from=offset+i*overviewHydroRecord+1;
    for(let row=0;row<side;row++) for(let column=0;column<side;column++) {
      const at=row*side+column;
      pixels[(pz+row)*width+px+column]=(data[from+(at>>2)]>>(2*(at&3)))&3;
    }
  }
  const texture=new T.DataTexture(pixels,width,height,T.RedFormat);
  texture.needsUpdate=true;
  return {texture,offset:new T.Vector2(x/16,z/16),scale:new T.Vector2(16/columns,16/rows)};
}

function material(page:OverviewPage) {
  const ground=new Uint8Array(page.buffer,nodeBytes,cells*cells);
  const hydro=hydroTexture(page);
  const rgb=new Uint8Array(cells*cells*4);
  for (let i=0;i<ground.length;i++) {
    const color=palette[ground[i]] ?? palette[0];
    rgb.set([color>>16 & 255,color>>8 & 255,color & 255,ground[i]===6 ? 64 : 255],i*4);
  }
  const tex=new T.DataTexture(rgb,cells,cells);
  tex.colorSpace=T.SRGBColorSpace; tex.magFilter=T.LinearFilter; tex.minFilter=T.LinearFilter; tex.needsUpdate=true;
  const result=new T.MeshLambertMaterial({map:tex});
  if(hydro) {
    result.userData.hydro=hydro.texture;
    result.customProgramCacheKey=()=> 'overview-hydro';
    result.onBeforeCompile=shader=>{
      shader.uniforms.hydro={value:hydro.texture};
      shader.uniforms.hydroOffset={value:hydro.offset};
      shader.uniforms.hydroScale={value:hydro.scale};
      shader.uniforms.hydroWater={value:new T.Color(palette[6])};
      shader.uniforms.hydroSoil={value:new T.Color(palette[1])};
      shader.fragmentShader=`
        uniform sampler2D hydro;
        uniform vec2 hydroOffset, hydroScale;
        uniform vec3 hydroWater, hydroSoil;
        ${shader.fragmentShader}`.replace('#include <map_fragment>',`
        vec4 land=texture2D(map,vMapUv);
        vec2 wetUv=(vMapUv-hydroOffset)*hydroScale;
        if(all(greaterThanEqual(wetUv,vec2(0.0))) && all(lessThan(wetUv,vec2(1.0)))){
          float hydroKind=texture2D(hydro,wetUv).r*255.0;
          if(hydroKind>1.5) land=vec4(hydroWater,.25);
          else if(hydroKind>.5 && land.a<.995) land=vec4(hydroSoil,1.0);
        }
        diffuseColor*=land;
      `);
    };
  }
  return withWaterShading(result);
}

export function aerialTerrainGeometry(world:RegionalWorld,page:OverviewPage,detail:ReadonlyMap<string,RegionalTile>,
  city=legacyGroundCover(world.legacy)) {
  const {x,z}=page;
  const pageBounds={minX:x,minZ:z,maxX:x+size,maxZ:z+size};
  const weight=world.transitionWeight(pageBounds);
  const cityOnPage=city.filter(part=>intersects(part.bounds,pageBounds));
  const regional=new Map([...detail].map(([id,tile])=>[id,regionalGroundCover(tile,city)]));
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
    const sampled=raw===65535 ? 0 : (raw*.01-world.manifest.referenceHeightM)*weight(px,pz);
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
    if (!land[r*cells+c]) continue;
    const i=r*nodes+c;
    const bounds={minX:px,minZ:pz,maxX:px+step,maxZ:pz+step};
    const id=tileId(px+step/2,pz+step/2),tile=detail.get(id);
    const cutouts=[...cityOnPage,...(regional.get(id)??[])].filter(p=>intersects(bounds,p.bounds));
    if(cutouts.length) {
      const pieces=polygonClipping.difference(groundRectangle(px,pz,px+step,pz+step),...cutouts.map(p=>p.rings));
      const height=([qx,qz]:Point)=>{
        if(tile) return tile.terrain(qx,qz);
        if(weight(qx,qz)===0) return 0;
        const u=(qx-px)/step,v=(qz-pz)/step;
        const a=position[3*i+1],b=position[3*(i+1)+1],c=position[3*(i+nodes)+1],d=position[3*(i+nodes+1)+1];
        return u+v<=1 ? a+u*(b-a)+v*(c-a) : d+(1-u)*(c-d)+(1-v)*(b-d);
      };
      for(const part of pieces) {
        const rings=tile ? part.map(ring=>ring.slice(1).flatMap((b,k)=>foundationEdge(ring[k],b,tile.spacing).slice(0,-1))) : part;
        groundFaces(rings,p=>vertex(p[0],height(p),p[1]),(a,b,c)=>index.push(a,b,c));
      }
      continue;
    }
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
  if(!page.silhouettes) return;
  const view=new DataView(page.buffer);
  const land=new Uint8Array(page.buffer,nodeBytes,cells*cells);
  const positions=mesh.geometry.getAttribute('position');
  const heightAt=(x:number,z:number)=>{
    const u=Math.max(0,Math.min(cells,x/step)),v=Math.max(0,Math.min(cells,z/step));
    const c=Math.min(cells-1,Math.floor(u)),r=Math.min(cells-1,Math.floor(v)),i=r*nodes+c;
    const a=u-c,b=v-r;
    if(a+b<=1) return (1-a-b)*positions.getY(i)+a*positions.getY(i+1)+b*positions.getY(i+nodes);
    return (a+b-1)*positions.getY(i+nodes+1)+(1-a)*positions.getY(i+nodes)+(1-b)*positions.getY(i+1);
  };
  const candidates=new T.InstancedMesh(box,wall,page.silhouettes);
  candidates.name='Distant mapped buildings';
  const matrix=new T.Matrix4();
  let count=0;
  for(let i=0;i<page.silhouettes;i++) {
    const offset=overviewSilhouetteOffset+i*overviewSilhouetteBytes;
    const x=view.getUint16(offset,true),z=view.getUint16(offset+2,true);
    const width=view.getUint8(offset+4),depth=view.getUint8(offset+5),height=view.getUint8(offset+6);
    if(x>=size||z>=size||!width||!depth||!height||!land[Math.floor(z/step)*cells+Math.floor(x/step)]) continue;
    const corners=[[x-width/2,z-depth/2],[x+width/2,z-depth/2],[x-width/2,z+depth/2],[x+width/2,z+depth/2]];
    if(corners.some(([px,pz])=>{
      const qx=page.x+px,qz=page.z+pz;
      return world.legacy.legacyCovered(qx,qz)||detail.get(tileId(qx,qz))?.covers(qx,qz);
    })) continue;
    const base=Math.min(...corners.map(([px,pz])=>heightAt(px,pz)));
    const h=height+Math.max(0,heightAt(x,z)-base);
    matrix.makeScale(width,h,depth).setPosition(x,base+h/2,z);
    candidates.setMatrixAt(count,matrix);
    candidates.setColorAt(count++,houseColors[view.getUint8(offset+7)]??houseColors[0]);
  }
  if(!count){candidates.dispose();return;}
  candidates.count=count;
  mesh.add(candidates);
  return candidates;
}

export function aerialTerrain(world:RegionalWorld,city=legacyGroundCover(world.legacy)) {
  const root=new T.Group();
  root.name='Aerial terrain overview';
  const box=new T.BoxGeometry(1,1,1),wall=new T.MeshLambertMaterial();
  const meshes=new Map<string,{mesh:T.Mesh<T.BufferGeometry,T.MeshLambertMaterial>;houses?:T.InstancedMesh;
    signature:string;owners:string}>();
  function sync(detail:ReadonlyMap<string,RegionalTile>) {
    for (const [id,{mesh,houses}] of meshes) if (!world.overview.resident.has(id)) {
      root.remove(mesh);
      houses?.dispose();
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.userData.hydro?.dispose();
      mesh.material.dispose();
      meshes.delete(id);
    }
    let assembled=false;
    for (const [id,page] of world.overview.resident) {
      const {x,z}=page;
      const nearby=new Map([...detail].filter(([,t])=>{
        const b=t.data.bounds;
        return b.maxX>=x && b.maxZ>=z && b.minX<=x+size && b.minZ<=z+size;
      }));
      const signature=[...nearby.keys()].join(',');
      const bounds={minX:x,minZ:z,maxX:x+size,maxZ:z+size};
      const owners=[...nearby].filter(([,t])=>intersects(t.data.bounds,bounds)).map(([key])=>key).join(',');
      const old=meshes.get(id);
      if (old?.signature===signature) continue;
      // A rendered tile's interior ownership changes in the same frame. New
      // pages and neighbouring stitch updates may spread across frames.
      if(assembled && (!old || old.owners===owners)) continue;
      const geometry=aerialTerrainGeometry(world,page,nearby,city);
      if (old) {
        if(old.houses){old.mesh.remove(old.houses);old.houses.dispose();}
        old.mesh.geometry.dispose(); old.mesh.geometry=geometry; old.signature=signature;
        old.owners=owners;
        old.houses=addSilhouettes(old.mesh,page,world,nearby,box,wall);
      } else {
        const mesh=new T.Mesh(geometry,material(page));
        mesh.position.set(x,0,z); mesh.name=id;
        const houses=addSilhouettes(mesh,page,world,nearby,box,wall);
        root.add(mesh); meshes.set(id,{mesh,houses,signature,owners});
      }
      assembled=true;
    }
  }
  return {root,sync};
}
