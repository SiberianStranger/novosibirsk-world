import { insideSurface, polyBounds, segmentDistance, type Point, type Square, type Surface, type Way } from './area';

export const TILE_SIZE = 2048;
const STEP = 32;
export type RegionWay = Way & { tunnel?: boolean; deckHeightsM?: number[] };
export type RegionalData = Pick<Square, 'buildings' | 'surfaces' | 'points' | 'bounds'> & {
  schemaVersion: number; id: string; coverage: Point[][][]; roads: RegionWay[]; paths: RegionWay[]; rail: RegionWay[];
};
type Segment = { a: Point; b: Point; length2: number; radius: number; way: RegionWay; i: number; path: boolean };
type Bin = { buildings: Surface[]; water: Surface[]; paving: Surface[]; ways: Segment[] };
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export class RegionalTile {
  readonly id: string;
  readonly heights: Float32Array;
  readonly nodes: number;
  readonly spacing: number;
  private readonly bins = new Map<number, Bin>();
  private readonly mask: Surface[];
  private readonly full: boolean;
  constructor(public readonly data: RegionalData, values: Uint16Array, readonly reference: number,
    private readonly legacyWeight: (x: number, z: number) => number) {
    const { bounds } = data;
    this.nodes = Math.sqrt(values.length);
    this.spacing = TILE_SIZE / (this.nodes - 1);
    if (![17,33,65].includes(this.nodes) || values.includes(65535)) throw new Error('Incomplete regional terrain');
    this.id = data.id;
    this.heights = Float32Array.from(values, (raw, i) => (raw * .01 - reference) *
      legacyWeight(bounds.minX + (i % this.nodes) * this.spacing, bounds.minZ + Math.floor(i / this.nodes) * this.spacing));
    this.mask = data.coverage.map(rings => ({ id: this.id, kind: 'coverage', rings }));
    const ring = this.mask[0]?.rings[0] ?? [];
    this.full = this.mask.length === 1 && this.mask[0].rings.length === 1 && ring.length === 5 &&
      new Set(ring.map(([x,z]) => x + ',' + z)).size === 4 && ring.every(([x,z]) =>
        (x === bounds.minX || x === bounds.maxX) && (z === bounds.minZ || z === bounds.maxZ));
    const insert = (box: Square['bounds'], add: (b: Bin) => void) => {
      const loX = this.col(box.minX), hiX = this.col(box.maxX), loZ = this.row(box.minZ), hiZ = this.row(box.maxZ);
      for (let j = loZ; j <= hiZ; j++) for (let i = loX; i <= hiX; i++) {
        const key = j * 64 + i;
        let bin = this.bins.get(key);
        if (!bin) this.bins.set(key, bin = { buildings: [], water: [], paving: [], ways: [] });
        add(bin);
      }
    };
    for (const s of data.buildings) {
      if (s.baseHeight >= 1.7) continue;
      const b = polyBounds(s.rings[0]);
      insert({minX:b.minX-4,maxX:b.maxX+4,minZ:b.minZ-4,maxZ:b.maxZ+4}, bin => bin.buildings.push(s));
    }
    for (const s of data.surfaces) {
      const layer = s.kind === 'water' ? 'water' : ['parking','paving'].includes(s.kind) ? 'paving' : undefined;
      if (layer) insert(polyBounds(s.rings[0]), bin => bin[layer].push(s));
    }
    for (const [ways,path] of [[data.roads,false], [data.paths,true]] as const) for (const way of ways) {
      if (way.tunnel || (way.layer ?? 0) < 0) continue;
      for (let i = 1; i < way.points.length; i++) {
        const a = way.points[i-1], b = way.points[i], dx = b[0]-a[0], dz = b[1]-a[1];
        if (!dx && !dz) continue;
        const radius = way.width / 2, length2 = dx*dx + dz*dz;
        const segment = { a,b,radius,length2,way,i,path };
        const parts = Math.ceil(Math.max(Math.abs(dx), Math.abs(dz))/STEP);
        for (let part=0; part<parts; part++) {
          const x=a[0]+dx*part/parts, z=a[1]+dz*part/parts, endX=x+dx/parts, endZ=z+dz/parts;
          insert({minX:Math.min(x,endX)-radius,maxX:Math.max(x,endX)+radius,
            minZ:Math.min(z,endZ)-radius,maxZ:Math.max(z,endZ)+radius}, bin => {
            if (bin.ways[bin.ways.length-1] !== segment) bin.ways.push(segment);
          });
        }
      }
    }
  }
  private col(x: number) { return clamp(Math.floor((x-this.data.bounds.minX)/STEP),0,63); }
  private row(z: number) { return clamp(Math.floor((z-this.data.bounds.minZ)/STEP),0,63); }
  private bin(x: number,z: number) { return this.bins.get(this.row(z)*64+this.col(x)); }
  covers(x: number,z: number) { return this.full || this.mask.some(s => insideSurface(x,z,s)); }
  terrain(x: number,z: number) {
    const {nodes,spacing,heights:h}=this;
    const gx=clamp((x-this.data.bounds.minX)/spacing,0,nodes-1);
    const gz=clamp((z-this.data.bounds.minZ)/spacing,0,nodes-1);
    const ix=Math.min(nodes-2,Math.floor(gx)), iz=Math.min(nodes-2,Math.floor(gz)), i=iz*nodes+ix;
    const u=gx-ix, v=gz-iz;
    return u+v<=1 ? h[i]+u*(h[i+1]-h[i])+v*(h[i+nodes]-h[i]) :
      h[i+nodes+1]+(1-u)*(h[i+nodes]-h[i+nodes+1])+(1-v)*(h[i+1]-h[i+nodes+1]);
  }
  deckAt(way: RegionWay, i: number, t: number, x: number, z: number) {
    const deck=way.deckHeightsM;
    if (!way.bridge || !deck || deck.length !== way.points.length) return this.terrain(x,z);
    return (deck[i-1]+(deck[i]-deck[i-1])*t-this.reference)*this.legacyWeight(x,z);
  }
  elevation(x: number,z: number) {
    let height=this.terrain(x,z);
    for (const s of this.bin(x,z)?.ways ?? []) {
      if (!s.way.bridge || !s.way.deckHeightsM || segmentDistance(x,z,s.a,s.b)>s.radius) continue;
      const t=clamp(((x-s.a[0])*(s.b[0]-s.a[0])+(z-s.a[1])*(s.b[1]-s.a[1]))/s.length2,0,1);
      height=Math.max(height,this.deckAt(s.way,s.i,t,x,z));
    }
    return height;
  }
  open(x: number,z: number,r: number) {
    const bin=this.bin(x,z);
    if (!bin) return true;
    if (bin.water.some(s=>insideSurface(x,z,s)) && !bin.ways.some(s=>s.way.bridge &&
      segmentDistance(x,z,s.a,s.b)<=Math.max(0,s.radius-r))) return false;
    return !bin.buildings.some(s=>insideSurface(x,z,s) || r>0 && s.rings.some(ring=>
      ring.some((a,i)=>segmentDistance(x,z,a,ring[(i+1)%ring.length])<r)));
  }
  ground(x: number,z: number): 'asphalt' | 'paving' | 'grass' {
    const bin=this.bin(x,z);
    let path=false;
    for (const s of bin?.ways ?? []) {
      if (segmentDistance(x,z,s.a,s.b)>s.radius) continue;
      if (!s.path) return 'asphalt';
      path=true;
    }
    return path || bin?.paving.some(s=>insideSurface(x,z,s)) ? 'paving' : 'grass';
  }
}
