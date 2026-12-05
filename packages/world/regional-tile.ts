import { insideSurface, polyBounds, segmentDistance, type Point, type Square, type Surface, type Way } from './area';
import { bridgeApproachGround, obBridgeBounds, obRoadBridges, rebuiltObSpan } from './ob-bridges';
import { prepareRegionalRoadOverpasses } from './regional-road-overpasses';

export const TILE_SIZE = 2048;
const STEP = 32;
export type RegionWay = Way & { tunnel?: boolean; deckHeightsM?: number[] };
export type RegionalData = Pick<Square, 'buildings' | 'surfaces' | 'points' | 'bounds'> & {
  schemaVersion: number; id: string; coverage: Point[][][]; roads: RegionWay[]; paths: RegionWay[]; rail: RegionWay[];
};
type Segment = { a: Point; b: Point; length2: number; radius: number; way: RegionWay; i: number; path: boolean };
type Bin = { buildings: Surface[]; water: Surface[]; paving: Surface[]; ways: Segment[] };
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

type BuildingGrid={nodes:number;spacing:number;heights:Float32Array;minX:number;minZ:number};
function gridHeight({nodes,spacing,heights:h,minX,minZ}:BuildingGrid,x:number,z:number){
  const gx=clamp((x-minX)/spacing,0,nodes-1),gz=clamp((z-minZ)/spacing,0,nodes-1);
  const ix=Math.min(nodes-2,Math.floor(gx)),iz=Math.min(nodes-2,Math.floor(gz)),i=iz*nodes+ix;
  const u=gx-ix,v=gz-iz;
  return u+v<=1 ? h[i]+u*(h[i+1]-h[i])+v*(h[i+nodes]-h[i]) :
    h[i+nodes+1]+(1-u)*(h[i+nodes]-h[i+nodes+1])+(1-v)*(h[i+1]-h[i+nodes+1]);
}

