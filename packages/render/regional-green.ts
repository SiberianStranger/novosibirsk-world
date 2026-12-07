import * as T from 'three';
import { insideSurface, polyBounds, type StreetMap } from '../world/area';
import type { RegionalTile } from '../world/regional-tile';

const authoredPlanting=new Set(['way/51871592','way/51871600','way/53145463','way/1563869702','way/207538552']);
const palette=[0x687949,0x7c8955,0x5c7447,0x4e6a48].map(color=>new T.Color(color));
const shrubPalette=[0x76824e,0x858d57,0x657444,0x5b6c43].map(color=>new T.Color(color));
const pitch=14;
const limit=1080;

type GreenBiome = 'wood' | 'park' | 'orchard' | 'scrub' | 'allotments';
const biomeConfig: Record<GreenBiome, { density: number; mod: number; pass: number; baseH: number; spanH: number; clearance: number; pineMod: number }> = {
  wood: { density: 1, mod: 1, pass: 1, baseH: 10, spanH: .028, clearance: 1.6, pineMod: 4 },
  park: { density: .4, mod: 5, pass: 2, baseH: 7, spanH: .028, clearance: 1.6, pineMod: 0 },
  orchard: { density: .45, mod: 5, pass: 2, baseH: 4.2, spanH: .013, clearance: 1.7, pineMod: 0 },
  scrub: { density: .28, mod: 4, pass: 1, baseH: 2.3, spanH: .009, clearance: 1.3, pineMod: 12 },
  allotments: { density: .16, mod: 6, pass: 1, baseH: 4.8, spanH: .015, clearance: 2.0, pineMod: 10 },
};

function variation(x:number,z:number) {
  return (Math.imul(x+1487,1597334677) ^ Math.imul(z+3839,455276759)) >>> 0;
}

