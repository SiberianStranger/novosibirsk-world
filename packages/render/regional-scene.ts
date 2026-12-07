import * as T from 'three';
import { windowSeed } from './weather/window-occupancy';
import { genericWindowAddress, markGenericWindowMaterial, type GenericWindowAddress } from './weather/generic-window-lighting';
import {jubileeShopFront} from './jubilee-shop';
import { northArchitecture } from './north-architecture';
import { southArchitecture } from './south-campus';
import { dachaGable, dachaProfile, lowRiseSites } from '../world/south-dacha';
import { southStreetFurniture } from './south-street-furniture';
import { insideSurface, type Point, type StreetMap } from '../world/area';
import type { RegionalTile, RegionWay } from '../world/regional-tile';
import type { RegionalWorld } from '../world/regional-world';
import { regionalGroundWays, roadContext, roadFaces, roadStrips } from '../world/regional-road';
import { bridgeSections, roadBridgeSections, footbridgeStructure, foundationEdge, buildingDatum } from '../world/physical-terrain';
import { rebuiltObSpan } from '../world/ob-bridges';
import { tramNetworkOwnsTrack, tramPhysicalEdges } from '../world/tram-track';
import { aerialTerrain } from './aerial-terrain';
import { clipRegionalTerrain, legacyGroundCover, regionalGroundCover, type GroundCover } from './terrain-coverage';
import { regionalGreen } from './regional-green';
import { streetGroundColors, streetWaterColor, withGroundGrain, withLanePaint, withWaterShading,
  type StreetGroundTextures } from './street-ground-material';
import { frontagePaving, wayCover } from './street-cover';
import { resolveBuildingArchetype, type EnrichedBuilding } from '../world/housing-series';
import { pitchedRoofGeometry, seriesFacadeDetails } from './generic-buildings';

const hex=(color:number)=>'#'+color.toString(16).padStart(6,'0');

export const terrainColors: Record<string,string> = {
  water:hex(streetWaterColor), wood:hex(streetGroundColors.wood), park:hex(streetGroundColors.park),
  grass:hex(streetGroundColors.grass), farmland:'#b3ad82', farmyard:'#9f937a', heath:'#9b9e76',
  paving:'#bbb7ab', parking:'#999b97', residential:'#b5b1a1', industrial:'#aaa69d', meadow:'#a3ae79',
  commercial:'#b0a997', allotments:'#87946b', orchard:'#849964', cemetery:'#7d8a68',
  'rail-yard':'#9e988a', wetland:'#959f82', scrub:'#929976', sand:'#cfc39f', beach:'#d8cca8',
};
export const groundOrder=['residential','allotments','commercial','industrial','rail-yard','farmland','farmyard','heath',
  'scrub','orchard','cemetery','wetland','meadow','grass','park','wood','sand','beach','parking','paving','water'];

const coverColors={asphalt:'#5a5b59',paving:'#9e9789',soil:'#8e7f67',grass:terrainColors.grass};

type GroundWays = ReturnType<typeof regionalGroundWays>;

