import { cooperativeVolumes } from '../world/cooperative-roof';
import { dachaGable, dachaProfile, lowRiseSites } from '../world/south-dacha';
import {academyParking,academyIslandWidth,academyIslandTop} from '../world/academy-parking';
import {bankRoofFrame,bankStructuralParts} from '../world/bank-structure';
import {centerFrontages} from '../world/center-frontages';
import type { Collider } from 'rapier-rigid';
import polygonClipping from 'polygon-clipping';
import { ShapeUtils, Vector2 } from 'three';
import { insideSurface, OPERA_ID, polyBounds, type Point, type StreetMap, type Surface, type Way } from '../world/area';
import { railTileSize, type RailPlatform } from '../world/rail-infrastructure';
import { railEarthwork } from '../world/rail-earthwork';
import { metroBuildingOpenings, metroDoorShaftEnd, metroEntrancePosts, metroParapets, metroPavilions, metroRebuiltBuildingIds, metroStationOpeningEdge,
  metroStreetLevel, metroStreetTreads, mouthRings, streetMetroMouths } from '../world/metro-entrances';
import { bridgeSections, roadBridgeSections, footbridgeStructure, foundationEdge, buildingDatum, terrainTriangles, type BridgeWay, type TerrainGrid } from '../world/physical-terrain';
import { landmarkLocal, landmarkWorld, memorialApron, memorialApronHeight, memorialSolids, memorialFigureSolids,
  memorialPlacement, operaApproach, operaDoorWallX, operaLampPlinths, operaLanding, operaPierPlinths, operaPlacement, operaTreads,
  type GroundBox } from '../world/street-levels';
import type { RigidWorld, Vector3 } from './rigid-world';
import { parkMonument, winterWaterfrontBuildingIds } from '../world/waterfront';
import { hasStationCorridor, stationCourtCut, stationCourtDimensions, stationCourtHeight,
  stationCourtQuads, stationCourtRailQuads } from '../world/station-corridor';
import { closedObCrossingWater, historicBridgeExcluded, obBridgeChunks, obBridgeProbe, obBridgeSection, obBridgeUnderside, obBridges, obDeckAt, obMetroPortalCut, obRampHeight, obSideOpening, rebuiltObSpan,
  type BridgeRoad, type BridgeSection } from '../world/ob-bridges';

type RegionBridge = BridgeWay & Way & { deckHeightsM?: number[] };
type PhysicalBuilding = StreetMap['data']['buildings'][number];
export interface PhysicalTile extends TerrainGrid {
  readonly id: string;
  readonly localBuildings?:PhysicalBuilding[];
  readonly seamBuildings?:PhysicalBuilding[];
  readonly footprintSignature?:string;
  footprintHeight?(x:number,z:number):number;
  readonly data: { bounds: { minX: number; minZ: number; maxX: number; maxZ: number }; buildings: PhysicalBuilding[];
    roads: RegionBridge[]; paths: RegionBridge[]; surfaces: Surface[] };
  covers(x: number, z: number): boolean;
  terrain(x: number, z: number): number;
  deckAt(way: RegionBridge, i: number, t: number, x: number, z: number): number;
}
type RegionalSource = { resident: ReadonlyMap<string, PhysicalTile>; revision: number };
type BodyRegion = { colliders: Collider[]; triangles: number };
const cellSize = 32;
const activeDistance = 112;
const continuationDistance = 64;
const metroCutouts = streetMetroMouths.flatMap(site => mouthRings(site).map(ring => ({ ring, bounds: polyBounds(ring) })));
const stationCutout = { ring: stationCourtCut, bounds: polyBounds(stationCourtCut) };

const intersects = (a: ReturnType<typeof polyBounds>, b: ReturnType<typeof polyBounds>) =>
  a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;

class Mesh {
  vertices: number[] = [];
  indices: number[] = [];
  constructor(readonly baseX: number, readonly baseZ: number) {}
  point(x: number, y: number, z: number) {
    const n = this.vertices.length / 3;
    this.vertices.push(x - this.baseX, y, z - this.baseZ);
    return n;
  }
  quad(a: number, b: number, c: number, d: number) { this.indices.push(a, b, c, a, c, d); }
}

export class CityPhysicalTerrain {
  private active = new Map<string, BodyRegion>();
  private tiles = new Map<string, PhysicalTile>();
  private last = '';
  readonly stats = { colliders: 0, triangles: 0, rebuilds: 0, retainedTiles: 0 };
  private buildings = new Map<string, PhysicalBuilding[]>();
  private readonly water: { surface: Surface; bounds: ReturnType<typeof polyBounds> }[];
  private readonly academy: ReturnType<typeof academyParking>;
  private readonly hasRailwayCourt: boolean;
  private platformRev = -1;
  private platformCovered = new WeakMap<RailPlatform, boolean>();
  private oldSurfaceCache = new Map<string, {
    bx: number; bz: number;
    ground?: { vertices: Float32Array; indices: Uint32Array; heightfield: boolean | 'two-sided' };
    riverbed?: { vertices: Float32Array; indices: Uint32Array };
    walls?: { vertices: Float32Array; indices: Uint32Array };
    monument?: { x: number; y: number; z: number };
  }>();

