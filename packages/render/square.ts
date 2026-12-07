import { createSouthernLamps } from './weather/southern-lamps';
import { vazModelAt } from '../simulation/vaz-profiles';
import { flightCamera } from './flight-camera';
import {podorozhnikKiosk,kioskCollisionBoxes} from '../world/centre-kiosk';
import { makeMi2, parkedMi2CameraOpen } from './mi2';
import { parkedMi2, operaApron, type AircraftState } from '../simulation/aircraft';
import { cityAirspace } from '../world/airspace';
import { frameProfile, createGpuTimer, observeDrawCalls } from '../diagnostics/frame-profile';
import * as T from 'three';
import { createEnvironment } from './weather/environment';
import type { VehicleEffectPose } from './weather/night-lights';
import { kalininaIsland } from '../world/kalinina-island';
import { northStreetFurniture, type NorthCorridor } from './north-street-furniture';
import { plazaEntranceWalk } from '../world/metro-entrances';
import polygonClipping from 'polygon-clipping';
import { metroRebuiltBuildingIds, metroStreetLevel, mouthRings, streetMetroMouths } from '../world/metro-entrances';
import { makeMetroMouth } from './metro-entrances';
import { regionalScene } from './regional-scene';
import { makeStationArchitecture } from './station-architecture';
import { makeOperaStreetDetails } from './opera-street-details';
import { makeStationStreet } from './station-street';
import { makeWaterfrontTerrain } from './waterfront-terrain';
import { makeWaterfrontBuildings } from './waterfront-buildings';
import { makeWaterfrontPark } from './waterfront-park';
import { waterfrontBuildingIds, waterfrontEventView, waterfrontProfile, winterWaterfrontBuildingIds } from '../world/waterfront';
import { stationGrain } from './station-mesh';
import { hasStationCorridor, stationCourtCut, vokzalRoadLanes } from '../world/station-corridor';
import { streetGroundColors, streetWaterColor, withFilteredRoadPaint, withGroundGrain,
  type StreetGroundTextures } from './street-ground-material';
import { frontagePaving, wayCover } from './street-cover';
import { avenueInfill, groundRectangle, intersects, legacyWaterY, roadJointRing, roadStripRing } from './surface-partition';
import type { RegionalWorld } from '../world/regional-world';
import { loadStreamedSquare, type DistrictZone } from '../world/streamed-square';
import { curbExtraWidth, memorialPlacement, operaApproach, operaApproachRing, operaPlacement, plazaPavingId, streetLevels } from '../world/street-levels';
import { makeDistrictDetail, setDistrictDetailVisibility } from './district-detail';
import { genericWindowAddress, markGenericWindowMaterial, type GenericWindowAddress } from './weather/generic-window-lighting';
import { buildGenericSurfaces, facadeBands, hiddenGenericBuildingIds } from './generic-buildings';
import { makePlazaLandscape } from './plaza-landscape';
import { makeCrownCaps, parkIds, parkPlanting } from './park-canopy';
import { makePlazaPaving } from './plaza-paving';
import { leninaStreet } from './lenina-street';
import { preloadFir, makeFir } from './conifers';
import { seatedCameraDepth, streetBenchSeats, type Seat, type SeatedPose } from '../simulation/seating';
import type { PublicTransitNetwork } from '../simulation/network-bus-routes';
import { createStopShelters } from './stop-shelters';
import { personClear, type PersonPoint } from '../simulation/people';
import { createCityPeople } from '../simulation/people-city';
import { createPeopleRenderer } from './city-people';
import { createMaturePedestrian } from './mature-pedestrian';
import { createChaseCamera } from './chase-camera';
import { carCockpit, carDriverGeometry, loadZhiguli } from './zhiguli';
import { bakeBusDriver, busCockpit, createPassengerScene } from './passenger-scene';
import { createTramScene, tramCameraOpen } from './tram-scene';
import { loadKtm5 } from './ktm5';
import { createRailTrainScene, railPassengerView } from './rail-passenger-view';
import type { RailRideFrame } from '../simulation/rail-boarding';
import type { RailTrainFrame } from '../simulation/rail-service';
import { railStock } from '../world/rail-stock';
import { bakeTramPassenger, createTramSeatFit, measureTramSeat } from './tram-seat';
import type { TramFrame, TramRideFrame } from '../simulation/tram';
import { driverDoorReach, planTrafficDriverExit, type presentDriverExit } from '../simulation/car-takeover';
import { vehicleFootprint, type DrivePose, type DrivingFrame, type DrivingObstacle } from '../simulation/driving';
import type { StreetCharacterFrame } from '../simulation/street-character';
import type { PassengerPresentation, PassengerNetwork } from '../simulation/passenger';
import type { ScheduledBusFrame } from '../simulation/scheduled-buses';
import { createPedestrianContact, type PedestrianFall } from '../simulation/pedestrian-contact';
import type { CityRigidPhysics } from '../simulation/city-rigid-physics';
import { nearbyFeatures } from './nearby-features';

type District = Awaited<ReturnType<typeof loadStreamedSquare>>;
interface CityOptions {
  district: District;
  region?: RegionalWorld;
  physics?: CityRigidPhysics;
  takeoverFixture?: boolean;
  pocket: StreetMap;
  network: PassengerNetwork;
  publicTransit?: PublicTransitNetwork;
  northCorridor?: NorthCorridor;
  signal?: AbortSignal;
  onAssembly?: (loaded: number, total: number) => void;
  onAssets?: (kind: 'textures' | 'models', loaded: number, total: number) => void;
}
interface Activity {
  aircraft?: AircraftState;
  driving: DrivingFrame; car: DrivingFrame; passenger: PassengerPresentation; pocket: boolean; grid: DistrictZone;
  scheduledBuses: readonly ScheduledBusFrame[];
  trams?: readonly TramFrame[];
  tramRide?: TramRideFrame;
  railRide?: RailRideFrame;
  railTrains?: readonly RailTrainFrame[];
  starterCar?: DrivingFrame;
  acquiredCars?: readonly { index: number; frame: DrivingFrame; parked?: boolean }[];
  departingDriver?: ReturnType<typeof presentDriverExit>;
  pedestrianFall?: PedestrianFall;
  pedestrianPhysics?: ReturnType<CityRigidPhysics['pedestrianFrame']>;
  streetCharacters?: ReadonlyMap<string, StreetCharacterFrame>;
}

import type { SurveyView } from '../world/survey';
import { JUMP_DURATION, walkerFeetHeight, walkerFlightTime, type Walker } from '../simulation/walk';
import { fromTrafficLocal, starterDeck, trafficDeck } from '../simulation/traffic-car-body';
import { makeOpera, makeMonument } from './landmarks';
import { makeStreetProps } from './street-props';
import { centralAvenuePavement, hasCentralLaneMarkings, makeRoadscape } from './roadscape';
import { makeObBridges } from './ob-bridges';
import { makeRailInfrastructure } from './rail-infrastructure';
import { ownsCityRailTrack } from '../world/city-rail-infrastructure';
import { historicBridgeExcluded, rebuiltObSpan } from '../world/ob-bridges';
import { advanceWalkLink, confirmedCrossings, crossingClear, walkLine, type WalkLine } from '../world/pedestrian-crossings';
import { createPedestrian, loadCivilianModel } from './pedestrian';
import {
  OPERA_ID,
  insideSurface,
  polyBounds,
  segmentDistance,
  StreetMap,
  type Point,
  type Surface,
  type Square,
  type Way,
} from '../world/area';