function groundTexture(tile:RegionalTile, aprons:Point[][], streets: GroundWays | undefined,
  ownsRailway: (id: string) => boolean) {
  const {data}=tile, canvas=document.createElement('canvas');
  const hasRoads=data.roads.length+data.paths.length+data.rail.length+
    (streets?.roads.length??0)+(streets?.paths.length??0)>0;
  const size=tile.spacing===32 || hasRoads ? 1024 : 512;
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle=hex(streetGroundColors.soil); ctx.fillRect(0,0,size,size);
  const scale=size/2048;
  ctx.setTransform(scale,0,0,scale,-data.bounds.minX*scale,-data.bounds.minZ*scale);
  function line(points:Point[]) {
    ctx.moveTo(...points[0]);
    for (let i=1;i<points.length;i++) ctx.lineTo(...points[i]);
  }
  const ordered=[...data.surfaces].sort((a,b)=>groundOrder.indexOf(a.kind)-groundOrder.indexOf(b.kind));
  function polygon(rings:Point[][],color:string) {
    ctx.fillStyle=color;ctx.beginPath();
    for (const ring of rings) {line(ring);ctx.closePath();}
    ctx.fill('evenodd');
  }
  for (const s of ordered) {
    if (groundOrder.indexOf(s.kind)>=groundOrder.indexOf('grass') || !terrainColors[s.kind]) continue;
    polygon(s.rings,terrainColors[s.kind]);
  }
  for (const apron of aprons) polygon([apron],terrainColors.paving);
  for (const s of ordered) {
    if (groundOrder.indexOf(s.kind)<groundOrder.indexOf('grass')) continue;
    if (!terrainColors[s.kind]) continue;
    polygon(s.rings,terrainColors[s.kind]);
  }
  ctx.globalCompositeOperation='destination-out';
  for (const s of ordered) if(s.kind==='water') polygon(s.rings,'rgba(0,0,0,.75)');
  ctx.globalCompositeOperation='source-over';
  ctx.lineJoin=ctx.lineCap='round';
  const stroke=(way:RegionWay,color:string,width:number)=>{
    if (way.tunnel || (way.layer ?? 0)<0 || (way.bridge && way.deckHeightsM)) return;
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();line(way.points);ctx.stroke();
  };
  for (const way of data.rail) if (!rebuiltObSpan(way.id) && !tramNetworkOwnsTrack(way.id) && !ownsRailway(way.id))
    stroke(way,'#776d66',1.65);
  if (streets) {
    for (const [ways, pedestrian] of [[streets.paths, true],[streets.roads, false]] as const) {
      for (const way of ways) if (!rebuiltObSpan(way.id)) {
        ctx.fillStyle=coverColors[wayCover(way,pedestrian)];
        ctx.beginPath();
        for (const { quad } of roadStrips(way)) { line(quad);ctx.closePath(); }
        ctx.fill();
      }
    }
    const { minX, maxX, minZ, maxZ } = data.bounds;
    ctx.strokeStyle = '#81776d';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (const { points: [a, b] } of tramPhysicalEdges) {
      if (Math.max(a[0], b[0]) < minX || Math.min(a[0], b[0]) > maxX ||
          Math.max(a[1], b[1]) < minZ || Math.min(a[1], b[1]) > maxZ) continue;
      ctx.moveTo(...a);
      ctx.lineTo(...b);
    }
    ctx.stroke();
  }
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;
  return texture;
}