export class RegionalTile {
  readonly localBuildings:RegionalData['buildings']=[];
  readonly seamBuildings:RegionalData['buildings']=[];
  private readonly footprintNeighbors=new Set<string>();
  private readonly footprintGrids=new Map<string,BuildingGrid>();
  private readonly groundGrid:BuildingGrid;
  footprintSignature='';
  readonly id: string;
  readonly heights: Float32Array;
  readonly nodes: number;
  readonly spacing: number;
  private readonly bins = new Map<number, Bin>();
  private readonly deckOffsets = new Map<RegionWay, number[]>();
  private readonly roadOverpasses: ReadonlySet<RegionWay>;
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
    this.groundGrid={nodes:this.nodes,spacing:this.spacing,heights:this.heights,minX:bounds.minX,minZ:bounds.minZ};
    for(const house of data.buildings){
      const ring=house.rings[0],[x,z]=ring[0];
      if(x<bounds.minX || x>=bounds.maxX || z<bounds.minZ || z>=bounds.maxZ)continue;
      const box=polyBounds(ring);
      if(box.minX>=bounds.minX && box.maxX<=bounds.maxX && box.minZ>=bounds.minZ && box.maxZ<=bounds.maxZ){
        this.localBuildings.push(house);continue;
      }
      this.seamBuildings.push(house);
      for(let ix=Math.floor(box.minX/TILE_SIZE);ix<=Math.floor(box.maxX/TILE_SIZE);ix++)
        for(let iz=Math.floor(box.minZ/TILE_SIZE);iz<=Math.floor(box.maxZ/TILE_SIZE);iz++)
          this.footprintNeighbors.add('r'+ix+'_'+iz);
    }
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
    this.filterBuiltUpGround();
    if (this.id === 'r5_10') this.gradeTsvetnoyApproach();
    if (this.id === 'r5_9') {
      this.gradeLavrentyevCrest();
      this.gradeLavrentyevJunction();
    }
    const margin=this.spacing*3+4;
    if(obRoadBridges.some(bridge=>{
      const b=obBridgeBounds(bridge);
      return b.minX-margin<bounds.maxX&&b.maxX+margin>bounds.minX&&b.minZ-margin<bounds.maxZ&&b.maxZ+margin>bounds.minZ;
    }))
      for(let i=0;i<this.heights.length;i++){
        const x=bounds.minX+(i%this.nodes)*this.spacing,z=bounds.minZ+Math.floor(i/this.nodes)*this.spacing;
        this.heights[i]=bridgeApproachGround(x,z,this.heights[i],this.spacing);
      }
    this.roadOverpasses=new Set(prepareRegionalRoadOverpasses(data.roads,(x,z)=>this.terrain(x,z),reference));
    this.resolveOverpasses();
  }

  private gradeTsvetnoyApproach() {
    const x0=11327,z0=20783;
    const reference=gridHeight(this.groundGrid,x0,z0);
    const {minX,minZ}=this.data.bounds;
    // The coarse terrain has a 17% grade through the historic boarding bay.
    // Keep the source elevation at the platform and blend a gentle apron into
    // the original grid. Both the rendered ground and wheel collider read it.
    for(let iz=1;iz<this.nodes-1;iz++) for(let ix=1;ix<this.nodes-1;ix++){
      const dx=minX+ix*this.spacing-x0,dz=minZ+iz*this.spacing-z0;
      const distance=Math.hypot(dx,dz);
      const weight=clamp((112-distance)/59,0,1);
      const blend=weight*weight*(3-2*weight),i=iz*this.nodes+ix;
      const grade=reference+.008*dx+.016*dz;
      this.heights[i]+=(grade-this.heights[i])*blend;
    }
  }

  private gradeLavrentyevCrest() {
    // The terrain grid carries a short ridge across this straight carriageway.
    // Reconstruct a planar grade from samples before and after both crests.
    const x0=12051,z0=18965,tx=.618,tz=.786;
    const low=gridHeight(this.groundGrid,x0-tx*170,z0-tz*170);
    const high=gridHeight(this.groundGrid,x0+tx*170,z0+tz*170);
    const slope=clamp((high-low)/340,-.055,.055);
    const {minX,minZ}=this.data.bounds;
    for(let iz=1;iz<this.nodes-1;iz++) for(let ix=1;ix<this.nodes-1;ix++){
      const dx=minX+ix*this.spacing-x0,dz=minZ+iz*this.spacing-z0;
      const along=dx*tx+dz*tz,across=-dx*tz+dz*tx;
      const weight=clamp((248-Math.abs(along))/63,0,1)*clamp((92-Math.abs(across))/53,0,1);
      const blend=weight*weight*(3-2*weight),i=iz*this.nodes+ix;
      const grade=(low+high)/2+slope*along;
      this.heights[i]+=(grade-this.heights[i])*blend;
    }
  }

  private gradeLavrentyevJunction() {
    // The public DSM includes the roadside crowns. The carriageway shares
    // a fitted surface through the mapped at-grade junction and its turn.
    const start: Point = [11968,18866], turn: Point = [11702,18557], finish: Point = [11439,18548];
    const h0 = gridHeight(this.groundGrid,...start), h1 = gridHeight(this.groundGrid,...finish);
    const legs = [[start,turn],[turn,finish]] as const;
    const lengths = legs.map(([a,b])=>Math.hypot(b[0]-a[0],b[1]-a[1]));
    const total = lengths[0]+lengths[1], {minX,minZ} = this.data.bounds;
    for (let row=1; row<this.nodes-1; row++) for (let col=1; col<this.nodes-1; col++) {
      const x=minX+col*this.spacing,z=minZ+row*this.spacing;
      let nearest=Infinity,along=0;
      for (const [index,[a,b]] of legs.entries()) {
        const dx=b[0]-a[0],dz=b[1]-a[1],length=lengths[index];
        const t=clamp(((x-a[0])*dx+(z-a[1])*dz)/(length*length),0,1);
        const gap=Math.hypot(x-a[0]-dx*t,z-a[1]-dz*t);
        if (gap>=nearest) continue;
        nearest=gap;
        along=(index?lengths[0]:0)+t*length;
      }
      const weight=Math.min(clamp((92-nearest)/53,0,1),clamp(along/100,0,1),clamp((total-along)/120,0,1));
      const index=row*this.nodes+col,grade=h0+(h1-h0)*along/total;
      this.heights[index]+=(grade-this.heights[index])*weight*weight*(3-2*weight);
    }
  }

  private filterBuiltUpGround() {
    if (this.spacing!==32 || !this.data.roads.length || !this.data.buildings.length) return;
    const raw=this.heights.slice(), count=this.nodes, step=this.spacing;
    const builtUp=new Uint8Array(raw.length);
    const {minX,minZ}=this.data.bounds;
    for(let row=1;row<count-1;row++) for(let col=1;col<count-1;col++) {
      const x=minX+col*step,z=minZ+row*step;
      let street=false,building=false;
      for(let dz=-1;dz<=1 && !(street && building);dz++) for(let dx=-1;dx<=1;dx++) {
        const bin=this.bin(x+dx*step,z+dz*step);
        if(!bin) continue;
        street ||= bin.ways.some(s=>!s.path && !s.way.bridge && s.way.kind!=='track');
        building ||= bin.buildings.length>0;
      }
      if(!street || !building) continue;
      // Opposite samples cancel a planar hillside. The lower quartile of pair
      // averages discounts individual roofs/canopy without pulling a valley up.
      const radius=Math.min(3,row,col,count-1-row,count-1-col);
      const center=row*count+col, pairs:number[]=[];
      for(let dz=0;dz<=radius;dz++) for(let dx=-radius;dx<=radius;dx++) {
        if((!dz && dx<=0) || dx*dx+dz*dz>radius*radius) continue;
        const offset=dz*count+dx;
        pairs.push((raw[center-offset]+raw[center+offset])/2);
      }
      builtUp[center]=1;
      pairs.sort((a,b)=>a-b);
      this.heights[center]=Math.min(raw[center],pairs[Math.floor(pairs.length*.25)]);
    }
    // Average the reconstructed ground over one short city block. A symmetric
    // kernel preserves a uniform grade and reduces cell-to-cell roof remnants.
    const ground=this.heights.slice(),kernel=[1,4,6,4,1];
    for(let row=2;row<count-2;row++) for(let col=2;col<count-2;col++){
      const center=row*count+col;
      if(!builtUp[center]) continue;
      let sum=0;
      for(let j=-2;j<=2;j++) for(let i=-2;i<=2;i++)
        sum+=kernel[i+2]*kernel[j+2]*ground[center+j*count+i];
      this.heights[center]=Math.min(raw[center],sum/256);
    }

    // With zero correction on the shared boundary and full correction at 64 m,
    // the intervening 32 m row receives half the estimated ground adjustment.
    const blend=(i:number)=>{this.heights[i]=(raw[i]+this.heights[i])/2;};
    for(let i=1;i<count-1;i++){
      blend(i*count+1);blend(i*count+count-2);
      if(i>1 && i<count-2){blend(count+i);blend((count-2)*count+i);}
    }
  }

  private resolveOverpasses() {
    const bridges=this.data.paths.filter(w=>w.bridge && !w.tunnel && w.deckHeightsM);
    const junctions=new Map<string,number>();
    for (const way of bridges) {
      if (way.kind==='steps') continue;
      let lift=0,crossesRoad=false;
      for (let i=1;i<way.points.length;i++) {
        const a=way.points[i-1], b=way.points[i];
        const samples=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/2));
        for(let n=0;n<=samples;n++) {
          const t=n/samples,x=a[0]+(b[0]-a[0])*t,z=a[1]+(b[1]-a[1])*t;
          for(const road of this.bin(x,z)?.ways ?? []) {
            if(road.path || road.way.bridge || (road.way.layer??0)>=(way.layer??1) ||
               segmentDistance(x,z,road.a,road.b)>road.radius+1) continue;
            // A modeled vehicle envelope for mapped grade separation without a surveyed deck.
            crossesRoad=true;
            const clearance=5;
            lift=Math.max(lift,this.terrain(x,z)+clearance-this.deckAt(way,i,t,x,z));
          }
        }
      }
      if(!crossesRoad) continue;
      this.deckOffsets.set(way,way.points.map(()=>lift));
      for(const point of [way.points[0],way.points[way.points.length-1]]) {
        const key=point.join(',');
        junctions.set(key,Math.max(junctions.get(key)??0,lift));
      }
    }
    for(const way of bridges) {
      const points=way.points, start=junctions.get(points[0].join(','))??0;
      const end=junctions.get(points[points.length-1].join(','))??0;
      if(!start && !end) continue;
      const distances=[0];
      for(let i=1;i<points.length;i++) distances.push(distances[i-1]+Math.hypot(
        points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]));
      const length=distances[distances.length-1]||1, existing=this.deckOffsets.get(way);
      this.deckOffsets.set(way,distances.map((d,i)=>Math.max(existing?.[i]??0,start+(end-start)*d/length)));
    }
  }
  private col(x: number) { return clamp(Math.floor((x-this.data.bounds.minX)/STEP),0,63); }
  private row(z: number) { return clamp(Math.floor((z-this.data.bounds.minZ)/STEP),0,63); }
  private bin(x: number,z: number) { return this.bins.get(this.row(z)*64+this.col(x)); }
  covers(x: number,z: number) { return this.full || this.mask.some(s => insideSurface(x,z,s)); }
  terrain(x: number,z: number) {
    return gridHeight(this.groundGrid,x,z);
  }
  linkFootprintGrid(other:RegionalTile){
    if(other===this || !this.footprintNeighbors.has(other.id) || this.footprintGrids.has(other.id))return;
    // Retain only shared terrain nodes. Geometry, spatial bins and the neighbor tile can be evicted.
    this.footprintGrids.set(other.id,other.groundGrid);
    this.footprintSignature=[...this.footprintGrids.keys()].sort().join(',');
  }
  footprintHeight(x:number,z:number){
    const b=this.data.bounds;
    if(x>=b.minX && x<=b.maxX && z>=b.minZ && z<=b.maxZ)return this.terrain(x,z);
    const key='r'+Math.floor(x/TILE_SIZE)+'_'+Math.floor(z/TILE_SIZE);
    return gridHeight(this.footprintGrids.get(key)??this.groundGrid,x,z);
  }
  deckAt(way: RegionWay, i: number, t: number, x: number, z: number) {
    const deck=way.deckHeightsM;
    if (!way.bridge || !deck || deck.length !== way.points.length) return this.terrain(x,z);
    const offsets=this.deckOffsets.get(way);
    const lift=offsets ? offsets[i-1]+(offsets[i]-offsets[i-1])*t : 0;
    return lift+(deck[i-1]+(deck[i]-deck[i-1])*t-this.reference)*this.legacyWeight(x,z);
  }
  elevation(x: number,z: number) {
    let height=this.terrain(x,z);
    const segments=this.bin(x,z)?.ways ?? [];
    const roadBelow=segments.some(s=>!s.path && !s.way.bridge && segmentDistance(x,z,s.a,s.b)<=s.radius);
    for (const s of segments) {
      if (roadBelow && (this.deckOffsets.has(s.way) || this.roadOverpasses.has(s.way))) continue;
      if (!s.way.bridge || !s.way.deckHeightsM || rebuiltObSpan(s.way.id) ||
        segmentDistance(x,z,s.a,s.b)>s.radius) continue;
      const t=clamp(((x-s.a[0])*(s.b[0]-s.a[0])+(z-s.a[1])*(s.b[1]-s.a[1]))/s.length2,0,1);
      height=Math.max(height,this.deckAt(s.way,s.i,t,x,z));
    }
    return height;
  }
  open(x: number,z: number,r: number) {
    const bin=this.bin(x,z);
    if (!bin) return true;
    if (bin.water.some(s=>insideSurface(x,z,s)) && !bin.ways.some(s=>s.way.bridge && !rebuiltObSpan(s.way.id) &&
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
