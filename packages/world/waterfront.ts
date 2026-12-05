import type { Point, Square, Surface, Way } from './area';

export const waterfrontParkId = 'relation/15811809';
export const historicBankWalkIds = ['way/309692898', 'way/975648658', 'way/46174975'] as const;
export const waterfrontBuildingIds: ReadonlySet<string> = new Set([
  'way/79522685', 'way/1057054428', 'way/1057054426', 'way/29187156', 'way/92905238', 'way/411126271', 'way/25673032',
]);
// These records describe seasonal winter services in the source map.
export const winterWaterfrontBuildingIds: ReadonlySet<string> = new Set([
  'way/1132698439','way/1132698440','way/1132698441','way/1132698443','way/1132698444','way/1133061228',
]);

// Original park access and downstream public footway, outside the stitched
// lower-promenade ways. Distances and all elevations are in game metres.
const bankStart: Point = [248.5, 1903.9];
const bankEnd: Point = [1533.0, 2955.3];
export const parkMonument: Point = [334.68,1856.84];
export const preservedSpanEnds: [Point,Point] = [[266.66,1958.435],[313.72,1886.325]];
export const waterfrontEventView = (x:number,z:number) => Math.hypot(x-1187,z-2567)<27.5;
const waterwardExtent = 31;
const landwardExtent = 139;
const pitch = 2;
type Vec = [number, number, number];
type Quad = [Vec, Vec, Vec, Vec];

const ramp = (v: number, lo: number, hi: number) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

const orderedWays = (world: Square) => {
  const paths = new Map(world.paths.map(way => [way.id, way]));
  return historicBankWalkIds.map(id => paths.get(id));
};

const stairWidths = new Map<string, number>([
  ['way/79522684', 3.2], ['way/1075028139', 3.6], ['way/44045268', 5.2],
  ['way/44045269', 4.2], ['way/44045270', 4.2], ['way/44045291', 8.4],
  ['way/44045292', 8.4], ['way/54781887', 4.2], ['way/54781906', 3.4],
  ['way/1057054423', 3.4], ['way/92905301', 3.0], ['way/46174974', 3.4],
]);

interface Span {
  a: Point; b: Point; length: number; offset: number; x: number; z: number;
}
type AccessGrade = { spans:Span[]; length:number; halfWidth:number };
const terminalAccessIds=new Set(['way/975958471','way/975958472']);

export interface WaterfrontStair {
  id: string; a: Point; b: Point; width: number; count: number; bottom: number; top: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export interface BankLine {
  a: Point; b: Point; heightA: number; heightB: number;
}

function signedSide(point: Point, a: Point, b: Point) {
  return (b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]);
}

function contains(point: Point, ring: Point[]) {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1], b = ring[i];
    if (a[1] > point[1] !== b[1] > point[1] && point[0] < mix(a[0], b[0], (point[1] - a[1]) / (b[1] - a[1]))) inside = !inside;
  }
  return inside;
}

const ringBounds = (ring: Point[]) => ({
  minX: Math.min(...ring.map(p => p[0])), maxX: Math.max(...ring.map(p => p[0])),
  minZ: Math.min(...ring.map(p => p[1])), maxZ: Math.max(...ring.map(p => p[1])),
});
type Bounds = ReturnType<typeof ringBounds>;
const within = (b: Bounds, x: number, z: number, margin = 0) =>
  x >= b.minX - margin && x <= b.maxX + margin && z >= b.minZ - margin && z <= b.maxZ + margin;

/** Point inside the authored continuation where its bank levels are in force. */
export class WaterfrontProfile {
  readonly ring: Point[];
  readonly bounds: Bounds;
  readonly stairs: readonly WaterfrontStair[];
  readonly rails: readonly BankLine[];
  readonly length: number;
  private readonly spans: Span[];
  private readonly samples = new Map<number, number>();
  private readonly wet: { water: Surface; bounds: Bounds }[];
  private readonly metroAnchor: Point;
  private readonly access: AccessGrade[];