  constructor(private physics: RigidWorld, private map: StreetMap,
    private legacy: (x: number, z: number) => boolean, private region?: RegionalSource) {
    this.academy=academyParking(map.data.surfaces);
    this.hasRailwayCourt=hasStationCorridor(map.data);
    this.water = map.data.surfaces.filter(surface => surface.kind === 'water')
      .map(surface => ({ surface, bounds: polyBounds(surface.rings[0]) }));
    for (const house of map.data.buildings) {
      const bounds = polyBounds(house.rings[0]);
      for (let x = Math.floor(bounds.minX / cellSize); x <= Math.floor(bounds.maxX / cellSize); x++) {
        for (let z = Math.floor(bounds.minZ / cellSize); z <= Math.floor(bounds.maxZ / cellSize); z++) {
          const key = `${x}/${z}`, values = this.buildings.get(key) ?? [];
          values.push(house);
          this.buildings.set(key, values);
        }
      }
    }
  }

  private install(mesh: Mesh, region: BodyRegion, origin: Vector3, heightfield: boolean | 'two-sided' = 'two-sided') {
    if (!mesh.indices.length) return;
    this.installArrays(Float32Array.from(mesh.vertices), Uint32Array.from(mesh.indices),
      mesh.baseX, mesh.baseZ, region, origin, heightfield);
  }

  private installArrays(vertices: Float32Array, indices: Uint32Array, x: number, z: number, region: BodyRegion, origin: Vector3,
    heightfield: boolean | 'two-sided' = false, grip?: number) {
    // A continuous ground grid has no physical curb at an internal triangle edge.
    const collider = this.physics.addTerrain(vertices, indices, { x: x - origin.x, y: -origin.y, z: z - origin.z },
      grip, heightfield);
    if (collider) {
      region.colliders.push(collider);
      region.triangles += indices.length / 3;
    }
  }

  private buildRiverbed(grid: TerrainGrid, outOfDomain: (x: number, z: number) => boolean,
    isWater: (x: number, z: number) => boolean, waterSurfaceAt: (index: number, x: number, z: number) => number) {
    const { nodes, spacing, heights, data: { bounds } } = grid;
    const wetNode = new Uint8Array(nodes * nodes);
    let anyWet = false;
    for (let row = 0; row < nodes; row++) for (let col = 0; col < nodes; col++) {
      const idx = row * nodes + col;
      const px = bounds.minX + col * spacing, pz = bounds.minZ + row * spacing;
      if (!outOfDomain(px, pz) && isWater(px, pz)) {
        wetNode[idx] = 1;
        anyWet = true;
      }
    }
    const bedHeights = new Float32Array(heights);
    if (anyWet) {
      for (let row = 0; row < nodes; row++) for (let col = 0; col < nodes; col++) {
        const idx = row * nodes + col;
        if (!wetNode[idx]) continue;
        const px = bounds.minX + col * spacing, pz = bounds.minZ + row * spacing;
        const nearBank = (col > 0 && !wetNode[idx - 1]) || (col + 1 < nodes && !wetNode[idx + 1]) ||
          (row > 0 && !wetNode[idx - nodes]) || (row + 1 < nodes && !wetNode[idx + nodes]);
        const surfaceY = waterSurfaceAt(idx, px, pz);
        bedHeights[idx] = Math.min(heights[idx], surfaceY - (nearBank ? 1.15 : 2.65));
      }
    }
    const bed = terrainTriangles({ nodes, spacing, heights: bedHeights, data: { bounds } },
      (u, v) => outOfDomain(u, v) || !isWater(u, v));
    return bed.indices.length ? bed : undefined;
  }

  waterLevelAt(x: number, z: number): number | undefined {
    if (this.legacy(x, z)) {
      if (closedObCrossingWater(x, z)) return 0;
      const inWater = this.water.some(w => x >= w.bounds.minX && x <= w.bounds.maxX &&
        z >= w.bounds.minZ && z <= w.bounds.maxZ && insideSurface(x, z, w.surface)) &&
        (Boolean(obDeckAt(x, z)) || !this.map.drivingOpen(x, z, 0));
      return inWater ? 0 : undefined;
    }
    const fastKey = `r${Math.floor(x / 2048)}_${Math.floor(z / 2048)}`;
    let tile = this.tiles.get(fastKey);
    if (!tile || !tile.covers(x, z)) {
      tile = undefined;
      for (const candidate of this.tiles.values()) {
        if (candidate.covers(x, z)) { tile = candidate; break; }
      }
    }
    if (!tile) return undefined;
    if (closedObCrossingWater(x, z) || tile.data.surfaces.some(s => s.kind === 'water' && insideSurface(x, z, s)))
      return tile.terrain(x, z);
    return undefined;
  }

  private railPlatform(platform: RailPlatform, origin: Vector3) {
    const surface = this.map.railway!.platformTriangles(platform);
    const anchor = platform.polygon[0];
    const mesh = new Mesh(anchor.x, anchor.z);
    for (let i = 0; i < surface.vertices.length; i += 3)
      mesh.point(surface.vertices[i], surface.vertices[i + 1], surface.vertices[i + 2]);
    mesh.indices = surface.indices;
    const result: BodyRegion = { colliders: [], triangles: 0 };
    this.install(mesh, result, origin);
    return result;
  }