const UP = new T.Vector3(0, 1, 0);
function rng(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
function photo(loader: T.TextureLoader, name: string, repeat = false) {
  const tex = loader.load(import.meta.env.BASE_URL + 'scenery/' + name);
  tex.colorSpace = T.SRGBColorSpace;
  if (repeat) {
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.anisotropy = 4;
  }
  return tex;
}
const batchCellSize = 512;

class Batch {
  private readonly cells = new Map<string, { positions: number[]; uv: number[]; rooms: number[] }>();
  cutouts: {ring:Point[];bounds:ReturnType<typeof polyBounds>}[] = [];
  constructor(public material: T.Material) {}
  tri(a: number[], b: number[], c: number[], u: number[], v: number[], w: number[], room?: GenericWindowAddress) {
    // Assign the whole triangle to one spatial batch. Its complete bounds are
    // retained, even when an edge extends across the nominal cell boundary.
    const x = Math.floor((a[0] + b[0] + c[0]) / (3 * batchCellSize));
    const z = Math.floor((a[2] + b[2] + c[2]) / (3 * batchCellSize));
    const id = x + '/' + z;
    let cell = this.cells.get(id);
    if (!cell) this.cells.set(id, cell = { positions: [], uv: [], rooms: [] });
    cell.positions.push(...a, ...b, ...c);
    cell.uv.push(...u, ...v, ...w);
    if (room) cell.rooms.push(...room, ...room, ...room);
  }
  quad(a: number[], b: number[], c: number[], d: number[], width: number, height: number) {
    this.tri(a, b, c, [0, 0], [width, 0], [width, height]);
    this.tri(a, c, d, [0, 0], [width, height], [0, height]);
  }
  async finish(group: T.Group, name: string, yieldIfBusy: YieldIfBusy, shadow = false) {
    for (const { positions, uv, rooms } of this.cells.values()) {
      const pause = yieldIfBusy();
      if (pause) await pause;
      const geometry = new T.BufferGeometry();
      geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      if (rooms.length) geometry.setAttribute('buildingWindow', new T.Float32BufferAttribute(rooms, 3));
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      const mesh = new T.Mesh(geometry, this.material);
      mesh.name = name;
      mesh.receiveShadow = true;
      mesh.castShadow = shadow;
      group.add(mesh);
    }
    this.cells.clear();
  }
}
function flat(batch: Batch, rings: Point[][], y: number, scale: number) {
  if(batch.cutouts.length){
    const b=polyBounds(rings[0]);
    const holes=batch.cutouts.filter(({bounds:q})=>b.minX<q.maxX&&b.maxX>q.minX&&b.minZ<q.maxZ&&b.maxZ>q.minZ);
    if(holes.length){
      for(const part of polygonClipping.difference(rings,...holes.map(h=>[h.ring]))) flatPiece(batch,part,y,scale);
      return;
    }
  }
  flatPiece(batch,rings,y,scale);
}
function flatPiece(batch: Batch, rings: Point[][], y: number, scale: number) {
  const loops = rings.map((r) =>
    r
      .filter((p, i) => i === 0 || p[0] !== r[i - 1][0] || p[1] !== r[i - 1][1])
      .map((p) => new T.Vector2(...p)),
  );
  for (const r of loops) if (r.length > 2 && r[0].equals(r[r.length - 1])) r.pop();
  const triangles = T.ShapeUtils.triangulateShape(loops[0], loops.slice(1));
  const pts = loops.flat();
  for (const indices of triangles) {
    const [a, b, c] = indices.map((i) => pts[i]);
    const [p, q] = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0 ? [c, b] : [b, c];
    batch.tri(
      [a.x, y, a.y],
      [p.x, y, p.y],
      [q.x, y, q.y],
      [a.x / scale, a.y / scale],
      [p.x / scale, p.y / scale],
      [q.x / scale, q.y / scale],
    );
  }
}
function stripe(batch: Batch, a: Point, b: Point, width: number, y: number) {
  const ring=roadStripRing(a,b,width);
  if (ring) flat(batch,[ring],y,3);
}
function drawWay(batch: Batch, way: Way, y: number, curb?: Batch) {
  const half=way.width/2, lip=curbExtraWidth/2;
  for (let i = 1; i < way.points.length; i++) {
    const a=way.points[i-1], b=way.points[i];
    stripe(batch,a,b,way.width,y);
    if (!curb) continue;
    const length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if (length < .01) continue;
    const nx=(a[1]-b[1])/length,nz=(b[0]-a[0])/length;
    for (const sign of [-1,1]) {
      const at=([x,z]:Point,d:number):Point=>[x+sign*nx*d,z+sign*nz*d];
      flat(curb,[[at(a,half),at(b,half),at(b,half+lip),at(a,half+lip)]],streetLevels.curb,3);
    }
  }
  // The asphalt cap and curb ring share an edge at the bends.
  for (const [x, z] of way.points.slice(1, -1)) {
    const cap=roadJointRing(x,z,half);
    flat(batch, [cap], y, 3);
    if (curb) flat(curb,[roadJointRing(x,z,half+lip),cap],streetLevels.curb,3);
  }
}
const facadeLightMaps = new WeakMap<T.Texture, T.Texture>();
function facade(seed: number, base: string): T.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const glass = document.createElement('canvas');
  glass.width = c.width;
  glass.height = c.height;
  const mask = glass.getContext('2d')!;
  mask.fillStyle = 'black';
  mask.fillRect(0, 0, glass.width, glass.height);
  const random = rng(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 16000; i++) {
    ctx.fillStyle = random() > 0.48 ? 'rgba(252,246,218,.09)' : 'rgba(61,48,36,.09)';
    ctx.fillRect(random() * 512, random() * 256, 1 + random() * 3, 1);
  }
  for (let floor = 0; floor < 2; floor++) {
    const y = floor * 128;
    ctx.fillStyle = '#d3cbbb';
    ctx.fillRect(0, y + 119, 512, 3);
    ctx.fillStyle = 'rgba(57,54,52,.45)';
    ctx.fillRect(0, y + 122, 512, 3);
    for (let bay = 0; bay < 4; bay++) {
      const x = bay * 128 + 28;
      ctx.fillStyle = 'rgba(55,45,35,.30)';
      ctx.fillRect(x - 4, y + 20, 70, 88);
      ctx.fillStyle = '#d9d3c5';
      ctx.fillRect(x - 6, y + 15, 70, 88);
      const g = ctx.createLinearGradient(x, y + 22, x + 13, y + 99);
      g.addColorStop(0, '#374d59');
      g.addColorStop(0.48, '#74909b');
      g.addColorStop(0.56, '#5c7177');
      g.addColorStop(1, random() > 0.5 ? '#34474b' : '#7d8079');
      ctx.fillStyle = g;
      ctx.fillRect(x, y + 22, 58, 73);
      ctx.fillStyle = random() > 0.5 ? '#bbb8ad' : '#e0d6bc';
      ctx.fillRect(x + 27, y + 22, 3, 73);
      ctx.fillRect(x, y + 44, 58, 3);
      mask.fillStyle = '#d4d4d4';
      mask.fillRect(x, y + 22, 58, 73);
      mask.fillStyle = 'black';
      mask.fillRect(x + 27, y + 22, 3, 73);
      mask.fillRect(x, y + 44, 58, 3);
      ctx.fillStyle = '#5e625c';
      ctx.fillRect(x - 6, y + 100, 70, 3);
    }
  }
  const t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  const light = new T.CanvasTexture(glass);
  light.wrapS = light.wrapT = T.RepeatWrapping;
  light.colorSpace = T.SRGBColorSpace;
  facadeLightMaps.set(t, light);
  return t;
}
type YieldIfBusy = () => Promise<void> | undefined;