  constructor(world: Square, paths: [Way, Way, Way]) {
    const [west, quay, terminal] = paths;
    const points = [bankStart, ...west.points, ...quay.points.slice(1), ...terminal.points.slice().reverse().slice(1), bankEnd];
    this.spans = [];
    let distance = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < .1) continue;
      this.spans.push({ a, b, length, offset: distance, x: (b[0] - a[0]) / length, z: (b[1] - a[1]) / length });
      distance += length;
    }
    this.length = distance;
    const shoulder = (lateral: number) => {
      const stations: Point[] = [];
      for (let s = 0; s < distance; s += 11) stations.push(this.pointAt(s, lateral));
      stations.push(this.pointAt(distance, lateral));
      return stations;
    };
    this.ring = [...shoulder(-waterwardExtent), ...shoulder(landwardExtent).reverse()];
    this.ring.push(this.ring[0]);
    this.bounds = ringBounds(this.ring);
    this.wet = world.surfaces.filter(s => s.kind === 'water' && s.water === 'river')
      .map(water => ({water,bounds:ringBounds(water.rings[0])}));
    this.metroAnchor = [1176, 2279];
    this.access=world.roads.filter(w=>terminalAccessIds.has(w.id)).map(w=>{
      const points=w.points[0][0]<w.points.at(-1)![0]?w.points.slice().reverse():w.points;
      const spans:Span[]=[];let length=0;
      for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i],span=Math.hypot(b[0]-a[0],b[1]-a[1]);
        if(span<.01)continue;
        spans.push({a,b,length:span,offset:length,x:(b[0]-a[0])/span,z:(b[1]-a[1])/span});
        length+=span;
      }
      return {spans,length,halfWidth:w.width/2};
    });
    this.stairs = world.paths.filter(w => stairWidths.has(w.id)).flatMap(w => {
      const a = w.points[0], b = w.points.at(-1)!;
      const [lo, hi] = [this.groundHeight(...a) ?? .04, this.groundHeight(...b) ?? .04];
      if (Math.abs(hi - lo) < .4) return [];
      const low = lo < hi ? a : b, high = lo < hi ? b : a;
      const width = stairWidths.get(w.id)!;
      const length = Math.hypot(high[0] - low[0], high[1] - low[1]);
      if (length < 1.5) return [];
      const bottom = Math.min(lo, hi), top = Math.max(lo, hi);
      const count = Math.ceil((top - bottom) / .165);
      const extent = ringBounds([low, high]);
      const bounds = { minX:extent.minX-width,maxX:extent.maxX+width,minZ:extent.minZ-width,maxZ:extent.maxZ+width };
      return [{ id: w.id, a: low, b: high, width, bottom, top, count, bounds }];
    });
    this.samples.clear();
    this.rails = this.parapets();
  }

  pointAt(station: number, lateral: number): Point {
    const s = Math.max(0, Math.min(this.length, station));
    const span = this.spans.find(seg => s <= seg.offset + seg.length) ?? this.spans.at(-1)!;
    const t = (s - span.offset) / span.length;
    // Blend directions near joints so parallel rails close along the same axis.
    const index = this.spans.indexOf(span);
    const previous = this.spans[index - 1] ?? span, next = this.spans[index + 1] ?? span;
    const ax = mix(previous.x, span.x, .5 + Math.min(.5, t * span.length / 12));
    const az = mix(previous.z, span.z, .5 + Math.min(.5, t * span.length / 12));
    const bx = mix(next.x, span.x, .5 + Math.min(.5, (1 - t) * span.length / 12));
    const bz = mix(next.z, span.z, .5 + Math.min(.5, (1 - t) * span.length / 12));
    const nx = mix(ax, bx, t), nz = mix(az, bz, t);
    return [mix(span.a[0], span.b[0], t) + nz * lateral, mix(span.a[1], span.b[1], t) - nx * lateral];
  }

  coordinate(x: number, z: number) {
    let nearest = Infinity, station = 0, side = 0;
    for (const p of this.spans) {
      const dx = x - p.a[0], dz = z - p.a[1], along = dx * p.x + dz * p.z;
      const t = Math.max(0, Math.min(p.length, along));
      const gap = (dx - p.x * t) ** 2 + (dz - p.z * t) ** 2;
      if (gap >= nearest) continue;
      nearest = gap; station = p.offset + t; side = dx * p.z - dz * p.x;
    }
    return { station, side };
  }

  landAt(x: number, z: number) {
    return !this.wet.some(({ water, bounds }) => within(bounds, x, z) && contains([x,z],water.rings[0]) &&
      !water.rings.slice(1).some(ring => contains([x,z],ring)));
  }

  private raw(x: number, z: number) {
    if (!contains([x,z],this.ring)) return .035;
    const { station, side } = this.coordinate(x, z);
    if (side < -waterwardExtent || side > landwardExtent) return .035;
    const length = this.length;
    const extent = Math.min(ramp(station, 0, 38), 1-ramp(station, length-51, length));
    const east = ramp(station, 1000, 1340);
    const terminal=ramp(station,1250,1540);
    const middle = mix(mix(6.85, 7.95, east),5.65,terminal), upper = mix(12.8,7.45,terminal);
    const lower = mix(4, 4.7, east);
    // Municipal 1–1/2–2 sections, aligned to the traversable paths. The
    // flat city grid takes over gradually inland, including the metro exit.
    const profile = side < -7 ? mix(.035,lower,ramp(side,-18,-7)) :
      side < 7 ? lower :
      side < 28 ? mix(lower,middle,ramp(side,7,28)) :
      side < 40 ? middle :
      side < 48 ? mix(middle,upper,ramp(side,40,48)) :
      side < 77 ? upper : mix(upper,.035,ramp(side,77,landwardExtent));
    let edgeSq=23**2;
    for(let i=1;i<this.ring.length;i++) {
      const a=this.ring[i-1],b=this.ring[i],dx=b[0]-a[0],dz=b[1]-a[1];
      const len=dx*dx+dz*dz;
      if(len<.01)continue;
      const t=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/len));
      edgeSq=Math.min(edgeSq,(x-a[0]-t*dx)**2+(z-a[1]-t*dz)**2);
    }
    const edgeBlend=ramp(Math.sqrt(edgeSq),0,23);
    const metroBlend = ramp(Math.hypot(x - this.metroAnchor[0], z - this.metroAnchor[1]),22,55);
    const natural=mix(.035,profile,extent*metroBlend*edgeBlend);
    return this.stairChannel(x,z,this.accessHeight(x,z,natural,edgeBlend));
  }

  private stairChannel(x:number,z:number,height:number) {
    for(const stair of this.stairs??[]) {
      if(!within(stair.bounds,x,z,3))continue;
      const dx=stair.b[0]-stair.a[0],dz=stair.b[1]-stair.a[1],length=Math.hypot(dx,dz);
      const along=((x-stair.a[0])*dx+(z-stair.a[1])*dz)/(length*length);
      if(along<0||along>1)continue;
      const side=Math.abs(signedSide([x,z],stair.a,stair.b))/length;
      if(side>stair.width/2+5.2)continue;
      const end=Math.min(ramp(along,0,.018),1-ramp(along,.982,1));
      const blend=(1-ramp(side,stair.width/2+1.65,stair.width/2+5.2))*end;
      return mix(height,mix(stair.bottom,stair.top,along)-.16,blend);
    }
    return height;
  }

  private accessHeight(x:number,z:number,natural:number,edge:number) {
    if(x<1452||x>1560||z<2760||z>2874)return natural;
    let nearest=Infinity, height=natural, blend=0;
    for(const road of this.access)for(const p of road.spans){
      const dx=x-p.a[0],dz=z-p.a[1],u=Math.max(0,Math.min(p.length,dx*p.x+dz*p.z));
      const distance=Math.hypot(dx-p.x*u,dz-p.z*u);
      if(distance>=nearest||distance>road.halfWidth+13)continue;
      nearest=distance;
      const t=(u+p.offset)/road.length;
      // Match the established approach and the lower terrace with one grade
      // per service road. Keep side slope outside the carriageway.
      height=mix(.035,6.55,t*t*(3-2*t));
      blend=(1-ramp(distance,road.halfWidth+.6,road.halfWidth+13))*Math.min(1,edge*3);
    }
    return mix(natural,height,blend);
  }

  private onGrid(x: number, z: number) {
    const key = x * 4096 + z;
    const cached = this.samples.get(key);
    if (cached !== undefined) return cached;
    const value = this.raw(x,z);
    this.samples.set(key,value);
    return value;
  }

  groundHeight(x: number, z: number) {
    if (!within(this.bounds,x,z) || !contains([x,z],this.ring)) return;
    const a = Math.floor(x/pitch)*pitch, b = Math.floor(z/pitch)*pitch;
    const u = (x-a)/pitch, v = (z-b)/pitch, p = this.onGrid(a,b);
    const q = this.onGrid(a+pitch,b), r = this.onGrid(a,b+pitch);
    if (u+v<=1) return p + (q-p)*u + (r-p)*v;
    const s = this.onGrid(a+pitch,b+pitch);
    return s + (r-s)*(1-u) + (q-s)*(1-v);
  }

  elevation(x: number,z: number) {
    const ground = this.groundHeight(x,z);
    if (ground === undefined) return;
    let height = ground;
    for (const s of this.stairs) {
      if (!within(s.bounds,x,z)) continue;
      const dx = s.b[0]-s.a[0], dz = s.b[1]-s.a[1], length = Math.hypot(dx,dz);
      const along = ((x-s.a[0])*dx+(z-s.a[1])*dz)/(length*length);
      const cross = signedSide([x,z],s.a,s.b)/length;
      if (along<0 || along>1 || Math.abs(cross)>s.width/2) continue;
      const step = Math.min(s.count,Math.floor(along*s.count)+1);
      height = Math.max(height,s.bottom+(s.top-s.bottom)*step/s.count);
    }
    return height;
  }

  stairwayAt(x:number,z:number,margin:number) {
    return this.stairs.some(s=>{
      if(!within(s.bounds,x,z,margin))return false;
      const dx=s.b[0]-s.a[0],dz=s.b[1]-s.a[1],length=Math.hypot(dx,dz);
      const offset=((x-s.a[0])*dx+(z-s.a[1])*dz)/length;
      return offset>=-margin&&offset<=length+margin&&Math.abs(signedSide([x,z],s.a,s.b))/length<=s.width/2+margin;
    });
  }

  stairFaces(stair: WaterfrontStair): { top: Quad; riser: Quad }[] {
    const dx = stair.b[0]-stair.a[0], dz = stair.b[1]-stair.a[1], length = Math.hypot(dx,dz);
    const x = dz/length*stair.width/2, z = -dx/length*stair.width/2;
    const point = (t:number,y:number,side:number): Vec =>
      [stair.a[0]+dx*t+x*side,y,stair.a[1]+dz*t+z*side];
    return Array.from({length:stair.count},(_,i)=>{
      const a=i/stair.count,b=(i+1)/stair.count,lo=mix(stair.bottom,stair.top,a),hi=mix(stair.bottom,stair.top,b);
      return {
        top:[point(a,hi,-1),point(b,hi,-1),point(b,hi,1),point(a,hi,1)],
        riser:[point(a,lo,-1),point(a,hi,-1),point(a,hi,1),point(a,lo,1)],
      };
    });
  }

  private parapets(): BankLine[] {
    const segments: BankLine[]=[];
    for (let s=32; s<this.length-48; s+=5.4) {
      const a=this.pointAt(s,-6.55),b=this.pointAt(s+5.4,-6.55);
      if (!this.landAt(...a) || !this.landAt(...b)) continue;
      const heightA=this.groundHeight(...a),heightB=this.groundHeight(...b);
      if (heightA!==undefined && heightB!==undefined) segments.push({a,b,heightA,heightB});
    }
    return segments;
  }

  obstacleAt(x: number,z: number,r: number,feet: number) {
    if (!within(this.bounds,x,z,r)) return false;
    if(Math.hypot(x-parkMonument[0],z-parkMonument[1])<2.34+r &&
      feet<(this.groundHeight(...parkMonument)??.035)+8)return true;
    for(const rail of this.rails) {
      if(Math.abs(rail.a[0]-x)>6+r||Math.abs(rail.a[1]-z)>6+r)continue;
      const dx=rail.b[0]-rail.a[0], dz=rail.b[1]-rail.a[1], len=dx*dx+dz*dz;
      const t=Math.max(0,Math.min(1,((x-rail.a[0])*dx+(z-rail.a[1])*dz)/len));
      const h=mix(rail.heightA,rail.heightB,t);
      if (feet<h+1.08 && Math.hypot(x-mix(rail.a[0],rail.b[0],t),z-mix(rail.a[1],rail.b[1],t))<r+.045) return true;
    }
    return false;
  }
}

const loaded = new WeakMap<Square,WaterfrontProfile>();
export function waterfrontProfile(world: Square) {
  const prior = loaded.get(world);
  if (prior) return prior;
  if (!world.surfaces.some(s=>s.id===waterfrontParkId)) return;
  const [a,b,c] = orderedWays(world);
  if (!a || !b || !c) return;
  const profile = new WaterfrontProfile(world,[a,b,c]);
  loaded.set(world,profile);
  return profile;
}