  private walls(mesh: Mesh, houses: Iterable<PhysicalBuilding>, elevation: (x: number, z: number) => number, spacing?:number, allotments: readonly Surface[] = []) {
    for (const house of houses) {
      if(house.id===centerFrontages.bank.id){
        const frame=bankRoofFrame(house);
        if(frame){
          for(const part of bankStructuralParts(house,frame)){
            const geometry=part.geometry.rotateY(part.yaw).translate(...part.position),p=geometry.getAttribute('position');
            const offset=mesh.vertices.length/3;
            for(let i=0;i<p.count;i++)mesh.point(p.getX(i),p.getY(i),p.getZ(i));
            if(geometry.index)for(const i of geometry.index.array)mesh.indices.push(offset+i);
            else for(let i=0;i<p.count;i++)mesh.indices.push(offset+i);
            geometry.dispose();
          }
          continue;
        }
      }
      const [x, z] = house.rings[0][0];
      const base = spacing ? buildingDatum(house.rings[0],elevation,spacing,house.id) : elevation(x,z);
      const dacha = spacing ? dachaProfile(house, allotments) : undefined;
      const gable = dacha?.shape === 'gable' ? dachaGable(house.rings[0]) : undefined;
      const top = base + (dacha ? gable ? dacha.eave : dacha.ridge : Math.max(house.height, house.baseHeight + 0.10));
      // Use the same roof plane as the airspace and keep inner courtyards open.
      const roof = house.id === centerFrontages.cooperative.id ? house.height :
        spacing ? top : Math.max(house.height,house.baseHeight+.1)+.17;
      if (gable && dacha) {
        const [a,b,c,d]=gable.corners.map(([x,z])=>mesh.point(x,top,z));
        const [m,n]=gable.ridge.map(([x,z])=>mesh.point(x,base+dacha.ridge,z));
        mesh.quad(a,m,n,d); mesh.quad(m,b,c,n);
        mesh.indices.push(a,b,m,c,d,n);
      } else {
        const loops=house.rings.map(r=>r.map(([u,v])=>new Vector2(u,v)));
        const faces=ShapeUtils.triangulateShape(loops[0],loops.slice(1));
        const vertices=loops.flat().map(p=>mesh.point(p.x,roof,p.y));
        for(const [a,b,c] of faces) mesh.indices.push(vertices[c],vertices[b],vertices[a]);
      }
      const opening = metroBuildingOpenings.get(house.id);
      for (const original of house.rings) {
        const ring = house.id === OPERA_ID ? original.map(point => {
          const local = landmarkLocal(operaPlacement, ...point);
          return local.x < operaDoorWallX && Math.abs(local.z - operaLanding.z) < operaLanding.depth / 2
            ? landmarkWorld(operaPlacement, operaDoorWallX, local.z) : point;
        }) : original;
        for (let j = 0; j < ring.length; j++) {
          const a = ring[j], b = ring[(j + 1) % ring.length];
          if (a[0] === b[0] && a[1] === b[1]) continue;
          const low = (p: Point) => house.baseHeight > 0 ? base + house.baseHeight : elevation(p[0], p[1]) - 0.25;
          const edge=spacing && house.baseHeight<=0 ? foundationEdge(a,b,spacing) : [a,b];
          for(let i=1;i<edge.length;i++){
            const p=edge[i-1],q=edge[i];
            if (!opening) {
              mesh.quad(mesh.point(p[0],low(p),p[1]),mesh.point(q[0],low(q),q[1]),
                mesh.point(q[0],top,q[1]),mesh.point(p[0],top,p[1]));
              continue;
            }
            const sample = (t:number):Point => [p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t];
            for(const {from,to,arch} of metroStationOpeningEdge(opening,p,q)){
              if (arch && opening.top >= top) continue;
              const a=sample(from),b=sample(to);
              mesh.quad(mesh.point(a[0],arch?Math.max(opening.top,low(a)):low(a),a[1]),
                mesh.point(b[0],arch?Math.max(opening.top,low(b)):low(b),b[1]),
                mesh.point(b[0],top,b[1]),mesh.point(a[0],top,a[1]));
            }
          }
        }
      }
    }
  }