function terrainMesh(tile:RegionalTile,legacy:StreetMap,cover:readonly GroundCover[],grain:T.Texture,map:T.Texture) {
  const {vertices,indices}=clipRegionalTerrain(tile,legacy,cover);
  const uv:number[]=[];
  const {bounds}=tile.data;
  for (let i=0;i<vertices.length;i+=3) {
    uv.push(vertices[i]/(bounds.maxX-bounds.minX),1-vertices[i+2]/(bounds.maxZ-bounds.minZ));
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(new T.BufferAttribute(indices,1));geometry.computeVertexNormals();
  const material=withWaterShading(withGroundGrain(new T.MeshLambertMaterial({map}),grain));
  const group = new T.Group();
  const add = (section: T.BufferGeometry) => {
    const mesh = new T.Mesh(section, material);
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  if (indices.length <= 96_000) {
    add(geometry);
    return { group, material };
  }
  // Keep the original normals, UVs and triangles. Bound each section by
  // the vertices it actually references so Three can cull it independently.
  const chunks = new Map<string, { indices: number[]; bounds: T.Box3 }>();
  const point = new T.Vector3();
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const x = Math.floor((vertices[a] + vertices[b] + vertices[c]) / 1536);
    const z = Math.floor((vertices[a + 2] + vertices[b + 2] + vertices[c + 2]) / 1536);
    const key = `${x},${z}`;
    let chunk = chunks.get(key);
    if (!chunk) {
      chunk = { indices: [], bounds: new T.Box3() };
      chunks.set(key, chunk);
    }
    for (let corner = i; corner < i + 3; corner++) {
      const index = indices[corner];
      chunk.indices.push(index);
      chunk.bounds.expandByPoint(point.fromArray(vertices, index * 3));
    }
  }
  for (const chunk of chunks.values()) {
    const section = new T.BufferGeometry();
    for (const name of ['position', 'normal', 'uv']) section.setAttribute(name, geometry.getAttribute(name));
    section.setIndex(new T.BufferAttribute(Uint32Array.from(chunk.indices), 1));
    section.boundingBox = chunk.bounds;
    section.boundingSphere = chunk.bounds.getBoundingSphere(new T.Sphere());
    add(section);
  }
  geometry.dispose();
  return { group, material };
}

class Faces {
  constructor(private origin:Point) {}
  private vertices:number[]=[];
  private uvs:number[]=[];
  private colors:number[]=[];
  private roomAddresses:number[]=[];
  room?:GenericWindowAddress;
  tint?:readonly number[];
  private indices:number[]=[];
  vertex(x:number,y:number,z:number,u:number,v:number) {
    if (this.tint) this.colors.push(...this.tint);
    if (this.room) this.roomAddresses.push(...this.room);
    this.uvs.push(u,v);this.vertices.push(x-this.origin[0],y,z-this.origin[1]);return this.vertices.length/3-1;
  }
  triangle(a:number,b:number,c:number) { this.indices.push(a,b,c); }
  quad(a:number,b:number,c:number,d:number) {this.indices.push(a,b,c,a,c,d);}
  add(group:T.Group,material:T.Material) {
    if (!this.indices.length) return;
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.vertices,3));g.setAttribute('uv',new T.Float32BufferAttribute(this.uvs,2));
    if(this.colors.length)g.setAttribute('color',new T.Float32BufferAttribute(this.colors,3));
    if(this.roomAddresses.length)g.setAttribute('buildingWindow',new T.Float32BufferAttribute(this.roomAddresses,3));
    g.setIndex(this.indices);g.computeVertexNormals();group.add(new T.Mesh(g,material));
  }
}
function laneTexture(lanes:number) {
  const canvas=document.createElement('canvas');
  canvas.width=lanes*96;canvas.height=256;
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='#dbd9cc';
  for(let lane=1;lane<lanes;lane++) ctx.fillRect(lane*96-2,0,4,64);
  for(const u of [5,canvas.width-8]) ctx.fillRect(u,0,3,256);
  const texture=new T.CanvasTexture(canvas);
  texture.wrapT=T.RepeatWrapping;texture.anisotropy=8;texture.colorSpace=T.SRGBColorSpace;
  return texture;
}