export function regionalGreen(tile:RegionalTile,legacy:StreetMap,trunk:T.Material,crown:T.Material) {
  const group=new T.Group();
  group.name='Vegetation within mapped parks, woodland, orchards, scrub, and allotments';
  const {bounds,surfaces}=tile.data;
  const planted=new Set<number>();
  const locations:{x:number;z:number;h:number;pine:boolean;color:T.Color}[]=[];
  const patches=surfaces.filter((s): s is typeof s & { kind: GreenBiome } =>
    s.kind in biomeConfig && !authoredPlanting.has(s.id.split('@')[0])).map(s=>{
    const b=polyBounds(s.rings[0]);
    return {s,cfg:biomeConfig[s.kind],x0:Math.floor(Math.max(bounds.minX,b.minX)/pitch),x1:Math.ceil(Math.min(bounds.maxX,b.maxX)/pitch),
      z0:Math.floor(Math.max(bounds.minZ,b.minZ)/pitch),z1:Math.ceil(Math.min(bounds.maxZ,b.maxZ)/pitch)};
  });
  const estimated=patches.reduce((sum,{cfg,x0,x1,z0,z1})=>sum+(x1-x0)*(z1-z0)*cfg.density,0);
  const stride=Math.max(1,Math.ceil(estimated/limit));
  for (const {s,cfg,x0,x1,z0,z1} of patches) {
    for (let j=z0;j<z1 && locations.length<limit;j++) for (let i=x0;i<x1 && locations.length<limit;i++) {
      const seed=variation(i,j);
      if (seed%stride!==0 || (seed>>>8)%cfg.mod>=cfg.pass) continue;
      const x=(i+.15+.7*((seed>>>8)&255)/255)*pitch,z=(j+.15+.7*((seed>>>16)&255)/255)*pitch;
      if (x<bounds.minX || x>=bounds.maxX || z<bounds.minZ || z>=bounds.maxZ || legacy.legacyCovered(x,z) ||
          planted.has(seed) || !insideSurface(x,z,s) || !tile.covers(x,z) ||
          !tile.open(x,z,cfg.clearance) || tile.ground(x,z)!=='grass') continue;
      planted.add(seed);
      const h=cfg.baseH+((seed>>>24)&255)*cfg.spanH;
      const colors=s.kind==='scrub' ? shrubPalette : palette;
      locations.push({x,z,h,pine:cfg.pineMod>0 && seed%cfg.pineMod===0,color:colors[seed%colors.length]});
    }
  }
  for (const point of tile.data.points) {
    if (locations.length >= limit) break;
    if (point.kind !== 'tree') continue;
    const [x, z] = point.position;
    if (x < bounds.minX || x >= bounds.maxX || z < bounds.minZ || z >= bounds.maxZ || legacy.legacyCovered(x, z) ||
        !tile.covers(x, z) || !tile.open(x, z, 1.4) || tile.ground(x, z) !== 'grass') continue;
    const seed = variation(Math.round(x), Math.round(z));
    if (planted.has(seed)) continue;
    planted.add(seed);
    const h = 7.5 + ((seed >>> 24) & 255) * .022;
    locations.push({ x, z, h, pine: seed % 5 === 0, color: palette[seed % palette.length] });
  }
  if (tile.id === 'r5_9') {
    // Tight woodland behind the two campuses and beside the student housing
    // is visible in the dated aerial survey. Mapped woodland and actual
    // walkable surfaces still determine where a tree can be placed.
    const campusPitch = 8.5, extraLimit = locations.length + 245;
    const wood = patches.filter(({s})=>s.kind==='wood');
    for (let j = 2304; j < 2412 && locations.length < extraLimit; j++) {
      for (let i = 1325; i < 1402 && locations.length < extraLimit; i++) {
        const seed = variation(i + 6700, j + 3900);
        const x = (i + .18 + .62 * ((seed >>> 8) & 255) / 255) * campusPitch;
        const z = (j + .18 + .62 * ((seed >>> 16) & 255) / 255) * campusPitch;
        if (!wood.some(({s})=>insideSurface(x,z,s)) || !tile.open(x,z,2.1) || tile.ground(x,z)!=='grass' ||
            locations.some(tree=>Math.abs(tree.x-x)<3.5 && Math.abs(tree.z-z)<3.5)) continue;
        const h = 12.5 + ((seed >>> 24) & 255) * .023;
        locations.push({x,z,h,pine:seed%5!==0,color:palette[seed%palette.length]});
      }
    }
  }
  if (!locations.length) return group;
  const roots=new T.InstancedMesh(new T.CylinderGeometry(.14,.21,1,5),trunk,locations.length);
  const pines=locations.filter(t=>t.pine).length;
  const fir=pines ? new T.InstancedMesh(new T.ConeGeometry(1,1,7),crown,pines) : undefined;
  const rounded=locations.length-pines;
  const leaves=rounded ? new T.InstancedMesh(new T.IcosahedronGeometry(1,0),crown,rounded) : undefined;
  const matrix=new T.Matrix4();
  let conifers=0,deciduous=0;
  for (let i=0;i<locations.length;i++) {
    const {x,z,h,pine,color}=locations[i], y=tile.terrain(x,z);
    const px=x-bounds.minX,pz=z-bounds.minZ;
    matrix.makeScale(h*.115,h*.65,h*.115).setPosition(px,y+h*.325,pz);
    roots.setMatrixAt(i,matrix);
    if (pine && fir) {
      matrix.makeScale(h*.25,h*.83,h*.25).setPosition(px,y+h*.58,pz);
      fir.setMatrixAt(conifers,matrix); fir.setColorAt(conifers++,color);
    } else if (leaves) {
      matrix.makeScale(h*.29,h*.33,h*.28).setPosition(px,y+h*.68,pz);
      leaves.setMatrixAt(deciduous,matrix); leaves.setColorAt(deciduous++,color);
    }
  }
  group.add(roots);
  if (fir) group.add(fir);
  if (leaves) group.add(leaves);
  return group;
}