  private oldSurface(x: number, z: number, origin: Vector3) {
    const result: BodyRegion = { colliders: [], triangles: 0 };
    const cacheKey = `${x}/${z}`;
    let cached = this.oldSurfaceCache.get(cacheKey);
    if (!cached) {
      const bx = x * cellSize, bz = z * cellSize;
      const bounds = { minX: bx, minZ: bz, maxX: bx + cellSize, maxZ: bz + cellSize };
      const cellWater = this.water.filter(w => intersects(w.bounds, bounds));
      const nodes = 17, spacing = 2;
      const heights = Float32Array.from({ length: nodes * nodes }, (_, i) => {
        // Raised centre landmarks have their own exact stepped solids.
        const px = bx + (i % nodes) * spacing, pz = bz + Math.floor(i / nodes) * spacing;
        if(this.academy?.onIsland(px,pz))return .029;
        if(this.hasRailwayCourt && stationCourtHeight(px,pz)!==undefined)return stationCourtDimensions.top;
        const promenade=this.map.waterfront?.groundHeight(px,pz);
        if(promenade!==undefined)return promenade;
        return metroStreetLevel(px, pz) === undefined ? Math.min(0.155, this.map.terrainElevation(px, pz)) : 0;
      });
      const isLegacyWater = (u: number, v: number) => closedObCrossingWater(u, v) || (cellWater.length > 0 &&
        cellWater.some(w => u >= w.bounds.minX && u <= w.bounds.maxX && v >= w.bounds.minZ && v <= w.bounds.maxZ &&
          insideSurface(u, v, w.surface)) && (Boolean(obDeckAt(u, v)) || !this.map.drivingOpen(u, v, 0)));
      const gridSpec: TerrainGrid = { nodes, spacing, heights, data: { bounds: { minX: bx, minZ: bz } } };
      const grid = terrainTriangles(gridSpec, (u, v) => !this.legacy(u, v) || isLegacyWater(u, v));
      const riverbed = (cellWater.length > 0 || closedObCrossingWater(bx + cellSize / 2, bz + cellSize / 2, cellSize))
        ? this.buildRiverbed(gridSpec, (u, v) => !this.legacy(u, v), isLegacyWater, () => 0)
        : undefined;
      const cuts = metroCutouts.filter(cut => intersects(cut.bounds, bounds));
      if (this.hasRailwayCourt && intersects(stationCutout.bounds,bounds)) cuts.push(stationCutout);
      let ground: { vertices: Float32Array; indices: Uint32Array; heightfield: boolean | 'two-sided' } | undefined;
      if (cuts.length) {
        const cutMesh = this.buildCutMetroOpenings(grid, cuts, bx, bz);
        if (cutMesh.indices.length)
          ground = { vertices: Float32Array.from(cutMesh.vertices), indices: Uint32Array.from(cutMesh.indices), heightfield: 'two-sided' };
      } else if (grid.indices.length) {
        ground = { vertices: grid.vertices, indices: grid.indices, heightfield: true };
      }
      const mesh = new Mesh(bx, bz);
      // A footprint can touch several cells. Install it where its first vertex belongs.
      const houses = (this.buildings.get(cacheKey) ?? []).filter(house => {
        const [u, v] = house.rings[0][0];
        return !metroRebuiltBuildingIds.has(house.id) && !(this.map.waterfront&&winterWaterfrontBuildingIds.has(house.id)) &&
          Math.floor(u / cellSize) === x && Math.floor(v / cellSize) === z;
      });
      this.walls(mesh, cooperativeVolumes(houses), (u, v) => this.map.terrainElevation(u, v));
      let monument: { x: number; y: number; z: number } | undefined;
      if (this.map.waterfront&&intersects(this.map.waterfront.bounds,bounds)) {
        const bank=this.map.waterfront;
        const belongs=(a:number,b:number) => a>=bx&&a<bx+cellSize&&b>=bz&&b<bz+cellSize;
        if(belongs(...parkMonument)){
          const [mx,mz]=parkMonument, my=bank.groundHeight(mx,mz)??.035;
          monument = { x: mx, y: my, z: mz };
        }
        for(const stair of bank.stairs) {
          if(!belongs((stair.a[0]+stair.b[0])/2,(stair.a[1]+stair.b[1])/2))continue;
          for(const {top,riser} of bank.stairFaces(stair)) for (const [a,b,c,d] of [top,riser])
            mesh.quad(mesh.point(...a),mesh.point(...b),mesh.point(...c),mesh.point(...d));
        }
        for(const {a,b,heightA,heightB} of bank.rails) {
          if(!belongs((a[0]+b[0])/2,(a[1]+b[1])/2))continue;
          mesh.quad(mesh.point(a[0],heightA,a[1]),mesh.point(b[0],heightB,b[1]),
            mesh.point(b[0],heightB+1.08,b[1]),mesh.point(a[0],heightA+1.08,a[1]));
        }
      }
      const walls = mesh.indices.length ? { vertices: Float32Array.from(mesh.vertices), indices: Uint32Array.from(mesh.indices) } : undefined;
      cached = { bx, bz, ground, riverbed, walls, monument };
      if (this.oldSurfaceCache.size >= 64) this.oldSurfaceCache.clear();
      this.oldSurfaceCache.set(cacheKey, cached);
    }
    if (cached.ground)
      this.installArrays(cached.ground.vertices, cached.ground.indices, cached.bx, cached.bz, result, origin, cached.ground.heightfield);
    if (cached.riverbed)
      this.installArrays(cached.riverbed.vertices, cached.riverbed.indices, cached.bx, cached.bz, result, origin, true, 0.38);
    if (cached.monument) {
      const { x: mx, y: my, z: mz } = cached.monument;
      result.colliders.push(this.physics.addGround({center:{x:mx-origin.x,y:my+4-origin.y,z:mz-origin.z},
        size:{x:3.32,y:8,z:3.09},rotation:{x:0,y:Math.sin(-.41),z:0,w:Math.cos(-.41)}}));
    }
    if (cached.walls)
      this.installArrays(cached.walls.vertices, cached.walls.indices, cached.bx, cached.bz, result, origin, false);
    return result;
  }