function buildingMeshes(tile:RegionalTile,houses:RegionalTile['localBuildings'],group:T.Group,wall:T.Material,roof:T.Material,dachaWall:T.Material,dachaRoof:T.Material,dachaGlass:T.Material){
  const origin:Point=[tile.data.bounds.minX,tile.data.bounds.minZ];
  const walls=new Faces(origin),plinths=new Faces(origin),roofs=new Faces(origin);
  const cabinWalls=new Faces(origin), cabinRoofs=new Faces(origin), cabinDetails=new Faces(origin), cabinLights=new Faces(origin);
  plinths.tint=[.62,.60,.57];
  roofs.tint=[.59,.58,.55];
  const allotments=lowRiseSites({id:tile.id,surfaces:tile.data.surfaces});
  const footprint = (x: number, z: number) => tile.footprintHeight(x,z);
  for (const house of houses) {
    const enriched=house as EnrichedBuilding;
    const archetype=resolveBuildingArchetype(enriched);
    const ring=house.rings[0];
    const cabin=dachaProfile(house,allotments);
    const base=buildingDatum(ring,(x,z)=>tile.footprintHeight(x,z),Math.min(32,tile.spacing),house.id);
    const top=base+(cabin ? cabin.shape === 'gable' ? cabin.eave : cabin.ridge : Math.max(house.height,house.baseHeight+.1));
    const selected=Math.abs(Math.round(ring[0][0]*3+ring[0][1]*7))%facadeTints.length;
    const baseTint=facadeTints[selected];
    walls.tint=enriched.buildingColour
      ? archetype.wallTint
      : archetype.series || enriched.buildingMaterial
        ? [archetype.wallTint[0]*(.94+.12*baseTint[0]), archetype.wallTint[1]*(.94+.12*baseTint[1]), archetype.wallTint[2]*(.94+.12*baseTint[2])]
        : house.kind==='industrial' || house.kind==='warehouse' ? [.83,.88,.90] : baseTint;
    const wallFaces=cabin ? cabinWalls : walls;
    const roofFaces=cabin ? cabinRoofs : roofs;
    if (cabin) { cabinWalls.tint=cabin.wall; cabinRoofs.tint=cabin.roof; }
    else { roofs.tint=archetype.roofTint; }
    if(house.id==='way/51916603')group.add(jubileeShopFront(base,top-base,origin));
    const landmark=southArchitecture(house,base,origin,footprint) ?? northArchitecture(house,base,origin,footprint);
    if(landmark)group.add(landmark);
    const loops=house.rings.map(loop=>{
      const pts=loop.map(([x,z])=>new T.Vector2(x,z));
      if (pts.length>2 && pts[0].equals(pts[pts.length-1])) pts.pop();
      return pts;
    });
    const firstFloor=house.baseHeight>0 ? base+house.baseHeight : Math.min(top,base+.42);
    for (const loop of loops) for (let i=0;i<loop.length;i++) {
      const a=loop[i],c=loop[(i+1)%loop.length],u=a.distanceTo(c)/(archetype.bayWidthM*4.4);
      const floors=house.levels ?? Math.max(1,Math.round((top-firstFloor)/3.2));
      if(house.baseHeight<=0){
        plinths.tint=[.62,.60,.57];
        const edge=foundationEdge([a.x,a.y],[c.x,c.y],Math.min(32,tile.spacing));
        for(let j=1;j<edge.length;j++){
          const [px,pz]=edge[j-1],[qx,qz]=edge[j];
          plinths.quad(plinths.vertex(px,tile.footprintHeight(px,pz)-.3,pz,0,0),plinths.vertex(qx,tile.footprintHeight(qx,qz)-.3,qz,0,0),
            plinths.vertex(qx,firstFloor,qz,0,0),plinths.vertex(px,firstFloor,pz,0,0));
        }
      }
      const scale=cabin ? .19 : u;
      if (cabin && a.distanceTo(c) > 4.1 && top - firstFloor > 1.75) {
        const length=a.distanceTo(c), dx=(c.x-a.x)/length, dz=(c.y-a.y)/length;
        const sign=insideSurface((a.x+c.x)/2+dz*.1,(a.y+c.y)/2-dx*.1,house)?-1:1;
        const nx=dz*.035*sign,nz=-dx*.035*sign;
        const opening=(u:number,y:number,w:number,h:number,color:number[],depth:number,glass=false)=>{
          const faces = glass ? cabinLights : cabinDetails;
          faces.tint=color;
          if (glass) {
            const [upper,ground,seed] = genericWindowAddress(house.id,house.kind,Boolean(house.part),[a.x,a.y],[c.x,c.y]);
            faces.room = [upper, ground, windowSeed(seed + '/' + u + '/' + Math.round(y-firstFloor))];
          }
          const v=(l:number,h:number)=>faces.vertex(a.x+dx*l+nx*depth,h,a.y+dz*l+nz*depth,.11,glass&&y-firstFloor>2?.75:.25);
          faces.quad(v(u-w/2,y),v(u+w/2,y),v(u+w/2,y+h),v(u-w/2,y+h));
        };
        const door=i===0;
        for(const u of length>7?[length*.31,length*.69]:[length*.46]){
          const entry=door && u<length*.5, y=firstFloor+(entry?0:.74), h=entry?1.73:.83, w=entry?.83:1.02;
          opening(u,y-.035,w+.15,h+.07,[.77,.74,.65],1);
          opening(u,y,w,h,entry?[.33,.24,.17]:[.29,.39,.42],1.4,!entry);
          if(!entry) opening(u,y,.056,h,[.77,.74,.65],1.8);
          if(!entry && top-firstFloor>4.1) {
            opening(u,y+2.55,w+.15,h+.07,[.77,.74,.65],1);
            opening(u,y+2.585,w,h,[.29,.39,.42],1.4,true);
          }
        }
      }
      if(!cabin && !landmark) walls.room=genericWindowAddress(house.id,house.kind,Boolean(house.part),[a.x,a.y],[c.x,c.y]);
      if(!landmark) wallFaces.quad(wallFaces.vertex(a.x,firstFloor,a.y,0,0),wallFaces.vertex(c.x,firstFloor,c.y,scale,0),
        wallFaces.vertex(c.x,top,c.y,scale,cabin?1:floors/2),wallFaces.vertex(a.x,top,a.y,0,cabin?1:floors/2));
    }
    if(landmark)continue;
    if (!cabin && archetype.series) {
      for (const q of seriesFacadeDetails(enriched, archetype, firstFloor, top)) {
        plinths.tint=q.tint;
        const [p0,p1,p2,p3]=q.corners;
        plinths.quad(
          plinths.vertex(...p0,0,0),plinths.vertex(...p1,0,0),
          plinths.vertex(...p2,0,0),plinths.vertex(...p3,0,0),
        );
      }
    }
    if (cabin?.shape === 'gable' && loops[0].length === 4) {
      const gable=dachaGable(house.rings[0]);
      const [a,b,c,d]=gable.corners,[m,n]=gable.ridge;
      const hip=([x,z]:Point,y:number)=>roofFaces.vertex(x,y,z,x/4,z/4);
      const ca=hip(a,top), cb=hip(b,top), cc=hip(c,top), cd=hip(d,top);
      const ra=hip(m,base+cabin.ridge), rb=hip(n,base+cabin.ridge);
      roofFaces.quad(ca,ra,rb,cd); roofFaces.quad(ra,cb,cc,rb);
      for (const [left,right,peak] of [[a,b,m],[c,d,n]])
        wallFaces.triangle(wallFaces.vertex(left[0],top,left[1],0,1),wallFaces.vertex(right[0],top,right[1],.19,1),
          wallFaces.vertex(peak[0],base+cabin.ridge,peak[1],.095,1.35));
      continue;
    }
    if (!cabin && archetype.roofShape !== 'flat' && archetype.roofRiseM > .05) {
      const { roofTris, gableTris } = pitchedRoofGeometry(house.rings, top, archetype.roofRiseM, archetype.roofShape);
      if (roofTris.length) {
        roofFaces.tint=archetype.roofTint;
        for (const [p0,p1,p2] of roofTris) {
          roofFaces.triangle(
            roofFaces.vertex(p0[0],p0[1],p0[2],p0[0]/6,p0[2]/6),
            roofFaces.vertex(p1[0],p1[1],p1[2],p1[0]/6,p1[2]/6),
            roofFaces.vertex(p2[0],p2[1],p2[2],p2[0]/6,p2[2]/6),
          );
        }
        walls.room=[9,9,0];
        for (const [p0,p1,p2] of gableTris) {
          wallFaces.triangle(
            wallFaces.vertex(p0[0],p0[1],p0[2],0,0),
            wallFaces.vertex(p1[0],p1[1],p1[2],.2,0),
            wallFaces.vertex(p2[0],p2[1],p2[2],.1,.1),
          );
        }
        continue;
      }
    }
    const triangles=T.ShapeUtils.triangulateShape(loops[0],loops.slice(1));
    const points=loops.flat().map(p=>roofFaces.vertex(p.x,top,p.y,p.x/8,p.y/8));
    for (const [i,j,k] of triangles) roofFaces.triangle(points[k],points[j],points[i]);
  }
  plinths.add(group,roof);walls.add(group,wall);roofs.add(group,roof);
  cabinWalls.add(group,dachaWall);cabinRoofs.add(group,dachaRoof);cabinDetails.add(group,dachaRoof);cabinLights.add(group,dachaGlass);
}
const facadeTints=[[1.0,1.0,1.0],[.91,.88,.82],[1.06,.96,.89],[.91,.97,1.04],[.84,.91,.88],[1.13,1.07,1.00]];