async function addBuildings(group: T.Group, world: Square, loader: T.TextureLoader, yieldIfBusy: YieldIfBusy,
  replacements: ReadonlySet<string> = new Set(), wallMaps?: readonly T.CanvasTexture[]) {
  const brick = new Batch(
    new T.MeshLambertMaterial({ map: photo(loader, 'nsk-brick.webp', true), side: T.DoubleSide }),
  );
  const walls = ['#c6ad87', '#c1bbaa', '#ae8672', '#bcc0bc', '#cbae92'].map(
    (col, i) => {
      const map = wallMaps?.[i] ?? facade(i + 729, col);
      return new Batch(markGenericWindowMaterial(new T.MeshLambertMaterial({ map, side: T.DoubleSide,
        emissiveMap: facadeLightMaps.get(map), emissiveIntensity: 0 })));
    },
  );
  const roofs = new Batch(new T.MeshLambertMaterial({ color: 0x858982, side: T.DoubleSide }));
  const trim = new Batch(new T.MeshLambertMaterial({ color: 0xbfb8a8, side: T.DoubleSide }));
  const hidden=hiddenGenericBuildingIds(world.buildings,replacements);
  const work = buildGenericSurfaces(world.buildings, hidden);
  let item = work.next();
  while (!item.done) {
    const pause = yieldIfBusy();
    if (pause) await pause;
    item = work.next();
  }
  const surfaces = item.value;
  for(const w of surfaces.walls){
    const pause = yieldIfBusy();
    if (pause) await pause;
    const [ax,az]=w.a,[bx,bz]=w.b,dx=bx-ax,dz=bz-az;
    const x0=ax+w.start*dx,z0=az+w.start*dz,x1=ax+w.end*dx,z1=az+w.end*dz;
    const room = genericWindowAddress(w.id, w.kind, w.part, w.a, w.b);
    for(const band of facadeBands(w)){
      const target=band.kind==='brick'?brick:band.kind==='trim'?trim:walls[w.index%walls.length];
      const {lo,hi,u0,u1,v0,v1}=band;
      target.tri([x0,lo,z0],[x1,lo,z1],[x1,hi,z1],[u0,v0],[u1,v0],[u1,v1],band.kind === 'wall' ? room : undefined);
      target.tri([x0,lo,z0],[x1,hi,z1],[x0,hi,z0],[u0,v0],[u1,v1],[u0,v1],band.kind === 'wall' ? room : undefined);
    }
  }
  for (const roof of surfaces.roofs) {
    const pause = yieldIfBusy();
    if (pause) await pause;
    flat(roofs, roof.rings, roof.height, 4);
  }
  for (const batch of [...walls, roofs, trim, brick])
    await batch.finish(group, 'Generic buildings', yieldIfBusy, true);
}
async function addGround(group: T.Group, world: Square, loader: T.TextureLoader, yieldIfBusy: YieldIfBusy,
  textures:StreetGroundTextures) {
  const mat = (color: number, map?: T.Texture) =>
    new T.MeshLambertMaterial({ color, map: map ?? null, side: T.DoubleSide });
  const {grass,asphalt,paving}=textures;
  const core = new Batch(withGroundGrain(mat(streetGroundColors.soil),asphalt)),
    garden = new Batch(withGroundGrain(mat(streetGroundColors.park),grass)),
    woodland = new Batch(withGroundGrain(mat(streetGroundColors.wood),grass)),
    lawn = new Batch(withGroundGrain(mat(streetGroundColors.grass),grass)),
    soil = new Batch(withGroundGrain(mat(streetGroundColors.soil),asphalt));
  const yard = new Batch(mat(0xf0ede4, paving)),
    frontage = new Batch(mat(0xe0dbd0, paving)),
    river = new Batch(new T.MeshBasicMaterial({color:streetWaterColor,side:T.DoubleSide,userData:{nightTint:true}})),
    parked = new Batch(mat(0xa6a6a1, asphalt)),
    street = new Batch(mat(0xbbbcb9, asphalt)),
    curb = new Batch(mat(0xcfc6ad)),
    walk = new Batch(mat(0xf0ede4, paving)),
    paint = new Batch(withFilteredRoadPaint(mat(0xd8d4c0),.13));
  for(const receiver of [walk,yard,frontage])receiver.material.userData.roadReceiver=true;
  street.material.userData.wetDarkening = .26;
  parked.material.userData.wetDarkening = .21;
  if (world.buildings.some(b => b.id === OPERA_ID)) {
    const {x,z,yaw,width,depth} = operaApron;
    const corners: Point[] = [[-1,-1],[-1,1],[1,1],[1,-1]].map(([i,j]) => [
      x + i*width/2*Math.cos(yaw) + j*depth/2*Math.sin(yaw),
      z - i*width/2*Math.sin(yaw) + j*depth/2*Math.cos(yaw),
    ]);
    flat(parked,[corners],streetLevels.base+.014,4);
  }
  const cellGrid = world.playableCells;
  const mouths=streetMetroMouths.filter(site=>{const [x,z]=site.line[0],b=world.bounds;return x>=b.minX&&x<=b.maxX&&z>=b.minZ&&z<=b.maxZ;});
  const cutouts=mouths.flatMap(site=>mouthRings(site).map(ring=>({ring,bounds:polyBounds(ring)})));
  const railway=hasStationCorridor(world);
  const railwayPaving=railway ? new Batch(mat(0xabaaa3,stationGrain('plaza'))) : undefined;
  if(railway)cutouts.push({ring:stationCourtCut,bounds:polyBounds(stationCourtCut)});
  const bank=waterfrontProfile(world);
  const landCuts=bank ? [...cutouts,{ring:bank.ring,bounds:bank.bounds}] : cutouts;
  for(const bucket of [core,garden,woodland,lawn,soil,yard,frontage,parked,street,curb,walk,paint])bucket.cutouts=landCuts;
  river.cutouts=cutouts;
  if(railwayPaving)railwayPaving.cutouts=cutouts;
  const avenue=centralAvenuePavement(world);
  const underAvenue=avenue.length>3 ? [...landCuts,{ring:avenue,bounds:polyBounds(avenue)}] : landCuts;
  // The road ribbons and the partitioned infill own this whole outline.
  // An underlying coloured sheet can win a shallow depth comparison.
  for(const bucket of [core,garden,woodland,lawn,soil,yard,frontage,parked,curb])bucket.cutouts=underAvenue;
  for(const mouth of mouths)group.add(makeMetroMouth(mouth));
  const baseRects = cellGrid ? cellGrid.ids.map(id => {
    const [ix,iz] = id.slice(1).split('_').map(Number), size=cellGrid.size;
    return {minX:ix*size,minZ:iz*size,maxX:(ix+1)*size,maxZ:(iz+1)*size};
  }) : [world.bounds];
  // A narrow underlay catches grazing rays at the 5 cm difference between the
  // lowered district base and the regional terrain along the grid line.
  const cellIds=new Set(cellGrid?.ids);
  const waters=world.surfaces.filter(surface=>surface.kind==='water')
    .map(surface=>({rings:surface.rings,bounds:polyBounds(surface.rings[0])}));
  function floorRect(minX:number,minZ:number,maxX:number,maxZ:number,ownsWater=false) {
    const rect=groundRectangle(minX,minZ,maxX,maxZ);
    const [first,...nearby]=waters.filter(w=>intersects(w.bounds,{minX,minZ,maxX,maxZ})).map(w=>w.rings);
    if (!first) {
      flat(core,rect,streetLevels.base,3.1);
      return;
    }
    const wet=polygonClipping.intersection(rect,polygonClipping.union(first,...nearby));
    for (const dry of polygonClipping.difference(rect,wet)) flat(core,dry,streetLevels.base,3.1);
    if (ownsWater) for (const part of wet) flat(river,part,legacyWaterY,3);
  }
  for (const {minX,minZ,maxX,maxZ} of baseRects) {
    floorRect(minX,minZ,maxX,maxZ,true);
    if (!cellGrid) continue;
    const x=minX/cellGrid.size,z=minZ/cellGrid.size, lip=2.25;
    if (!cellIds.has(`c${x-1}_${z}`)) floorRect(minX-lip,minZ,minX,maxZ);
    if (!cellIds.has(`c${x+1}_${z}`)) floorRect(maxX,minZ,maxX+lip,maxZ);
    if (!cellIds.has(`c${x}_${z-1}`)) floorRect(minX,minZ-lip,maxX,minZ);
    if (!cellIds.has(`c${x}_${z+1}`)) floorRect(minX,maxZ,maxX,maxZ+lip);
    for (const dx of [-1,1]) for (const dz of [-1,1]) {
      if (cellIds.has(`c${x+dx}_${z}`) || cellIds.has(`c${x}_${z+dz}`) || cellIds.has(`c${x+dx}_${z+dz}`)) continue;
      const px=dx<0 ? minX : maxX, pz=dz<0 ? minZ : maxZ;
      floorRect(px+(dx<0 ? -lip : 0),pz+(dz<0 ? -lip : 0),px+(dx>0 ? lip : 0),pz+(dz>0 ? lip : 0));
    }
  }
  for (const patches of frontagePaving(world)) {
    const pause = yieldIfBusy();
    if (pause) await pause;
    for (const patch of patches) flat(frontage,[patch],streetLevels.base+.014,3.1);
  }
  const sorted = [...world.surfaces].sort(
    (a, b) =>
      ['water', 'park', 'wood', 'grass', 'parking', 'paving', 'memorial'].indexOf(a.kind) -
      ['water', 'park', 'wood', 'grass', 'parking', 'paving', 'memorial'].indexOf(b.kind),
  );
  for (const s of sorted) {
    const pause = yieldIfBusy();
    if (pause) await pause;
    if (railwayPaving && s.id==='relation/4106721') {
      flat(railwayPaving,s.rings,streetLevels.path+.001,3.1);
      continue;
    }
    if (s.id === plazaPavingId) {
      group.add(makePlazaPaving(s, photo(loader, 'plaza-slabs.webp', true),
        photo(loader, 'plaza-bond.webp', true), photo(loader, 'square-stone.jpg', true)));
      continue;
    }
    const batches: Record<string, [Batch, number, number]> = {
      park: [garden, streetLevels.park, 2.2],
      wood: [woodland, streetLevels.wood, 2],
      grass: [lawn, streetLevels.grass, 2.2],
      parking: [parked, streetLevels.parking, 3],
      paving: [yard, streetLevels.paving, 3.1],
    };
    const cfg = batches[s.kind];
    if (cfg) flat(cfg[0], s.rings, cfg[1], cfg[2]);
  }
  if (world.buildings.some((building) => building.id === OPERA_ID)) flat(walk, [operaApproachRing], operaApproach.height, 3);
  for (const part of avenueInfill(avenue,world.roads)) flat(street,part,streetLevels.road,3);
  // The same materials can own a tagged road at the road elevation.
  for(const bucket of [lawn,soil])bucket.cutouts=cutouts;
  const cover={asphalt:street,paving:walk,soil,grass:lawn};
  for (const way of world.roads) {
    const pause = yieldIfBusy();
    if (pause) await pause;
    if ((way.layer ?? 0) < 0 || rebuiltObSpan(way.id) || historicBridgeExcluded(way.id)) continue;
    drawWay(cover[wayCover(way,false)], way, streetLevels.road, curb);
    if (railway && vokzalRoadLanes.has(way.id)) continue;
    if (!['primary', 'secondary', 'tertiary'].includes(way.kind)) continue;
    for (let i = 1; i < way.points.length; i++) {
      const a = way.points[i - 1],
        b = way.points[i],
        dx = b[0] - a[0],
        dz = b[1] - a[1],
        len = Math.hypot(dx, dz);
      for (let t = 2; t < len - 4; t += 10) {
        if (hasCentralLaneMarkings(way, [a[0] + dx * (t + 1.5) / len, a[1] + dz * (t + 1.5) / len])) continue;
        stripe(
          paint,
          [a[0] + (dx * t) / len, a[1] + (dz * t) / len],
          [a[0] + (dx * (t + 3)) / len, a[1] + (dz * (t + 3)) / len],
          0.13,
          0.067,
        );
      }
    }
  }
  // Preserve mapped pedestrian connections while assigning the visible
  // carriageway to the road surface.
  for(const bucket of [street,walk,lawn,soil])bucket.cutouts=underAvenue;
  for (const path of world.paths) {
    const pause = yieldIfBusy();
    if (pause) await pause;
    if ((path.layer ?? 0) >= 0 && !rebuiltObSpan(path.id)) drawWay(cover[wayCover(path,true)], path, streetLevels.path);
  }
  const lenina = leninaStreet(world.roads);
  street.cutouts=cutouts;
  for (const apron of lenina.aprons) flat(street, [apron], streetLevels.road, 3);
  for (const [a,b] of lenina.lines) stripe(paint, a, b, .085, .066);
  for (const bucket of [core, river, garden, woodland, yard, frontage, parked, street, walk, paint, lawn, soil])
    await bucket.finish(group, 'Ground and roads', yieldIfBusy);
  if(railwayPaving)await railwayPaving.finish(group,'Station forecourt ground',yieldIfBusy);
  const curbRims=new T.Group();
  curbRims.name='Street curb rims';
  await curb.finish(curbRims,'Curb rims',yieldIfBusy);
  group.add(curbRims);
  return curbRims;
}
function shadeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!,
    g = ctx.createRadialGradient(64, 64, 5, 64, 64, 64);
  g.addColorStop(0, 'rgba(26,34,28,.50)');
  g.addColorStop(0.56, 'rgba(29,38,33,.32)');
  g.addColorStop(1, 'rgba(41,44,35,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new T.CanvasTexture(c);
}
async function trees(group: T.Group, world: Square, map: StreetMap, loader: T.TextureLoader,
  planting: ReturnType<typeof parkPlanting>, yieldIfBusy: YieldIfBusy) {
  const random = rng(44132),
    chosen: { x: number; z: number; h: number; variant: number; diameter?: number; shade?: number }[] = [...planting.crowns];
  const studied = world.surfaces.filter(s => Object.values(parkIds).includes(s.id));
  if (planting.crowns.length) group.add(makeCrownCaps(planting.crowns, photo(loader, 'park-branches.webp')));
  for (const tree of leninaStreet(world.roads).trees) {
    if (map.open(tree.x, tree.z, .65)) chosen.push(tree);
  }
  const wood = world.surfaces.filter(
    (s) => s.kind === 'wood' || s.kind === 'grass' || s.kind === 'park',
  );
  const hardscape = nearbyFeatures(world.surfaces.filter(s => ['paving', 'parking', 'memorial'].includes(s.kind)),
    s => polyBounds(s.rings[0]));
  const woods = nearbyFeatures(wood.filter(s => s.kind === 'wood'), s => polyBounds(s.rings[0]));
  const segments: { a: Point; b: Point; gap: number }[] = [];
  for (const [ways, clearance] of [[world.paths, 1.3], [world.roads, 2]] as const) {
    for (const way of ways) {
      const pause = yieldIfBusy();
      if (pause) await pause;
      for (let i = 1; i < way.points.length; i++) {
        segments.push({ a: way.points[i - 1], b: way.points[i], gap: way.width * 0.5 + clearance });
      }
    }
  }
  const nearbyWays = nearbyFeatures(segments, ({ a, b, gap }) => ({
    minX: Math.min(a[0], b[0]) - gap, maxX: Math.max(a[0], b[0]) + gap,
    minZ: Math.min(a[1], b[1]) - gap, maxZ: Math.max(a[1], b[1]) + gap,
  }));
  const noTrees = (x: number, z: number) =>
    Math.hypot(x-kalininaIsland.x,z-kalininaIsland.z)<53 ||
    (map.waterfront?.groundHeight(x,z)!==undefined && (map.waterfront.coordinate(x,z).side<12 || waterfrontEventView(x,z) || map.waterfront.stairwayAt(x,z,1.1))) ||
    hardscape(x, z).some(s => insideSurface(x, z, s)) ||
    nearbyWays(x, z).some(({ a, b, gap }) => distanceTo(x, z, a, b) < gap);
  for (const s of wood) {
    if (studied.includes(s)) continue;
    const b = polyBounds(s.rings[0]),
      spacing = s.kind === 'wood' ? 8 : s.kind === 'grass' ? 14 : 20;
    for (let x = b.minX + 2; x < b.maxX; x += spacing)
      for (let z = b.minZ + 2; z < b.maxZ; z += spacing) {
        const pause = yieldIfBusy();
        if (pause) await pause;
        const px = x + random() * spacing * 0.9,
          pz = z + random() * spacing * 0.9;
        if (
          s.kind === 'park' &&
          woods(px, pz).some(other => insideSurface(px, pz, other))
        )
          continue;
        if (studied.some(site => insideSurface(px, pz, site)) || planting.firs.some(f => Math.hypot(px - f[0], pz - f[1]) < 4)) continue;
        if (!insideSurface(px, pz, s) || !map.open(px, pz, 1.2) || noTrees(px, pz)) continue;
        if (chosen.some((q) => (px - q.x) ** 2 + (pz - q.z) ** 2 < 21)) continue;
        chosen.push({ x: px, z: pz, h: 7 + random() * 7, variant: random() > 0.53 ? 1 : 0 });
      }
  }
  const dummy = new T.Object3D(),
    plane = new T.PlaneGeometry(1, 1);
  plane.translate(0, 0.5, 0);
  const shadeMat = new T.MeshBasicMaterial({
    color: 0x182119,
    map: shadeTexture(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const shadows = new T.InstancedMesh(new T.PlaneGeometry(1, 1), shadeMat, chosen.length);
  chosen.forEach((p, i) => {
    dummy.position.set(p.x + p.h * 0.2, 0.09, p.z - p.h * 0.15);
    dummy.rotation.set(-Math.PI / 2, 0, 0.4);
    dummy.scale.set(p.h * 0.98, p.h * 0.63, 1);
    dummy.updateMatrix();
    shadows.setMatrixAt(i, dummy.matrix);
  });
  group.add(shadows);
  return [0, 1].map((v) => {
    const pts = chosen.filter((p) => p.variant === v);
    const mat = new T.MeshBasicMaterial({
      map: photo(loader, 'tree-' + (v + 1) + '.png'),
      alphaTest: 0.38,
      side: T.DoubleSide,
      color: 0xe5e4cb,
      userData: { nightTint: true },
    });
    const mesh = new T.InstancedMesh(plane, mat, pts.length);
    mesh.frustumCulled = false;
    group.add(mesh);
    pts.forEach((p, i) => mesh.setColorAt(i, new T.Color().setScalar(p.shade ?? (0.82 + random() * 0.18))));
    let prev = Infinity;
    return (yaw: number) => {
      if (Math.abs(prev - yaw) < 0.018) return;
      prev = yaw;
      pts.forEach((p, i) => {
        dummy.position.set(p.x, 0.08, p.z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(p.diameter ? p.diameter * 1.16 : p.h * .91, p.h, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    };
  });
}
function distanceTo(x: number, z: number, a: Point, b: Point) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
}
export async function createSquare(
  canvas: HTMLCanvasElement,
  map: StreetMap,
  survey: SurveyView | null,
  options: CityOptions,
) {
  const assemblySteps = 12;
  let assembled = 0;
  let sliceStarted = performance.now();
  let stepStarted = sliceStarted;
  async function yieldToBrowser() {
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    options.signal?.throwIfAborted();
    sliceStarted = performance.now();
  }
  const yieldIfBusy = () => performance.now() - sliceStarted >= 12 ? yieldToBrowser() : undefined;
  async function assembledStep(name: string) {
    performance.measure('nsk:assembly:' + name, { start: stepStarted, end: performance.now() });
    options.onAssembly?.(++assembled, assemblySteps);
    await yieldToBrowser();
    stepStarted = sliceStarted;
  }
  options.onAssembly?.(0, assemblySteps);
  const world = map.data,
    scene = new T.Scene(),
    camera = new T.PerspectiveCamera(56, 1, 0.15, 1400);
  // The flight range reaches kilometres while street overlays are millimetres apart.
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power',
    logarithmicDepthBuffer: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.setClearColor(0xbacbd3);
  const manager = new T.LoadingManager(),
    loader = new T.TextureLoader(manager);
  let ready: () => void = () => {},
    fail: (e: Error) => void = () => {};
  const texturesReady = new Promise<void>((ok, no) => {
    ready = ok;
    fail = no;
  });
  // Keep the batch open across yields while new texture requests are registered.
  const registration = 'startup-texture-registration';
  let registered = false;
  manager.itemStart(registration);
  manager.onLoad = ready;
  manager.onError = (url) => fail(new Error('Texture: ' + url));
  manager.onProgress = (_url, loaded, total) => {
    if (registered) options.onAssets?.('textures', loaded - 1, total - 1);
  };
  void texturesReady.catch(() => {});
  const sky = photo(loader, 'sky.jpg');
  sky.mapping = T.EquirectangularReflectionMapping;
  scene.background = sky;
  scene.backgroundIntensity = 1.04;
  const environment = createEnvironment(scene, renderer, {
    ground:(x,z)=>map.elevation(x,z),
    ray:(p,d,r,id)=>options.physics?.lightRay(p,d,r,id)??r,
  });
  const root = new T.Group();
  const cityDetail = new T.Group();
  scene.add(root);
  root.add(cityDetail);
  const southernLamps=options.region&&createSouthernLamps(options.region,environment.registerOutdoorMaterial);
  if(southernLamps)root.add(southernLamps.group);
  const streetTextures={grass:photo(loader,'grass.jpg',true),asphalt:photo(loader,'asphalt.jpg',true),paving:photo(loader,'paving.jpg',true)};
  const regionalFacade = options.region && facade(731, '#bdb09c');
  const regional = options.region && regionalFacade && regionalScene(options.region, regionalFacade, streetTextures,
    { facadeLight: facadeLightMaps.get(regionalFacade), register: environment.registerOutdoorMaterial });
  if (regional) root.add(regional.root);
  const obBridges=makeObBridges(streetTextures.asphalt);
  cityDetail.add(obBridges.root);
  const railway=map.railway && makeRailInfrastructure(map.railway,ownsCityRailTrack);
  if (railway) root.add(railway.root);
  await assembledStep('renderer');
  const curbRims=await addGround(cityDetail, world, loader, yieldIfBusy,streetTextures);
  const bankPaving=map.waterfront ? photo(loader,'waterfront-paving.webp',true) : streetTextures.paving;
  const shoreTerrain=map.waterfront ? await makeWaterfrontTerrain(world,map.waterfront,streetTextures.grass,
    bankPaving,yieldIfBusy) : undefined;
  if(shoreTerrain)cityDetail.add(shoreTerrain.root);
  await assembledStep('district-ground');
  cityDetail.add(makeRoadscape(world, environment.addLamp));
  await assembledStep('roadscape');
  const detail = makeDistrictDetail(world, loader);
  cityDetail.add(detail.root, makePlazaLandscape(world), makeOperaStreetDetails(world, map));
  const station = hasStationCorridor(world) ? await makeStationArchitecture(world, map, yieldIfBusy, detail.replacedIds) : undefined;
  if (station) cityDetail.add(station.root,makeStationStreet(world,map,photo(loader,'station-court-stone.webp',true),streetTextures.paving,environment.addLamp));
  if (map.waterfront) cityDetail.add(makeWaterfrontBuildings(world,map),makeWaterfrontPark(map.waterfront,map,bankPaving));
  await assembledStep('district-detail');
  const replacedBuildings = new Set([...detail.replacedIds, ...metroRebuiltBuildingIds, ...(station?.replacedIds ?? [])]);
  if(map.waterfront)for(const id of [...waterfrontBuildingIds,...winterWaterfrontBuildingIds])replacedBuildings.add(id);
  const sharedFacadeMaps = ['#c6ad87', '#c1bbaa', '#ae8672', '#bcc0bc', '#cbae92'].map((col, i) => facade(i + 729, col));
  await addBuildings(cityDetail, world, loader, yieldIfBusy, replacedBuildings, sharedFacadeMaps);
  await assembledStep('district-buildings');
  const pocketRoot = new T.Group();
  await addGround(pocketRoot, options.pocket.data, loader, yieldIfBusy,streetTextures);
  await assembledStep('metro-neighborhood-ground');
  await addBuildings(pocketRoot, options.pocket.data, loader, yieldIfBusy, new Set(), sharedFacadeMaps);
  await assembledStep('metro-neighborhood-buildings');
  pocketRoot.visible = false;
  scene.add(pocketRoot);
  const airframe = makeMi2();
  const apronFloor = map.elevation(operaApron.x,operaApron.z);
  root.add(airframe.root);
  airframe.update(parkedMi2(apronFloor),0);
  const cameraAirspace = cityAirspace(map);
  const parked = (options.district.manifest as typeof options.district.manifest & {
    starterCar: {position: Point; headingDeg: number}
  }).starterCar;
  const [parkedX, parkedZ] = parked.position;
  const starterParking = { x: parkedX, z: parkedZ, groundHeight: map.elevation(parkedX, parkedZ),
    yaw: Math.PI - parked.headingDeg * Math.PI / 180 };
  const opera = makeOpera(photo(loader, 'opera-sheet-roofs.webp'));
  opera.position.set(operaPlacement.x, operaPlacement.y, operaPlacement.z);
  opera.rotation.y = operaPlacement.yaw;
  cityDetail.add(opera);
  const monument = makeMonument();
  monument.position.set(memorialPlacement.x, memorialPlacement.y, memorialPlacement.z);
  monument.rotation.y = memorialPlacement.yaw;
  cityDetail.add(monument);
  for (const g of [opera, monument])
    g.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.receiveShadow = true;
        o.castShadow = true;
      }
    });
  await assembledStep('landmarks');
  const planting = parkPlanting(world);
  await assembledStep('park-planting');
  const foliage = await trees(cityDetail, world, map, loader, planting, yieldIfBusy);
  await assembledStep('trees');
  let takeoverFixture: DrivePose | undefined;
  if (options.takeoverFixture) {
    const blocked = (x: number, z: number, radius: number) => !map.open(x, z, radius);
    const candidates = [8, 12, 16, 20].flatMap(radius => Array.from({ length: 8 }, (_, index) => {
      const radians = index * Math.PI / 4;
      return { x: parkedX + Math.cos(radians) * radius, z: parkedZ + Math.sin(radians) * radius, yaw: 0 };
    }));
    takeoverFixture = candidates.find(pose => {
      if (map.ground(pose.x, pose.z) === 'asphalt' ||
          vehicleFootprint(pose).some(disc => !map.drivingOpen(disc.x, disc.z, disc.radius))) return false;
      const door = fromTrafficLocal(pose, -1.65, 0.28);
      return driverDoorReach(door, pose, 'right', blocked) &&
        Boolean(planTrafficDriverExit(pose, 'right', door, blocked, []));
    });
    if (!takeoverFixture) throw new Error('Takeover browser fixture could not find accessible paving');
  }
  const props = await makeStreetProps(world, () => assembledStep('street-furniture'),
    (x, z, radius) => !map.ambientDrivingOpen(x, z, radius), options.physics, map, takeoverFixture);
  root.add(props.root);
  const shelters = createStopShelters((options.publicTransit?.stops ?? []).filter(stop =>
    stop.modes?.some(mode => mode === 'bus' || mode === 'tram' || mode === 'trolleybus')));
  root.add(shelters.group);
  let crossingPaths: readonly Way[] = [];
  const blocksShelter = (x: number, z: number) => !map.walkingOpen(x, z, Infinity, .15) ||
    map.ground(x, z) === 'asphalt' || metroStreetLevel(x, z) !== undefined ||
    plazaEntranceWalk.slice(1).some((b, i) => segmentDistance(x, z, plazaEntranceWalk[i], b) < 1.4) ||
    crossingPaths.some(path => path.points.slice(1).some((b, i) =>
      segmentDistance(x, z, path.points[i], b) < path.width / 2 + .3));
  const shelterGround = (x: number, z: number) => map.elevation(x, z);
  let northFurniture: ReturnType<typeof northStreetFurniture> | undefined;
  let northRequest:Promise<void>|undefined, northRetry = 0;
  const inNorthCorridor = (x:number,z:number) => z<=-340 && z>=-8300 && x>=-1500 && x<=4400;
  const syncNorthFurniture = (x:number,z:number) => {
    if(northFurniture) {
      const lamps = northFurniture.update(x,z,shelterGround,options.region?.revision);
      if (lamps) environment.setStreamedLamps(lamps);
      return;
    }
    if(!inNorthCorridor(x,z) || performance.now()<northRetry) return;
    if(northRequest)return northRequest;
    const url=(import.meta.env?.BASE_URL??'./')+'world/transit/north-corridor.json';
    const dataRequest = options.northCorridor ? Promise.resolve(options.northCorridor) : fetch(url).then(response=>{
      if(!response.ok)throw new Error('North corridor HTTP '+response.status);
      return response.json() as Promise<NorthCorridor>;
    });
    northRequest=dataRequest.then(data=>{
      northFurniture=northStreetFurniture(data,id=>Boolean(station && vokzalRoadLanes.has(id)));
      root.add(northFurniture.group);
      environment.registerEmissive(northFurniture.lampMaterial, 2.0);
    }).catch(error=>{
      console.warn('Northern street furniture unavailable',error);
      northRetry=performance.now()+30000;
    }).finally(()=>{northRequest=undefined;});
    return northRequest;
  };
  let shelterMap: Square | undefined;
  let streetSeats: readonly Seat[] = props.seats;
  const syncShelters = (x: number, z: number) => {
    const localMap = options.region?.localMap(x, z) ?? world;
    if (localMap !== shelterMap) {
      shelterMap = localMap;
      crossingPaths = localMap.paths.filter(path => path.footway === 'crossing' || path.kind === 'steps');
    }
    if (!shelters.update(x, z, localMap.roads, shelterGround, blocksShelter)) return;
    streetSeats = [...props.seats, ...shelters.placements.flatMap(shelter =>
      streetBenchSeats(shelter.benchX, shelter.benchZ, shelter.yaw, shelter.groundY))];
    const streetBoxes=shelters.placements.flatMap(placement=>placement.obstacles);
    if(Math.hypot(x-podorozhnikKiosk.x,z-podorozhnikKiosk.z)<180)streetBoxes.push(...kioskCollisionBoxes);
    options.physics?.syncStreetFurniture(streetBoxes);
  };
  await assembledStep('street-traffic');
  registered = true;
  manager.itemEnd(registration);
  let modelsLoaded = 0;
  options.onAssets?.('models', modelsLoaded, 6);
  const model = <T,>(job: Promise<T>) => job.then((value) => {
    options.onAssets?.('models', ++modelsLoaded, 6);
    return value;
  });
  const [actor, firPack, busDriver, carDriver, carAssets, ktm] = await Promise.all([
    model(createMaturePedestrian()), model(preloadFir()), model(createPedestrian(2)), model(createPedestrian(4)), model(loadZhiguli()), model(loadKtm5()), texturesReady,
  ]);
  options.signal?.throwIfAborted();
  actor.root.name = 'Player model';
  const transitStarted = performance.now();
  busDriver.root.name = 'Bus driver outside the cab';
  const civilian = await loadCivilianModel();
  const drivingPose = T.AnimationClip.findByName(civilian.animations, 'Sitting');
  if (!drivingPose) throw new Error('Civilian Sitting animation is missing.');
  props.installFleet(carAssets, carDriverGeometry(carDriver.root, drivingPose));
  const seatedDriver = bakeBusDriver(busDriver.root, drivingPose);
  const transport = createPassengerScene(options.network, busDriver.root,
    (dt, speed) => busDriver.update(dt, speed), seatedDriver);
  const trams = createTramScene(map, seatedDriver, bakeTramPassenger(busDriver.root, drivingPose), ktm);
  const trainScene = map.railway && createRailTrainScene(relative => import.meta.env.BASE_URL + relative,
    bakeTramPassenger(busDriver.root, drivingPose, .45));
  if (trainScene) root.add(trainScene.root);
  const tramSeatFit = createTramSeatFit(actor.root,'mature');
  let tramSeated = false;
  performance.measure('nsk:assembly:passenger-geometry', { start: transitStarted, end: performance.now() });
  await yieldToBrowser();
  transport.root.name = 'Public transport';
  scene.add(transport.root);
  scene.add(trams.root);
  root.add(carDriver.root);
  carDriver.root.visible = false;
  const grip = new T.Vector3();
  for (const [x,z,height] of planting.firs) {
    // The aerial fixes the footprint more tightly than the height of a mature leader.
    const tree = makeFir(firPack, height, x > 0 ? .68 : 1);
    tree.position.set(x,.08,z); tree.rotation.y=(x+z)*.71;cityDetail.add(tree);
  }
  scene.add(actor.root);
  const shadowMat = new T.MeshBasicMaterial({
    color: 0x182119,
    map: shadeTexture(),
    transparent: true,
    depthWrite: false,
  });
  const blob = new T.Mesh(new T.PlaneGeometry(1.35, 0.92), shadowMat);
  blob.rotation.x = -Math.PI / 2;
  scene.add(blob);
  const routes = world.paths.filter(
    (p) =>
      p.points.length >= 2 &&
      (p.layer ?? 0) >= 0 &&
      p.kind !== 'steps' &&
      p.footway !== 'crossing' &&
      p.points.some((v) => Math.hypot(v[0] - 108, v[1] + 135) < 125),
  );
  const walkers: {
    actor: Awaited<ReturnType<typeof createPedestrian>>;
    route: WalkLine;
    distance: number;
    dir: number;
    speed: number;
    phase?: 0 | 1;
    crossing?: string;
  }[] = [];
  for (const [i, way] of routes
    .filter((_, i) => i % 5 === 0)
    .slice(0, 4)
    .entries()) {
    const a = way.points[0],
      b = way.points[1];
    const route = walkLine([a, b]);
    if (route.length < 5 || [0, 0.25, 0.5, 0.75, 1].some((t) => {
      const { point } = route.at(t * route.length);
      return map.ground(...point) === 'asphalt' || !map.open(...point);
    })) continue;
    const npc = await createPedestrian(i + 1);
    root.add(npc.root);
    walkers.push({ actor: npc, route, distance: route.length * ((i * 0.31) % 1), dir: 1, speed: 0.83 + i * 0.06 });
  }
  for (const { path, phase } of confirmedCrossings(world)) {
    const npc = await createPedestrian(walkers.length + 1);
    root.add(npc.root);
    walkers.push({ actor: npc, route: walkLine(path.points), distance: 0, dir: 1, speed: 1.55, phase, crossing: path.id });
  }
  const footwayPedestrian = await createPedestrian(0);
  root.add(footwayPedestrian.root);
  // A real public footway from the standing plaza to the metro entrance.
  const entranceFootway = walkLine(plazaEntranceWalk);
  walkers.push({ actor: footwayPedestrian, route: entranceFootway, distance: entranceFootway.length * 0.17, dir: -1, speed: 1.12 });
  function walkerPosition(npc: (typeof walkers)[number], distance = npc.distance) {
    const { point: [x, z], yaw } = npc.route.at(distance);
    return { x, z, radius: 0.28, yaw: yaw + (npc.dir < 0 ? Math.PI : 0) };
  }
  const pedestrians = walkers.map((npc) => {
    const contact = createPedestrianContact();
    const pose = walkerPosition(npc);
    contact.reset(pose);
    return { ...npc, contact, yaw: pose.yaw, admitted: false };
  });
  const ambientIds = new Map(pedestrians.map((npc,index) => [npc, `ambient/${index}`]));
  let physicalPeople: ReadonlyMap<string, StreetCharacterFrame> = new Map();
  const walkerObstacles = pedestrians.map(npc => Object.defineProperty(npc.contact.obstacle, 'crossing', {
    get() {
      if (!npc.admitted || !npc.crossing || npc.distance <= 0 || npc.distance >= npc.route.length) return undefined;
      const { x, z } = walkerPosition(npc);
      return Math.hypot(npc.contact.position.x - x, npc.contact.position.z - z) < 0.85 ? npc.crossing : undefined;
    },
  }));
  let streetPlayer: PersonPoint | undefined;
  const activeWalkerObstacles = () => walkerObstacles.filter((_,i) => pedestrians[i].admitted);
  function admitWalkers(player: PersonPoint | undefined) {
    const crowd: PersonPoint[] = activeWalkerObstacles();
    if (player) crowd.push(player);
    for (const npc of pedestrians) {
      if (npc.admitted) continue;
      for (const shift of [0,.9,-.9,1.8,-1.8,2.7,-2.7,3.6,-3.6]) {
        const distance=Math.max(0,Math.min(npc.route.length,npc.distance+shift));
        const pose=walkerPosition(npc,distance);
        if (!personClear(pose,crowd,.78) || !map.open(pose.x,pose.z,.24)) continue;
        npc.distance=distance;
        npc.yaw=pose.yaw;
        npc.contact.reset(pose);
        npc.admitted=true;
        crowd.push(npc.contact.obstacle);
        break;
      }
    }
  }
  function trafficStep(dt: number, obstacles: readonly DrivingObstacle[]) {
    const trafficAt = frameProfile.stamp();
    props.step(dt, [...obstacles, ...walkerObstacles.filter((_, index) => pedestrians[index].admitted &&
      !physicalPeople.has(ambientIds.get(pedestrians[index])!))]);
    frameProfile.record('roadTraffic', trafficAt);
    const pedestriansAt = frameProfile.stamp();
    const vehicles = [...obstacles, ...props.getObstacles()];
    for (const npc of pedestrians) {
      if (!npc.admitted) continue;
      const { contact } = npc;
      const native = physicalPeople.get(ambientIds.get(npc)!);
      if (native) {
        contact.reset(native);
        npc.yaw = native.yaw;
        continue;
      }
      const anchor = walkerPosition(npc);
      const onRoute = Math.hypot(contact.position.x - anchor.x, contact.position.z - anchor.z) < 0.045;
      const next = onRoute && !contact.fall() ? advanceWalkLink(npc.route, npc.distance, npc.dir * npc.speed * dt,
        npc.phase === undefined || (props.isWalkGreen(npc.phase, npc.route.length / npc.speed) && crossingClear(npc.route, npc.distance, vehicles))) : npc.distance;
      const target = walkerPosition(npc, next);
      const startOpen = map.open(contact.position.x, contact.position.z, contact.obstacle.radius);
      contact.advance(dt, target, onRoute ? npc.speed : 1.8, vehicles,
        (x, z) => (map.open(x, z, contact.obstacle.radius) ||
          (!startOpen && Math.hypot(x - target.x, z - target.z) < Math.hypot(contact.position.x - target.x, contact.position.z - target.z))) &&
          (!streetPlayer || personClear({x,z},[streetPlayer],.64,contact.position)));
      const { x: vx, z: vz } = contact.velocity;
      if (!contact.fall() && Math.hypot(vx, vz) > 0.1) npc.yaw = Math.atan2(vx, vz);
      if (next === npc.distance || Math.hypot(contact.position.x - target.x, contact.position.z - target.z) > 1e-5) continue;
      npc.distance = next;
      if (next === 0 || next === npc.route.length) npc.dir *= -1;
    }
    frameProfile.record('pedestrianSimulation', pedestriansAt);
  }
  const managedPeople = createCityPeople(options.network,{
    open(x,z,streetDoor) {
      return map.walkingOpen(x,z,map.elevation(x,z),.16) && (streetDoor || map.ground(x,z) !== 'asphalt');
    },
    elevation(x,z) { return map.elevation(x,z); },
  });
  const peopleRoot=new T.Group();
  peopleRoot.name='Managed city travellers';
  scene.add(peopleRoot);
  const peopleRenderer=createPeopleRenderer(peopleRoot,Math.max(0,Math.min(8,16-pedestrians.length)));
  const chase = createChaseCamera();
  const pilotCamera=flightCamera();
  let renderedDriverCarrier: T.Matrix4 | undefined;
  const surveyOrtho = survey ? new T.OrthographicCamera(-1,1,1,-1,.05,3000) : null;
  const target = new T.Vector3();
  environment.registerOutdoorMaterials(root);
  environment.registerOutdoorMaterials(pocketRoot);
  environment.registerOutdoorMaterials(transport.root);
  environment.registerOutdoorMaterials(trams.root);
  for (const material of trams.emissiveMaterials) environment.registerEmissive(material, material.emissiveIntensity + .8);
  const effects: VehicleEffectPose[] = [];
  const environmentFocus = new T.Vector3();
  const underground = new T.Color(0x202728);
  const trafficFrustum = new T.Frustum();
  const projectionView = new T.Matrix4();
  let gpuTimer: ReturnType<typeof createGpuTimer> | null | undefined;
  let lastGrid: DistrictZone | undefined;
  let lastW = 0,
    lastH = 0;
  const sharedRegionalTextures = new Set<T.Texture>([
    sky, streetTextures.grass, streetTextures.asphalt, streetTextures.paving,
    ...(regionalFacade ? [regionalFacade, ...(facadeLightMaps.get(regionalFacade) ? [facadeLightMaps.get(regionalFacade)!] : [])] : []),
  ]);
  function syncCityDetail(position: T.Vector3, far: number) {
    const { minX, maxX, minZ, maxZ } = world.bounds;
    const distance = Math.hypot(Math.max(minX - position.x, position.x - maxX, 0),
      Math.max(minZ - position.z, position.z - maxZ, 0));
    const visible = distance <= Math.max(8_000, far + 1_000);
    if (visible === cityDetail.visible) return;
    cityDetail.visible = visible;
    if (visible) return;
    // Three can reupload the CPU copies on a return to the city. Release
    // the central scene's GPU resources once it is beyond any drawn view.
    const geometries = new Set<T.BufferGeometry>(), textures = new Set<T.Texture>();
    const collectGpu = (group: T.Object3D) => group.traverse(node => {
      if (!(node instanceof T.Mesh || node instanceof T.LineSegments || node instanceof T.Line || node instanceof T.Points)) return;
      geometries.add(node.geometry);
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        if (!material) continue;
        for (const slot of ['map','normalMap','roughnessMap','emissiveMap','alphaMap','aoMap','lightMap']) {
          const texture = material[slot];
          if (texture instanceof T.Texture && !sharedRegionalTextures.has(texture)) textures.add(texture);
        }
        const uniforms = (material as T.ShaderMaterial).uniforms;
        if (uniforms) for (const entry of Object.values(uniforms)) {
          if (entry?.value instanceof T.Texture && !sharedRegionalTextures.has(entry.value)) textures.add(entry.value);
        }
      }
    });
    collectGpu(cityDetail);
    if (!pocketRoot.visible) collectGpu(pocketRoot);
    if (distance > 65_000) {
      collectGpu(trams.root);
      collectGpu(transport.root);
      if (trainScene) collectGpu(trainScene.root);
    }
    for (const geometry of geometries) geometry.dispose();
    for (const texture of textures) texture.dispose();
    renderer.renderLists.dispose();
  }
  function draw(
    p: Walker,
    speed: number,
    dt: number,
    title: boolean,
    activity?: Activity,
    seat?: SeatedPose,
    seatAnchor?: Seat,
    simulated = dt,
  ) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (w !== lastW || h !== lastH) {
      lastW = w;
      lastH = h;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25, 1440 / Math.max(1, w)));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    if (survey) {
      camera.fov=T.MathUtils.radToDeg(2*Math.atan(Math.tan(T.MathUtils.degToRad(survey.hfov)/2)/camera.aspect));
      camera.updateProjectionMatrix();
    }
    const ride = activity?.passenger;
    const railRide = activity?.railRide;
    const interior = Boolean(railRide) || !!ride && ride.scene !== 'street';
    const belowStreet=ride?.scene==='station'||ride?.scene==='metro';
    const pocket = !!activity?.pocket;
    const aircraft = activity?.aircraft;
    if (aircraft) {
      airframe.update(aircraft, dt);
      if (aircraft.occupied) airframe.root.updateMatrixWorld();
    }
    if (!aircraft?.occupied) pilotCamera.reset();
    const isDriving = !!activity?.driving.occupied || !!aircraft?.occupied;
    const drivingBus = activity?.passenger.state.bus?.occupied && activity.passenger.driverHandover >= 1
      ? activity.driving.physical : undefined;
    const carSeat = activity?.car.occupied ? carCockpit(activity.car) : undefined;
    const vehicleSeat = aircraft?.occupied ? {
      ...airframe.pilotSeat, carrier: airframe.root.matrixWorld, pilot: true as const,
    } : drivingBus ? busCockpit(drivingBus) : carSeat;
    const activeMap = pocket ? options.pocket : map;
    root.visible = !belowStreet && !pocket;
    if (root.visible) {
      const syncAt = frameProfile.stamp();
      regional?.sync();
      frameProfile.record('regionRenderSync', syncAt);
      const shelterFocus = survey ?? railRide?.world ?? (ride?.scene === 'bus' || ride?.scene === 'tram' ? ride.vehiclePose : undefined) ?? p;
      syncShelters(shelterFocus.x, shelterFocus.z);
      const northAt = frameProfile.stamp();
      syncNorthFurniture(shelterFocus.x,shelterFocus.z);
      frameProfile.record('northSceneSync', northAt);
    }
    const residentSimulationAt = frameProfile.stamp();
    if (activity && !survey && !title && !pocket) {
      const focus = railRide?.world ?? (ride?.scene === 'bus' || ride?.scene === 'tram' ? ride.vehiclePose ?? p : p);
      streetPlayer=ride?.scene==='street'&&!railRide&&!isDriving ? p : undefined;
      admitWalkers(streetPlayer);
      physicalPeople = activity.streetCharacters ?? new Map();
      managedPeople.setPlayerSeat(activity.passenger,seatAnchor);
      if (simulated > 0) {
        const streetCrowd=activeWalkerObstacles();
        managedPeople.seed(root.visible ? shelters.placements : [],focus,activity.passenger,streetCrowd);
        managedPeople.step(simulated,{ passenger:activity.passenger,buses:activity.scheduledBuses,observer:focus,
          streetCrowd,streetCharacters:physicalPeople });
      }
    }
    frameProfile.record('residentSimulation', residentSimulationAt);
    pocketRoot.visible = !belowStreet && pocket;
    if(activity){
      const driver = activity.departingDriver;
      carDriver.root.visible = Boolean(driver && !interior && !pocket);
      if (driver) {
        carDriver.root.position.set(driver.x, map.elevation(driver.x, driver.z) + driver.height, driver.z);
        carDriver.root.rotation.set(driver.yank * 0.38, driver.yaw, 0, 'YXZ');
        carDriver.update(dt, driver.speed);
      }
      const busPose=ride?.scene==='bus'?ride.vehiclePose:null;
      const transportAt = frameProfile.stamp();
      transport.update(activity.passenger, dt, activity.scheduledBuses,busPose?activeMap.elevation(busPose.x,busPose.z):0);
      trams.root.visible = !belowStreet;
      if (!belowStreet) trams.update(activity.tramRide?.frame ?? p, activity.trams ?? [], dt);
      frameProfile.record('transportPresentation', transportAt);
      if (activity.grid !== lastGrid) {
        lastGrid = activity.grid;
        setDistrictDetailVisibility(detail,activity.grid,options.district.featureCells);
      }
    } else {
      transport.root.visible=false;
      trams.root.visible=false;
    }
    if (trainScene) {
      trainScene.root.visible=!belowStreet&&!pocket;
      if (trainScene.root.visible) trainScene.update(activity?.railTrains ?? [], railRide?.world ?? survey ?? p,railRide);
    }
    if(ride)transport.root.visible=true;
    scene.background = belowStreet ? underground : sky;
    const airRange=!survey && !belowStreet && !pocket ? options.region?.flightView?.range : undefined;
    const far=airRange ?? 1400;
    if (camera.far!==far) {
      camera.far=far;
      camera.near=.15*far/1400;
      camera.updateProjectionMatrix();
    }
    actor.root.visible = !title && (!isDriving || !!vehicleSeat);
    blob.visible = !title && !isDriving && !interior && !p.vehicleRide;
    const animationAt = frameProfile.stamp();
    const physical = activity?.pedestrianPhysics;
    const supportHint=p.vehicleRide?.height??physical?.foot.y??p.rigidFeet??p.flightBase??Infinity;
    const elevation = activeMap.supportElevation(p.x,p.z,supportHint);
    const feet = walkerFeetHeight(p, elevation);
    const phase = p.jumpElapsed > 0 ? Math.min(1, p.jumpElapsed / walkerFlightTime(p, elevation)) : 0;
    const animationTime = JUMP_DURATION * (p.dropping ? 0.65 + 0.35 * phase : phase);
    actor.root.position.set(p.x, feet + 0.01, p.z);
    actor.root.rotation.set(0, p.yaw, 0);
    if (physical) {
      const { foot, rotation } = physical;
      actor.root.position.set(foot.x, foot.y, foot.z);
      actor.root.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
    }
    const fall = activity?.pedestrianFall;
    actor.setFall(!physical || (fall && 'bodyDriven' in fall && fall.bodyDriven === true) ? fall : undefined);
    if (seat?.kind === 'street') {
      actor.root.position.set(seat.x, seat.motion ? (seat.floor ?? elevation) + .002 :
        activeMap.supportElevation(seat.x,seat.z,seat.floor??supportHint)+.01, seat.z);
      actor.root.rotation.set(0, seat.yaw, 0);
    }
    const tramCab = railRide?.rider ?? activity?.tramRide?.cab;
    const tramSeat: SeatedPose | undefined = tramCab && tramCab.seat !== undefined
      ? { x: tramCab.x, z: tramCab.z, yaw: tramCab.yaw, kind: 'bus', motion: 'seatedIdle', time: .5, weight: 1, speed: 0 } : undefined;
    if (tramSeated) tramSeatFit.reset();
    tramSeated = false;
    actor.update(dt, seat?.speed ?? tramSeat?.speed ?? speed, animationTime,
      seat?.yaw ?? tramCab?.yaw ?? p.yaw, p.squatting && !seat && !tramSeat, seat ?? tramSeat, physical?.mantle, vehicleSeat);
    const exitingDriver = activity?.departingDriver;
    if (exitingDriver?.reach && !isDriving && !interior && !physical?.airborne && !p.squatting && !fall) {
      actor.root.rotation.set(0, exitingDriver.reachYaw, 0);
      grip.set(exitingDriver.x, map.elevation(exitingDriver.x, exitingDriver.z) + exitingDriver.height + 1.12, exitingDriver.z);
      actor.reachForDoor(grip, exitingDriver.reach, exitingDriver.reachArm);
    }
    if (!physical?.mantle && !seat && !title && !interior && !isDriving && (!physical || physical.mode === 'standing')) {
      const deck = p.vehicleRide;
      if (deck?.vehicleId === activity?.car.vehicleId && activity)
        actor.fitSoles((x, z) => starterDeck(activity.car, x, z)?.height ?? activeMap.elevation(x, z), feet);
      else if (deck) {
        const frame = props.cars()[deck.index];
        if (frame) actor.fitSoles((x, z) => trafficDeck(frame, deck.index, x, z)?.height ?? activeMap.elevation(x, z), feet);
      } else if (p.jumpElapsed === 0) {
        const ground = activeMap.nearSteps(p.x,p.z)?(x:number,z:number)=>activeMap.supportElevation(x,z,supportHint):()=>elevation;
        actor.fitSoles(ground, elevation);
      }
    }
    blob.position.set(seat?.kind === 'street' ? seat.x : p.x, 0.012 + elevation, seat?.kind === 'street' ? seat.z : p.z);
    for (const npc of pedestrians) {
      npc.actor.root.visible = npc.admitted;
      if (!npc.admitted) continue;
      const native = physicalPeople.get(ambientIds.get(npc)!);
      if (native) {
        const q = native.rotation;
        npc.actor.root.position.set(native.x,native.y,native.z);
        npc.actor.root.quaternion.set(q.x,q.y,q.z,q.w);
        npc.actor.setFall(native.fall);
        npc.actor.update(dt,native.fall ? 0 : npc.speed);
        continue;
      }
      const { x, z } = npc.contact.position;
      npc.actor.root.position.set(x, 0.01 + map.elevation(x, z), z);
      npc.actor.root.rotation.set(0,npc.yaw,0);
      npc.actor.setFall(!interior && !pocket && Math.hypot(p.x - x, p.z - z) < 95 ? npc.contact.fall() : undefined);
      const { x: vx, z: vz } = npc.contact.velocity;
      npc.actor.update(dt, Math.hypot(vx, vz));
    }
    frameProfile.record('pedestrianPresentation', animationAt);
    const passengerView = railRide ? railPassengerView(railRide,p) : activity?.tramRide ? trams.view(activity.tramRide,p) : interior && ride ? transport.getView(seat ? { ...ride, state: { ...ride.state,
      x: seat.x, z: seat.z, yaw: seat.yaw } } : ride, p, seat) : null;
    if (survey) {
      chase.reset();
      const heading = T.MathUtils.degToRad(survey.heading),
        pitch = T.MathUtils.degToRad(survey.pitch);
      let originY=0;
      if(survey.metro){
        root.visible=false;pocketRoot.visible=false;actor.root.visible=false;blob.visible=false;
        scene.background=underground;scene.fog=null;
        originY=transport.surveyMetro(survey.metro,survey.metroDoors!=='closed');
      }
      camera.position.set(survey.x, originY+survey.height, survey.z);
      camera.rotation.set(pitch, -heading, 0, 'YXZ');
    } else if (aircraft?.occupied && !title) {
      chase.reset();
      const {arm,pitch,yaw}=pilotCamera.update(dt,p,aircraft);
      target.set(aircraft.x,aircraft.y+2.25,aircraft.z);
      const dx=-Math.sin(yaw)*Math.cos(pitch), dz=-Math.cos(yaw)*Math.cos(pitch), dy=Math.sin(pitch);
      let distance=arm;
      for (let d=2;d<=arm;d+=.6) {
        const x=target.x+d*dx,y=target.y+d*dy,z=target.z+d*dz;
        if (y < cameraAirspace.floor(x,z)+.35 || cameraAirspace.blocked(x,z,y,.2)) { distance=d-.6; break; }
      }
      camera.position.set(target.x+dx*distance,target.y+dy*distance,target.z+dz*distance);
      camera.lookAt(target);
    } else if (passengerView) {
      chase.reset();
      actor.root.position.copy(passengerView.actor);
      if ('actorRotation' in passengerView && passengerView.actorRotation instanceof T.Quaternion)
        actor.root.quaternion.copy(passengerView.actorRotation);
      else actor.root.rotation.set(0,passengerView.yaw,0);
      if (tramSeat) {
        const shell = railRide && railStock[railRide.car.model].interior;
        const seat = shell?.seats.find(s => s.id === railRide?.rider.seat);
        tramSeatFit.apply(seat && shell ? seat.y - shell.floorY : undefined);
        tramSeated = true;
      }
      actor.root.visible=passengerView.distance>.63;
      camera.position.copy(passengerView.position);camera.lookAt(passengerView.target);
    } else if (title) {
      chase.reset();
      camera.position.set(12, 5.6, -146);
      camera.lookAt(173, 9.7, -169);
    } else {
      const busAtWheel = activity?.driving.occupied && activity.driving.vehicleId === options.network.bus.id;
      const pose = seat?.kind === 'street'
        ? { ...p, x: seat.x, z: seat.z, yaw: seat.yaw }
        : busAtWheel ? { ...p, cameraDistance: p.cameraDistance + 3.2 } : p;
      const cameraFeet = physical && !p.vehicleRide ? physical.foot.y : feet;
      const support = physical?.grounded && !p.vehicleRide ? Math.max(elevation, cameraFeet) : elevation;
      const rise = Math.max(0, cameraFeet - support);
      // A roof is a standing surface. Only soften the last part of a jump or fall.
      const followHeight = support + Math.max(0, rise - 2);
      const eyeGround = activity?.car.occupied ? activity.car.telemetry.groundHeight : followHeight + (busAtWheel ? 0.9 : 0);
      const elevatedView = !isDriving && followHeight-elevation > .45;
      const shot = chase.step({ pose, elevation: eyeGround - seatedCameraDepth(seat) * .26,
        airborne: Math.min(2,rise), crouched:p.squatting, driving: activity?.driving }, dt,
      (x, z, radius, y) => tramCameraOpen(activity?.trams ?? [],x,y,z,radius) &&
        (!aircraft || isDriving || parkedMi2CameraOpen(aircraft,x,y,z,radius)) && (elevatedView
        ? y-radius >= cameraAirspace.floor(x,z) && !cameraAirspace.blocked(x,z,y,radius)
        : activeMap.cameraOpen(x, y, z, radius)));
      camera.position.set(...shot.eye);
      target.set(...shot.target);
      camera.lookAt(target);
    }
    const yaw = Math.atan2(
      camera.position.x - (title ? 173 : p.x),
      camera.position.z - (title ? -169 : p.z),
    );
    if (cityDetail.visible) foliage.forEach((fn) => fn(survey ? -T.MathUtils.degToRad(survey.heading) : yaw));
    actor.setDistance(camera.position.distanceTo(actor.root.position));
    const residentPresentationAt = frameProfile.stamp();
    peopleRoot.visible = !survey && !title && !pocket;
    if (peopleRoot.visible) peopleRenderer.draw(managedPeople.frames(),camera.position,dt,person => {
      if (person.space !== 'street') return transport.peoplePose(person);
      if (belowStreet) return;
      const native = physicalPeople.get(person.id);
      if (native) return { position:new T.Vector3(native.x,native.y,native.z),yaw:native.yaw,physical:native };
      const y = person.seat?.floor ?? person.y ?? map.elevation(person.x,person.z);
      return { position:new T.Vector3(person.x,y+.006,person.z),yaw:person.yaw };
    });
    frameProfile.record('residentPresentation', residentPresentationAt);
    const activeCamera = survey?.span && surveyOrtho ? surveyOrtho : camera;
    if (root.visible) syncCityDetail(activeCamera.position,activeCamera.far);
    const altitude=options.region?.flightView?.height ?? 0;
    // At long slant range the rims cover less than half an output pixel.
    // Leave a gap between the thresholds so hovering does not toggle the mesh.
    const rimPixels=(curbExtraWidth/2)*canvas.height/(2*Math.tan(T.MathUtils.degToRad(camera.fov/2))*Math.max(1,altitude));
    curbRims.visible=survey!==null || !aircraft?.occupied || rimPixels>(curbRims.visible ? .42 : .52);
    if (survey?.span && surveyOrtho) {
      surveyOrtho.left = -survey.span / 2;
      surveyOrtho.right = survey.span / 2;
      surveyOrtho.top = survey.span / (2 * camera.aspect);
      surveyOrtho.bottom = -surveyOrtho.top;
      surveyOrtho.position.copy(camera.position);
      surveyOrtho.quaternion.copy(camera.quaternion);
      surveyOrtho.updateProjectionMatrix();
    }
    renderedDriverCarrier = undefined;
    if (root.visible) {
      activeCamera.updateMatrixWorld();
      projectionView.multiplyMatrices(activeCamera.projectionMatrix, activeCamera.matrixWorldInverse);
      trafficFrustum.setFromProjectionMatrix(projectionView);
      renderedDriverCarrier = props.present(trafficFrustum, activity?.acquiredCars ?? [], activeCamera.position,
        activity?.starterCar ?? activity?.car ?? starterParking,
        carSeat && activity ? { id:activity.car.vehicleId,carrier:carSeat.carrier } : undefined);
    }
    regional?.drawn.clear();
    station?.update(activeCamera.position.x,activeCamera.position.z);
    shoreTerrain?.update(activeCamera.position.x,activeCamera.position.y,activeCamera.position.z);
    const weatherAt = frameProfile.stamp();
    const outdoors = !belowStreet && !survey?.metro;
    effects.length = 0;
    if (outdoors && activity && !survey && altitude < 160) {
      const addCarEffect = (car: DrivingFrame) => {
        const body = car.physical;
        const y = body ? body.position.y - body.centerHeight : car.telemetry.groundHeight;
        const supported = !body || body.wheels.some(wheel => wheel.planted);
        effects.push({ id: body?.id??car.vehicleId, x: car.x, y, z: car.z, yaw: car.yaw, speed: car.speed,
          model:car.model??body?.model??0,rotation:body?.rotation,bodyPosition:body?.position,centerHeight:body?.centerHeight,
          focus: car.occupied, running: car.occupied || Math.abs(car.speed) > .15,
          dusty: supported && activeMap.ground(car.x, car.z) === 'grass',
          slipping: body?.wheels.some(wheel => wheel.planted && wheel.slip > .16) ?? false });
      };
      addCarEffect(activity.car);
      if (activity.starterCar && activity.starterCar !== activity.car &&
          activity.starterCar.vehicleId !== activity.car.vehicleId) addCarEffect(activity.starterCar);
      const controlledBus = ride?.busPose, drivenPhysical = ride?.busPhysical, controlledBody = drivenPhysical?.id;
      if (controlledBus) effects.push({ id: controlledBody ?? 'bus/player', ...controlledBus,
        y: drivenPhysical ? drivenPhysical.position.y - drivenPhysical.centerHeight : activeMap.elevation(controlledBus.x, controlledBus.z),
        speed: ride.busSpeed, bus: true, rotation:drivenPhysical?.rotation,bodyPosition:drivenPhysical?.position,centerHeight:drivenPhysical?.centerHeight,
        focus: ride.scene === 'bus' || Math.hypot(controlledBus.x - p.x, controlledBus.z - p.z) < 7 });
      for (const [index, bus] of activity.scheduledBuses.entries()) {
        const { x, z, yaw } = bus.pose, body = bus.physical?.id;
        if (!bus.active || (controlledBus && (body && body === controlledBody ||
            Math.hypot(x - controlledBus.x, z - controlledBus.z) < 1.0))) continue;
        if (Math.hypot(x - activeCamera.position.x, z - activeCamera.position.z) > 85) continue;
        const y = bus.physical ? bus.physical.position.y - bus.physical.centerHeight : activeMap.elevation(x, z);
        effects.push({ id: body ?? 'bus/' + index, x, y, z, yaw, speed: bus.speed, bus: true,rotation:bus.physical?.rotation,bodyPosition:bus.physical?.position,centerHeight:bus.physical?.centerHeight });
      }
      if (root.visible) for (const [index, car] of props.cars().entries()) {
        if (!car.active || activity.acquiredCars?.some(owned => owned.index === index) ||
            Math.hypot(car.x - activeCamera.position.x, car.z - activeCamera.position.z) > 72) continue;
        effects.push({ id: car.physical?.id??'traffic/' + index, x: car.x, y: map.elevation(car.x, car.z), z: car.z,
          model:car.model??car.physical?.model??vazModelAt(index),rotation:car.physical?.rotation,bodyPosition:car.physical?.position,centerHeight:car.physical?.centerHeight,
          yaw: car.yaw, speed: car.speed, dusty: Math.abs(car.speed) > 3 && map.ground(car.x, car.z) === 'grass' });
      }
    }
    environmentFocus.set(survey?.x ?? p.x, survey ? activeCamera.position.y - survey.height : elevation, survey?.z ?? p.z);
    if(southernLamps){
      const eye=activeCamera.position;
      const lamps=southernLamps.update(eye.x,eye.z,eye.y);
      if(lamps)environment.setSouthernLamps(lamps);
    }
    const cabinBounds = activity?.railRide
      ? { x: activity.railRide.car.x, y: activity.railRide.car.y + 2.1, z: activity.railRide.car.z, yaw: activity.railRide.car.yaw, halfWidth: 1.68, halfHeight: 1.45, halfLength: 10.6 }
      : activity?.tramRide
        ? { x: activity.tramRide.frame.x, y: activity.tramRide.frame.y + 1.9, z: activity.tramRide.frame.z, yaw: activity.tramRide.frame.yaw, halfWidth: 1.28, halfHeight: 1.35, halfLength: 7.4 }
        : activity?.aircraft?.occupied
          ? { x: activity.aircraft.x, y: activity.aircraft.y + 1.25, z: activity.aircraft.z, yaw: activity.aircraft.yaw, halfWidth: 0.95, halfHeight: 0.95, halfLength: 2.3 }
          : undefined;
    environment.draw({ camera: activeCamera, focus: environmentFocus, dt, simulationDt: simulated, outdoor: outdoors, advance: dt > 0 && (!title || !!survey),
      survey: !!survey?.span, altitude, fogRange: airRange, canvasHeight: canvas.height, vehicles: effects, cabinBounds });
    frameProfile.record('environmentPresentation', weatherAt);
    const profile = frameProfile.current();
    if (profile) {
      if (gpuTimer === undefined) gpuTimer = createGpuTimer(renderer.getContext()) ?? null;
      gpuTimer?.begin(profile);
    }
    const endCensus = observeDrawCalls(scene);
    const submitAt = frameProfile.stamp();
    if (cityDetail.visible) obBridges.update(activeCamera.position.x,activeCamera.position.y,activeCamera.position.z);
    if (root.visible && railway) {
      const {x,y,z}=activeCamera.position;
      railway.update(x,y,z,options.region?.revision);
    }
    renderer.render(scene, activeCamera);
    frameProfile.record('renderSubmit', submitAt);
    endCensus?.();
    if (profile) {
      gpuTimer?.end();
      profile.render = { ...renderer.info.memory, calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles, tiles: regional?.drawn.size ?? 0 };
    }
  }
  return {
    environment,
    setRoadLightingPass:environment.setRoadLightingPass,
    get streetSeats() { return streetSeats; },
    stopShelters: () => shelters.placements,
    syncPhysicalTraffic: props.syncPhysical,
    draw,
    resetCamera: chase.reset,
    async prepareSurveyDetail(x:number,z:number) {
      if(!inNorthCorridor(x,z))return;
      await syncNorthFurniture(x,z);
      if(!northFurniture)throw new Error('North survey furniture did not load');
      const lamps = northFurniture.update(x,z,shelterGround,options.region?.revision);
      if (lamps) environment.setStreamedLamps(lamps);
    },
    trafficStep,
    trafficGreen: props.isGreen,
    trafficObstacles:()=>props.getObstacles(),
    trafficCars: props.cars,
    claimTraffic: props.claimTraffic,
    restoreTrafficClaims: props.restoreTrafficClaims,
    parkedTrafficCars: props.parkedCars,
    claimParkedTraffic: props.claimParkedTraffic,
    restoreParkedTrafficClaims: props.restoreParkedTrafficClaims,
    pedestrianObstacles: () => [...activeWalkerObstacles(),...managedPeople.streetObstacles()],
    streetCharacters: () => [...pedestrians.flatMap(npc => npc.admitted ? [{ id:ambientIds.get(npc)!,
      ...npc.contact.position, yaw:npc.yaw, speed:physicalPeople.has(ambientIds.get(npc)!)
        ? npc.speed : Math.hypot(npc.contact.velocity.x,npc.contact.velocity.z) }] : []), ...managedPeople.streetCharacters()],
    peopleDoorOccupancy: managedPeople.doorOccupancy,
    peopleSeatTaken: managedPeople.playerSeatTaken,
    tramSeatContacts: () => tramSeated ? {player:measureTramSeat(actor.root,'mature'),civilian:trams.passengerSeat} : undefined,
    railCarVisible: (id: string) => trainScene?.ready(id) ?? false,
    peopleTrace: () => [...managedPeople.frames(),...pedestrians.flatMap(npc=>npc.admitted ? [{
      ...npc.contact.position,yaw:npc.yaw,space:'street' as const,id:ambientIds.get(npc)!,
      action:'walk' as const,speed:Math.hypot(npc.contact.velocity.x,npc.contact.velocity.z),
    }] : [])],
    resetPeople() {
      managedPeople.reset();
      for (const npc of pedestrians) npc.admitted=false;
    },
    reseatTraffic(obstacles: readonly DrivingObstacle[]) {
      props.reseat([...obstacles,...activeWalkerObstacles()]);
      for (const npc of pedestrians) npc.admitted=false;
    },
    stats: () => ({
      environment: environment.stats(),
      centralDetail: cityDetail.visible,
      playerPresentation: { visible: actor.root.visible, cockpit: actor.cockpitErrors(), fall: actor.fallPose(),
        renderedCockpit: renderedDriverCarrier ? actor.cockpitErrors(renderedDriverCarrier) : undefined },
      people: { ...managedPeople.stats(), ...peopleRenderer.stats(), crossingAndAmbient: pedestrians.length },
      northFurniture: northFurniture?.stats(),
      railway: railway?.stats(),
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      drawnRegionalTiles: [...(regional?.drawn ?? [])],
    }),
    camera,
  };
}