  private buildCutMetroOpenings(grid: ReturnType<typeof terrainTriangles>, cuts: typeof metroCutouts, x: number, z: number) {
    const mesh = new Mesh(x, z), { vertices, indices } = grid;
    for (let i = 0; i < vertices.length; i += 3) mesh.vertices.push(vertices[i], vertices[i + 1], vertices[i + 2]);
    for (let i = 0; i < indices.length; i += 3) {
      const ids = [indices[i], indices[i + 1], indices[i + 2]];
      const ring = ids.map((id): Point => [x + vertices[id * 3], z + vertices[id * 3 + 2]]);
      const bounds = polyBounds(ring), crossing = cuts.filter(cut => intersects(cut.bounds, bounds));
      if (!crossing.length) {
        mesh.indices.push(...ids);
        continue;
      }
      const [a, b, c] = ring;
      const [h, j, k] = ids.map(id => vertices[id * 3 + 1]);
      const dx = b[0] - a[0], dz = b[1] - a[1], ex = c[0] - a[0], ez = c[1] - a[1];
      const area = dx * ez - dz * ex;
      const clipped = polygonClipping.difference([[...ring, a]], ...crossing.map(cut => [cut.ring]));
      for (const polygon of clipped) {
        const rings = polygon.map(loop => loop.slice(0, -1).map(([u, v]) => new Vector2(u, v)));
        const base = mesh.vertices.length / 3;
        for (const { x: px, y: pz } of rings.flat()) {
          const u = px - a[0], v = pz - a[1];
          const y = h + ((u * ez - v * ex) * (j - h) + (v * dx - u * dz) * (k - h)) / area;
          mesh.point(px, y, pz);
        }
        for (const [a, b, c] of ShapeUtils.triangulateShape(rings[0], rings.slice(1))) mesh.indices.push(base + c, base + b, base + a);
      }
    }
    return mesh;
  }

  private cutMetroOpenings(grid: ReturnType<typeof terrainTriangles>, cuts: typeof metroCutouts,
    region: BodyRegion, x: number, z: number, origin: Vector3) {
    this.install(this.buildCutMetroOpenings(grid, cuts, x, z), region, origin);
  }

  private tileSurface(tile: PhysicalTile, origin: Vector3) {
    const result: BodyRegion = { colliders: [], triangles: 0 };
    const { minX, minZ, maxX, maxZ } = tile.data.bounds;
    const water = tile.data.surfaces.filter(surface => surface.kind === 'water');
    const outOfTile = (x: number, z: number) => this.legacy(x, z) || !tile.covers(x, z);
    const isTileWater = (x: number, z: number) => closedObCrossingWater(x, z) ||
      water.some(surface => insideSurface(x, z, surface));
    const omit = (x: number, z: number) => outOfTile(x, z) || isTileWater(x, z);
    const grid = this.map.railway ? railEarthwork(tile,this.map.railway).triangles(omit) : terrainTriangles(tile,omit);
    const cuts = metroCutouts.filter(cut => intersects(cut.bounds, tile.data.bounds));
    if (intersects(obMetroPortalCut.bounds,tile.data.bounds)) cuts.push(obMetroPortalCut);
    if (cuts.length) this.cutMetroOpenings(grid, cuts, result, minX, minZ, origin);
    else this.installArrays(grid.vertices, grid.indices, minX, minZ, result, origin, true);
    if (water.length > 0 || closedObCrossingWater((minX + maxX) / 2, (minZ + maxZ) / 2, Math.max(maxX - minX, maxZ - minZ))) {
      const riverbed = this.buildRiverbed(tile, outOfTile, isTileWater, (idx) => tile.heights[idx]);
      if (riverbed) this.installArrays(riverbed.vertices, riverbed.indices, minX, minZ, result, origin, true, 0.38);
    }
    const wallMesh = new Mesh(minX, minZ);
    const houses = tile.localBuildings ?? tile.data.buildings.filter(house => {
      const [x, z] = house.rings[0][0];
      return x >= minX && x < maxX && z >= minZ && z < maxZ;
    });
    this.walls(wallMesh, houses, (x, z) => tile.terrain(x, z), tile.spacing, lowRiseSites({id:tile.id,surfaces:tile.data.surfaces}));
    this.install(wallMesh, result, origin, false);
    const mesh = new Mesh(minX, minZ);
    for (const way of tile.data.roads) {
      if (!way.bridge || !way.deckHeightsM || rebuiltObSpan(way.id) || historicBridgeExcluded(way.id)) continue;
      let previous:number[]=[];
      roadBridgeSections(way,tile.data.bounds,(x,z)=>tile.terrain(x,z),(i,t,x,z)=>tile.deckAt(way,i,t,x,z),(row,i)=>{
        const points=row.map(point=>mesh.point(...point));
        if(i)for(let j=1;j<points.length;j++)mesh.quad(previous[j-1],points[j-1],points[j],previous[j]);
        previous=points;
      },tile.data.roads);
    }
    for (const way of tile.data.paths) {
      if (!way.bridge || !way.deckHeightsM || rebuiltObSpan(way.id) || historicBridgeExcluded(way.id)) continue;
      let left = 0, right = 0;
      bridgeSections(way, (segment, t, x, z) => Math.max(tile.terrain(x, z), tile.deckAt(way, segment, t, x, z)) + 0.035,
        (x, y, z, ox, oz, i) => {
          const nextL = mesh.point(x + ox, y, z + oz), nextR = mesh.point(x - ox, y, z - oz);
          if (i) mesh.quad(left, nextL, nextR, right);
          left = nextL;
          right = nextR;
        });
      footbridgeStructure(way,
        (i,t,x,z)=>Math.max(tile.terrain(x,z),tile.deckAt(way,i,t,x,z))+.035,
        (x,z)=>tile.terrain(x,z),tile.data.roads,
        (a,b,c,d)=>mesh.quad(mesh.point(...a),mesh.point(...b),mesh.point(...c),mesh.point(...d)),tile.data.bounds);
    }
    this.install(mesh, result, origin);
    return result;
  }