function streets(tile:RegionalTile,group:T.Group,ways:GroundWays,
  cover:Record<keyof typeof coverColors,T.Material>,marked:(lanes:number)=>T.Material) {
  const b=tile.data.bounds, origin:Point=[b.minX,b.minZ];
  const roadGroups=new Map<T.Material,Faces>();
  const paths=new Set(ways.paths);
  for (const way of [...ways.paths,...ways.roads]) {
    const isPath=paths.has(way), surface=wayCover(way,isPath);
    const lanes=Number(way.lanes);
    const arterial=['motorway','trunk','primary','secondary','tertiary'].includes(way.kind);
    const lanePaint=!isPath && surface==='asphalt' && arterial && Number.isInteger(lanes) && lanes>=2 && lanes<=8;
    const material=lanePaint ? marked(lanes) : cover[surface];
    let faces=roadGroups.get(material);
    if(!faces) roadGroups.set(material,faces=new Faces(origin));
    const road=faces;
    roadFaces(tile,way,(polygon,uv)=>{
      // roadFaces follows the plane of each terrain triangle. Preserve that
      // profile and separate its render face from the painted terrain below.
      const lift=isPath ? .009 : lanePaint ? .019 : .015;
      const indices=polygon.map(([x,z])=>road.vertex(x,tile.terrain(x,z)+lift,z,...(lanePaint ? uv(x,z) : [x/3,z/3] as Point)));
      for(let i=2;i<indices.length;i++) road.triangle(indices[0],indices[i-1],indices[i]);
    });
  }
  for(const [material,faces] of roadGroups) faces.add(group,material);
}

function structures(tile:RegionalTile,group:T.Group,wall:T.Material,roof:T.Material,deck:T.Material,dachaWall:T.Material,dachaRoof:T.Material,dachaGlass:T.Material) {
  const b=tile.data.bounds,bridges=new Faces([b.minX,b.minZ]);
  for (const way of tile.data.roads) {
    if(!way.bridge || !way.deckHeightsM || rebuiltObSpan(way.id)) continue;
    let previous:number[]=[];
    roadBridgeSections(way,b,(x,z)=>tile.terrain(x,z),(i,t,x,z)=>tile.deckAt(way,i,t,x,z),(row,i)=>{
      const points=row.map(([x,y,z],j)=>bridges.vertex(x,y,z,j/2,i));
      if(i)for(let j=1;j<points.length;j++)bridges.quad(previous[j-1],points[j-1],points[j],previous[j]);
      previous=points;
    },tile.data.roads);
  }
  for (const way of tile.data.paths) {
    if (!way.bridge || !way.deckHeightsM || rebuiltObSpan(way.id)) continue;
    let prevL=0,prevR=0;
    bridgeSections(way,(i,t,x,z)=>Math.max(tile.terrain(x,z),tile.deckAt(way,i,t,x,z))+.035,
      (x,y,z,nx,nz,j)=>{
        const l=bridges.vertex(x+nx,y,z+nz,0,j), r=bridges.vertex(x-nx,y,z-nz,1,j);
        if(j)bridges.quad(prevL,l,r,prevR);
        prevL=l;prevR=r;
      });
    footbridgeStructure(way,
      (i,t,x,z)=>Math.max(tile.terrain(x,z),tile.deckAt(way,i,t,x,z))+.035,
      (x,z)=>tile.terrain(x,z),tile.data.roads,
      (a,b,c,d)=>bridges.quad(bridges.vertex(...a,0,0),bridges.vertex(...b,0,0),bridges.vertex(...c,0,0),bridges.vertex(...d,0,0)),b);
  }
  bridges.add(group,deck);
  buildingMeshes(tile,tile.localBuildings,group,wall,roof,dachaWall,dachaRoof,dachaGlass);
}