  private seamWalls(tile:PhysicalTile,origin:Vector3){
    const result:BodyRegion={colliders:[],triangles:0},b=tile.data.bounds;
    const mesh=new Mesh(b.minX,b.minZ);
    this.walls(mesh,tile.seamBuildings??[],(x,z)=>tile.footprintHeight?.(x,z)??tile.terrain(x,z),Math.min(32,tile.spacing),
      lowRiseSites({id:tile.id,surfaces:tile.data.surfaces}));
    this.install(mesh,result,origin,false);return result;
  }

  private landmarks(origin: Vector3) {
    const result: BodyRegion = { colliders: [], triangles: 0 };
    if(this.academy){
      const a=this.academy,[x,z]=a.at((a.start+a.end)/2,0),base=.029;
      result.colliders.push(this.physics.addGround({center:{x:x-origin.x,y:(base+academyIslandTop)/2-origin.y,z:z-origin.z},
        size:{x:academyIslandWidth,y:academyIslandTop-base,z:a.end-a.start},rotation:{x:0,y:Math.sin(a.yaw/2),z:0,w:Math.cos(a.yaw/2)}}));
    }
    const box = (placement: typeof operaPlacement, shape: GroundBox, altitude: number,bottom=0) => {
      const [x, z] = landmarkWorld(placement, shape.x, shape.z);
      const collider = this.physics.addGround({ center: { x: x - origin.x, y: (altitude+bottom) / 2 - origin.y, z: z - origin.z },
        size: { x: shape.width, y: altitude-bottom, z: shape.depth },
        rotation: { x: 0, y: Math.sin(placement.yaw / 2), z: 0, w: Math.cos(placement.yaw / 2) } });
      result.colliders.push(collider);
    };
    box(operaPlacement, operaApproach, operaApproach.height);
    for (const shape of [...operaTreads, operaLanding, ...operaLampPlinths, ...operaPierPlinths])
      box(operaPlacement, shape, operaPlacement.y + shape.height);
    for (const shape of memorialSolids)
      box(memorialPlacement, shape, memorialPlacement.y + shape.height,memorialPlacement.y + shape.bottom);
    for (const shape of memorialFigureSolids)
      box(memorialPlacement,shape,memorialPlacement.y+shape.height,memorialPlacement.y+shape.bottom);
    const mesh = new Mesh(memorialPlacement.x, memorialPlacement.z);
    const top = memorialPlacement.y + memorialApronHeight;
    const apron = memorialApron.map(point => landmarkWorld(memorialPlacement, ...point));
    const vertices = apron.map(([x, z]) => mesh.point(x, top, z));
    for (const [a, b, c] of ShapeUtils.triangulateShape(apron.map(([x, z]) => new Vector2(x, z)), []))
      mesh.indices.push(vertices[c], vertices[b], vertices[a]);
    for (let i = 0; i < apron.length; i++) {
      const next = (i + 1) % apron.length, [x, z] = apron[i], [u, v] = apron[next];
      mesh.quad(mesh.point(x, 0, z), vertices[i], vertices[next], mesh.point(u, 0, v));
    }
    this.install(mesh, result, origin);
    return result;
  }

  private metro(origin: Vector3) {
    const result: BodyRegion = { colliders: [], triangles: 0 };
    const box = (x: number, y: number, z: number, width: number, height: number, depth: number, yaw: number) => {
      result.colliders.push(this.physics.addGround({ center: { x: x - origin.x, y: y - origin.y, z: z - origin.z },
        size: { x: width, y: height, z: depth }, rotation: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) } }));
    };
    for (const site of streetMetroMouths) {
      for (const step of metroStreetTreads(site)) box(step.x, step.y - 0.104, step.z, step.width, 0.21, step.depth, step.yaw);
      for (const post of metroEntrancePosts(site)) box(post.x,post.y,post.z,post.width,post.height,post.depth,post.yaw);
      const end=metroDoorShaftEnd(site);
      if(end)box(end.x,end.y,end.z,end.width,end.height,end.depth,end.yaw);
    }
    for(const {buildingId,ring,height} of metroPavilions.values()){
      const opening=metroBuildingOpenings.get(buildingId)!;
      for(let i=1;i<ring.length;i++){
        const a=ring[i-1],b=ring[i],dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);
        for(const {from,to,arch} of metroStationOpeningEdge(opening,a,b)){
          const width=length*(to-from),bottom=arch?opening.top:-.15,t=(from+to)/2;
          if(width>.01)box(a[0]+dx*t,(bottom+height)/2,a[1]+dz*t,width,height-bottom,.15,Math.atan2(-dz,dx));
        }
      }
    }
    for (const { a, b, lintel } of metroParapets) {
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const length = Math.hypot(dx, dz);
      if (length > 0.01) box((a[0] + b[0]) / 2, lintel ? -0.03 : -1.05, (a[1] + b[1]) / 2,
        0.24, lintel ? 1.67 : 3.86, length, Math.atan2(dx, dz));
    }
    return result;
  }

  private rampSideOpening(bridge: BridgeRoad, p: BridgeSection, side: number) {
    const x = p.x + side * p.nx * bridge.width / 2, z = p.z + side * p.nz * bridge.width / 2;
    const h = obRampHeight(x, z, p.y);
    for (const other of obBridges) {
      if (other === bridge || !other.lanes) continue;
      const probe = obBridgeProbe(other, x, z, 2.6);
      if (!probe) continue;
      if (other.surfaceRange && (probe.s < other.surfaceRange[0] - 2.6 || probe.s > other.surfaceRange[1] + 2.6)) continue;
      if (probe.distance >= other.width / 2 + 1.85) continue;
      const sec = obBridgeSection(other, probe.s);
      const otherY = other.ramp ? obRampHeight(x, z, sec.y) : sec.y;
      if (Math.abs(otherY - h) < 2.6) return true;
    }
    return false;
  }

  private obSpan(chunk:typeof obBridgeChunks[number],origin:Vector3) {
    const {bridge,sections,from,to}=chunk,result:BodyRegion={colliders:[],triangles:0};
    const mesh=new Mesh(sections[0].x,sections[0].z);
    const at=(p:BridgeSection,u:number,v:number)=>{
      const x=p.x+p.nx*u,z=p.z+p.nz*u;
      return mesh.point(x,(bridge.ramp?obRampHeight(x,z,p.y):p.y)+v,z);
    };
    const edge=bridge.width/2,road=bridge.carriageway/2;
    const top=(a:BridgeSection,b:BridgeSection,l:number,r:number,v:number)=>mesh.quad(at(a,l,v),at(b,l,v),at(b,r,v),at(a,r,v));
    const wall=(a:BridgeSection,b:BridgeSection,u:number,low:number,high:number)=>mesh.quad(at(a,u,low),at(b,u,low),at(b,u,high),at(a,u,high));
    for(let i=1;i<sections.length;i++){
      const a=sections[i-1],b=sections[i];
      if(bridge.surfaceRange&&(a.s<bridge.surfaceRange[0]||b.s>bridge.surfaceRange[1]))continue;
      if(bridge.ramp&&a.y<=.065&&b.y<=.065)continue;
      if(bridge.lanes) {
        top(a,b,-road,road,0);
        if(a.s<from||b.s>to)continue;
        if(bridge.ramp) {
          if (a.y > .25 || b.y > .25) {
            for (const dir of [-1, 1]) {
              if (this.rampSideOpening(bridge, a, dir) || this.rampSideOpening(bridge, b, dir)) continue;
              const inner = dir * (edge - .18), outer = dir * edge;
              top(a, b, dir < 0 ? outer : inner, dir < 0 ? inner : outer, .18);
              wall(a, b, inner, 0, .18);
              wall(a, b, outer, -.45, 1.08);
            }
          }
        } else {
          for(const dir of [-1,1]){
            if(obSideOpening(bridge,a,dir)||obSideOpening(bridge,b,dir))continue;
            top(a,b,dir<0?-edge:road,dir<0?-road:edge,.115);
            wall(a,b,dir*road,0,.115);
            wall(a,b,dir*(edge-.14),.1,1.18);
            if(bridge.median)wall(a,b,dir*(bridge.median/2-.12),0,.52);
          }
        }
      }else if(bridge.id==='metro'){
        top(a,b,-edge,edge,0);
        top(a,b,-edge,edge,3.98);
        for(const dir of [-1,1])wall(a,b,dir*edge,-.46,3.98);
      }else{
        top(a,b,-edge,edge,0);
      }
      const da=obBridgeUnderside(bridge,a.s), db=obBridgeUnderside(bridge,b.s);
      mesh.quad(at(a,-edge,-da),at(a,edge,-da),at(b,edge,-db),at(b,-edge,-db));
    }
    this.install(mesh,result,origin);
    for(const pier of bridge.piers){
      if(pier.s<from||pier.s>=to)continue;
      const p=obBridgeSection(bridge,pier.s),top=p.y-.68;
      if(top<=pier.foot)continue;
      const yaw=Math.atan2(-p.nz,p.nx);
      result.colliders.push(this.physics.addGround({ center:{x:p.x-origin.x,y:(top+pier.foot)/2-origin.y,z:p.z-origin.z},
        size:{x:pier.width,y:top-pier.foot,z:pier.depth},rotation:{x:0,y:Math.sin(yaw/2),z:0,w:Math.cos(yaw/2)} }));
    }
    return result;
  }

  private railwayCourt(origin: Vector3) {
    const result: BodyRegion = { colliders: [], triangles: 0 }, mesh = new Mesh(-1500,-700);
    for (const points of [...stationCourtQuads().map(face=>face.points),...stationCourtRailQuads()]) {
      const [a,b,c,d]=points.map(p=>mesh.point(...p));
      mesh.quad(a,b,c,d);
    }
    this.install(mesh,result,origin);
    return result;
  }

  sync(focus: Vector3, origin: Vector3, vehicles: readonly Vector3[]) {
    const minX = Math.floor((focus.x - activeDistance) / cellSize), maxX = Math.floor((focus.x + activeDistance) / cellSize);
    const minZ = Math.floor((focus.z - activeDistance) / cellSize), maxZ = Math.floor((focus.z + activeDistance) / cellSize);
    const regional = this.region?.resident;
    for (const [id, tile] of regional ?? []) this.tiles.set(id, tile);
    for (const [id, tile] of this.tiles) {
      if (regional?.has(id)) continue;
      const bounds = tile.data.bounds;
      if (!vehicles.some(({ x, z }) => x >= bounds.minX - continuationDistance && x <= bounds.maxX + continuationDistance &&
          z >= bounds.minZ - continuationDistance && z <= bounds.maxZ + continuationDistance)) this.tiles.delete(id);
    }
    const extra = new Map<string, [number, number]>();
    for (const { x, z } of vehicles) {
      const left = Math.floor((x - continuationDistance) / cellSize), right = Math.floor((x + continuationDistance) / cellSize);
      const near = Math.floor((z - continuationDistance) / cellSize), far = Math.floor((z + continuationDistance) / cellSize);
      if (left >= minX && right <= maxX && near >= minZ && far <= maxZ) continue;
      for (let cx = left; cx <= right; cx++) for (let cz = near; cz <= far; cz++) {
        if (cx < minX || cx > maxX || cz < minZ || cz > maxZ) extra.set(`legacy/${cx}/${cz}`, [cx, cz]);
      }
    }
    const atLandmarks = ({ x, z }: Vector3) => Math.hypot(x - 170, z + 140) < 275;
    const landmarks = atLandmarks(focus) || vehicles.some(atLandmarks);
    const atMetro = ({ x, z }: Vector3) => streetMetroMouths.some(({line:[[mx,mz]]})=>
      Math.abs(x-mx)<105&&Math.abs(z-mz)<105);
    const metro = atMetro(focus) || vehicles.some(atMetro);
    const atCourt = ({x,z}: Vector3) => Math.hypot(x+1493,z+703)<163 || Math.hypot(x+1535,z+545)<145;
    const court = this.hasRailwayCourt && (atCourt(focus) || vehicles.some(atCourt));
    const chunks=obBridgeChunks.filter(chunk=>{
      const near=({x,z}:Vector3,r:number)=>x>=chunk.bounds.minX-r&&x<=chunk.bounds.maxX+r&&z>=chunk.bounds.minZ-r&&z<=chunk.bounds.maxZ+r;
      return near(focus,activeDistance)||vehicles.some(point=>near(point,continuationDistance));
    });
    const platforms = new Set<RailPlatform>();
    const railway = this.map.railway;
    const revision = this.region?.revision ?? 0;
    if (revision !== this.platformRev) {
      this.platformRev = revision;
      this.platformCovered = new WeakMap();
    }
    if (railway) {
      for (const point of [focus,...vehicles]) {
        const {x,z} = point;
        const radius = point === focus ? activeDistance : continuationDistance;
        for (let ix=Math.floor((x-radius)/railTileSize); ix<=Math.floor((x+radius)/railTileSize); ix++) {
          for (let iz=Math.floor((z-radius)/railTileSize); iz<=Math.floor((z+radius)/railTileSize); iz++) {
            for (const platform of railway.platformTiles.get(`${ix},${iz}`) ?? []) {
              if (platforms.has(platform)) continue;
              let covered = this.platformCovered.get(platform);
              if (covered === undefined) {
                covered = platform.polygon.some(p => this.map.covered(p.x, p.z));
                this.platformCovered.set(platform, covered);
              }
              if (covered) platforms.add(platform);
            }
          }
        }
      }
    }
    const signature = `${minX},${maxX},${minZ},${maxZ},${landmarks},${metro},${court},${revision},${[...this.tiles.keys()].sort()},${[...extra.keys()].sort()},${chunks.map(chunk=>chunk.id)},${[...platforms].map(platform=>platform.id).sort()}`;
    if (signature === this.last) return;
    this.last = signature;
    this.stats.rebuilds++;
    const wanted = new Set<string>();
    const retain = (key: string, create: () => BodyRegion) => {
      wanted.add(key);
      if (!this.active.has(key)) this.active.set(key, create());
    };
    for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++) {
      if (this.legacy((x + 0.5) * cellSize, (z + 0.5) * cellSize))
        retain(`legacy/${x}/${z}`, () => this.oldSurface(x, z, origin));
    }
    for (const [key, [x, z]] of extra) {
      if (this.legacy((x + 0.5) * cellSize, (z + 0.5) * cellSize)) retain(key, () => this.oldSurface(x, z, origin));
    }
    if (landmarks) retain('landmarks', () => this.landmarks(origin));
    if (metro) retain('metro', () => this.metro(origin));
    for(const chunk of chunks)retain('ob/'+chunk.id,()=>this.obSpan(chunk,origin));
    for (const platform of platforms) retain(`rail-platform/${platform.id}/${revision}`, () => this.railPlatform(platform,origin));
    if (court) retain('railway-court', () => this.railwayCourt(origin));
    for (const tile of this.tiles.values()) {
      retain(tile.id,()=>this.tileSurface(tile,origin));
      if(tile.seamBuildings?.length)retain(tile.id+'/walls/'+tile.footprintSignature,()=>this.seamWalls(tile,origin));
    }
    for (const [key, region] of this.active) if (!wanted.has(key)) {
      region.colliders.forEach(collider => this.physics.removeTerrain(collider));
      this.active.delete(key);
    }
    this.stats.colliders = 0;
    this.stats.triangles = 0;
    this.stats.retainedTiles = this.tiles.size - (regional?.size ?? 0);
    for (const data of this.active.values()) {
      this.stats.colliders += data.colliders.length;
      this.stats.triangles += data.triangles;
    }
  }

  rebase(delta: Vector3) {
    if (!delta.x && !delta.y && !delta.z) return;
    for (const region of this.active.values()) {
      for (const collider of region.colliders) {
        const t = collider.translation();
        collider.setTranslation({ x: t.x + delta.x, y: t.y + delta.y, z: t.z + delta.z });
      }
    }
  }

  clear() {
    for (const region of this.active.values()) region.colliders.forEach(collider => this.physics.removeTerrain(collider));
    this.active.clear();
    this.oldSurfaceCache.clear();
    this.last = '';
  }
}