export function regionalScene(world:RegionalWorld,facade:T.Texture,textures:StreetGroundTextures,
  weather?: { facadeLight?:T.Texture; register:(material:T.Material)=>void }) {
  type RegionMesh={group:T.Group; near?:T.Group; roads?:T.Group; roadSignature:string;
    terrain:ReturnType<typeof terrainMesh>; aprons:Point[][]};
  const root=new T.Group(), meshes=new Map<string,RegionMesh>();
  const detailTiles=new Map<string,RegionalTile>();
  const city=legacyGroundCover(world.legacy);
  const ownsRailway = (id: string) => {
    const source = /^(?:way\/)?(\d+)(?:@|$)/.exec(id)?.[1];
    return source !== undefined && Boolean(world.legacy.railway?.ways.has(Number(source)));
  };
  const aerial=aerialTerrain(world,city);
  root.add(aerial.root);
  const wall=markGenericWindowMaterial(new T.MeshLambertMaterial({map:facade,side:T.DoubleSide,vertexColors:true,
    emissiveMap:weather?.facadeLight, emissiveIntensity:0}));

  const distantWall=markGenericWindowMaterial(new T.MeshLambertMaterial({
    color:0xbdb09c,side:T.DoubleSide,vertexColors:true,emissiveMap:weather?.facadeLight,
  }));
  const roof=new T.MeshLambertMaterial({color:0xffffff,side:T.DoubleSide,vertexColors:true});
  const dachaWall=withGroundGrain(new T.MeshLambertMaterial({ color:0xe6dcc1,side:T.DoubleSide,vertexColors:true }),textures.paving);
  const dachaRoof=new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true});
  const dachaPane=new T.DataTexture(new Uint8Array([212,212,212,255]),1,1);
  dachaPane.needsUpdate=true;
  const dachaGlass=markGenericWindowMaterial(new T.MeshLambertMaterial({
    side:T.DoubleSide,vertexColors:true,emissiveMap:dachaPane,emissiveIntensity:0,
  }));
  const deck=new T.MeshLambertMaterial({color:0x848887,side:T.DoubleSide});
  const surfaceMaterial=(color:number,map?:T.Texture)=>new T.MeshLambertMaterial({color,side:T.DoubleSide,map});
  const cover={
    asphalt:surfaceMaterial(0xbbbcb9,textures.asphalt),
    soil:withGroundGrain(surfaceMaterial(0x8e7f67),textures.asphalt),
    paving:surfaceMaterial(0xf0ede4,textures.paving),
    grass:withGroundGrain(surfaceMaterial(streetGroundColors.grass),textures.grass),
  };
  const trunk=new T.MeshLambertMaterial({color:0x665745}),crown=new T.MeshLambertMaterial();
  const shared=new Set<T.Material>([wall,distantWall,roof,deck,dachaWall,dachaRoof,dachaGlass,...Object.values(cover),trunk,crown]);
  cover.asphalt.userData.wetDarkening=.26;
  for(const material of shared)weather?.register(material);
  const laneMaterials=new Map<number,T.MeshLambertMaterial>();
  const marked=(lanes:number)=>{
    let material=laneMaterials.get(lanes);
    if(!material){
      material=withLanePaint(surfaceMaterial(0xbbbcb9),textures.asphalt);material.map=laneTexture(lanes);
      material.userData.wetDarkening=.24;
      weather?.register(material);
      laneMaterials.set(lanes,material);shared.add(material);
    }
    return material;
  };
  const seamGroups=new Map<string,{group:T.Group;signature:string}>();
  function syncBuildings(tile:RegionalTile,parent:T.Group,wallMaterial:T.Material){
    if(!tile.seamBuildings.length)return;
    const previous=seamGroups.get(tile.id);
    if(previous?.signature===tile.footprintSignature)return;
    const group=new T.Group();
    buildingMeshes(tile,tile.seamBuildings,group,wallMaterial,roof,dachaWall,dachaRoof,dachaGlass);
    if(previous){
      parent.remove(previous.group);
      dispose(previous.group);
    }
    parent.add(group);seamGroups.set(tile.id,{group,signature:tile.footprintSignature});
  }
  const drawn=new Set<string>();
  function releaseTexture(texture?: T.Texture | null) {
    if (!texture) return;
    texture.dispose();
    const image = texture.image as { width?: number; height?: number } | undefined;
    if (typeof HTMLCanvasElement !== 'undefined' && image instanceof HTMLCanvasElement) {
      image.width = 0;
      image.height = 0;
    }
  }
  function dispose(group:T.Group) {
    const owned = new Set<T.Material>();
    group.traverse(o=>{
      if (!(o instanceof T.Mesh || o instanceof T.LineSegments || o instanceof T.Line || o instanceof T.Points)) return;
      if (o instanceof T.InstancedMesh) o.dispose();
      o.geometry.dispose();
      for (const material of Array.isArray(o.material) ? o.material : [o.material]) {
        if (material && !shared.has(material)) owned.add(material);
      }
    });
    for (const material of owned) {
      const mat = material as T.MeshLambertMaterial & { emissiveMap?: T.Texture | null; normalMap?: T.Texture | null; roughnessMap?: T.Texture | null; alphaMap?: T.Texture | null };
      releaseTexture(mat.map);
      releaseTexture(mat.emissiveMap);
      releaseTexture(mat.normalMap);
      releaseTexture(mat.roughnessMap);
      releaseTexture(mat.alphaMap);
      material.dispose();
    }
  }
  function setNear(tile:RegionalTile,item:RegionMesh,close:boolean,ways:GroundWays) {
    if (close) {
      if (!item.near) {
        const near=new T.Group();
        near.add(regionalGreen(tile,world.legacy,trunk,crown));
        const furniture=southStreetFurniture(tile);
        if (furniture) near.add(furniture);
        item.group.add(near); item.near=near;
      }
      if (item.roads) {
        item.near.remove(item.roads);dispose(item.roads);
      }
      item.roads=new T.Group();
      streets(tile,item.roads,ways,cover,marked);
      item.near.add(item.roads);
    } else if (item.near) {
      item.group.remove(item.near);dispose(item.near);item.near=undefined;item.roads=undefined;
    }
    item.group.traverse(o=>{
      if (o instanceof T.Mesh && (o.material===wall || o.material===distantWall)) o.material=close ? wall : distantWall;
    });
  }
  function nearEnough(tile:RegionalTile,currently:boolean) {
    const view=world.flightView;
    if (!view) return true;
    const b=tile.data.bounds;
    const dx=Math.max(b.minX-view.x,view.x-b.maxX,0),dz=Math.max(b.minZ-view.z,view.z-b.maxZ,0);
    return Math.hypot(dx,dz,view.height*3.3) <= (currently ? 1450 : 1200);
  }
  function sync(){
    for (const [id,{group}] of meshes) if (!world.resident.has(id)) {
      root.remove(group);meshes.delete(id);seamGroups.delete(id);detailTiles.delete(id);dispose(group);
    }
    let assembled=false;
    for (const [id,tile] of world.resident) {
      const existing=meshes.get(id);
      const neighbors=roadContext(tile,world.resident);
      const roadSignature=neighbors.map(neighbor=>neighbor.id).join('/');
      if(existing){
        syncBuildings(tile,existing.group,existing.near ? wall : distantWall);
        const close=nearEnough(tile,!!existing.near);
        const detailChanged=close!==!!existing.near;
        if (!assembled && (detailChanged || existing.roadSignature!==roadSignature)) {
          const ways=regionalGroundWays(tile,neighbors);
          if (detailChanged || !close) {
            const old=existing.terrain.material.map;
            existing.terrain.material.map=groundTexture(tile,existing.aprons,close ? undefined : ways,ownsRailway);
            releaseTexture(old);
          }
          setNear(tile,existing,close,ways);
          existing.roadSignature=roadSignature;
          assembled=true;
        }
        continue;
      }
      if (assembled) continue;
      const group=new T.Group();
      group.name=id;
      group.position.set(tile.data.bounds.minX,0,tile.data.bounds.minZ);
      const close=nearEnough(tile,false);
      const ways=regionalGroundWays(tile,neighbors);
      const aprons=[...frontagePaving(tile.data)].flat();
      const terrain=terrainMesh(tile,world.legacy,regionalGroundCover(tile,city),textures.asphalt,
        groundTexture(tile,aprons,close ? undefined : ways,ownsRailway));
      weather?.register(terrain.material);
      for (const patch of terrain.group.children) patch.onAfterRender=()=>{drawn.add(id);};
      group.add(terrain.group);
      structures(tile,group,close ? wall : distantWall,roof,deck,dachaWall,dachaRoof,dachaGlass);
      syncBuildings(tile,group,close ? wall : distantWall);
      const item={group,terrain,aprons,roadSignature};
      setNear(tile,item,close,ways);
      meshes.set(id,item);detailTiles.set(id,tile);root.add(group);
      assembled=true;
    }
    aerial.sync(detailTiles);
  }
  return {root,sync,drawn};
}
