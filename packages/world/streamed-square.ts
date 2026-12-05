import { segmentDistance, StreetMap, type Point, type Square, type Way } from './area';
import { historicBridgeExcluded } from './ob-bridges';
import { stationBuildingEnvelope } from './station-corridor';
import bolshevistskaya from '../../data/catalogs/bolshevistskaya-legacy-roads.json';

const layers = ['buildings', 'surfaces', 'roads', 'paths', 'points'] as const;
export type FeatureLayer = typeof layers[number];
type Bounds = Square['bounds'];
type Counts = Record<FeatureLayer, number>;
type RuntimeRoad = { points: Point[]; width: number };
type Portal = { id: string; kind: 'road' | 'path'; position: Point; wayId: string; peer: string; allowsExit: boolean };
type CellIndex = { id: string; ix: number; iz: number; bounds: Bounds; url: string; neighbors: string[]; featureCounts: Counts; portalCount: number };
type Cell = Pick<Square, FeatureLayer> & { id: string; bounds: Bounds; schemaVersion: number; portals: Portal[] };
export type DistrictDestination = { id: string; ru: string; en: string; position: Point;
  buildingId?: string; surfaceId?: string; entranceId?: string; streetId?: string };
export type StreamedManifest = Pick<Square, 'id' | 'schemaVersion' | 'bounds' | 'spawn' | 'landmarks'> & {
  crs: string;
  origin: { easting: number; northing: number };
  cellSize: number;
  cells: CellIndex[];
  featureCounts: Counts;
  portalPairs: number;
  driving: string;
  runtimeRoads?: 'driving-surface.json';
  cellCoverage?: 'connected-mask';
  destinations?: DistrictDestination[];
  source: { sha256: string; latestElementTimestamp: string; seasonVerification: string };
};

export type DistrictZone = {
  center: string | null;
  active: readonly string[];
  preload: readonly string[];
  visible: readonly string[];
  entered: readonly string[];
  exited: readonly string[];
};

type LoaderOptions = {
  signal?: AbortSignal;
  fetch?: typeof fetch;
  onPackages?: (loaded: number, total: number) => void;
};
type Metrics = { fetchedCells: number; fetchedPackages: number; peakInFlight: number; portalPairs: number; duplicateReferences: number; features: Counts; epoch: string };
type PackedCell = Omit<Cell, FeatureLayer> & Record<FeatureLayer, number[]>;
type CellPack = { schemaVersion: 1; cells: Record<string, Cell> } |
  { schemaVersion: 2; sourceSha256: string; cells: Record<string, PackedCell>; features: Pick<Square, FeatureLayer> };

const featureId = /^(node|way|relation)\/[1-9]\d*(?::[1-9]\d*)?$/;
const point = (v: unknown): v is Point =>
  Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
const orderedBounds = (b?: Bounds) => Boolean(b && [b.minX, b.maxX, b.minZ, b.maxZ].every(Number.isFinite) && b.minX < b.maxX && b.minZ < b.maxZ);
const equalBounds = (a: Bounds, b: Bounds) => a.minX === b.minX && a.maxX === b.maxX && a.minZ === b.minZ && a.maxZ === b.maxZ;
const contains = (b: Bounds, [x, z]: Point) => x >= b.minX && x < b.maxX && z >= b.minZ && z < b.maxZ;
const distance = (b: Bounds, [x, z]: Point) =>
  Math.hypot(Math.max(b.minX - x, x - b.maxX, 0), Math.max(b.minZ - z, z - b.maxZ, 0));

function ensure(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error('P2 world: ' + message);
}

function inspectManifest(m: StreamedManifest) {
  ensure(m?.schemaVersion === 1 && m.id === 'lenin-square-p2' && m.crs === 'EPSG:32644', 'unsupported manifest schema');
  ensure(orderedBounds(m.bounds) && m.cellSize === 256, 'invalid district extent or cell size');
  const minX = m.bounds.minX / m.cellSize, maxX = m.bounds.maxX / m.cellSize;
  const minZ = m.bounds.minZ / m.cellSize, maxZ = m.bounds.maxZ / m.cellSize;
  ensure([minX, maxX, minZ, maxZ].every(Number.isSafeInteger), 'world bounds must align to the cell grid');
  ensure(m.origin?.easting === 622720 && m.origin?.northing === 6099712, 'incompatible origin');
  ensure(/^[a-f0-9]{64}$/.test(m.source?.sha256) && Number.isFinite(Date.parse(m.source?.latestElementTimestamp)) &&
    typeof m.source?.seasonVerification === 'string', 'missing source epoch');
  ensure(point(m.spawn?.position) && contains(m.bounds, m.spawn.position) && Number.isFinite(m.spawn.headingDeg), 'bad spawn');
  for (const key of ['monument', 'novat', 'metro'] as const) {
    const destination = m.landmarks?.[key];
    ensure(point(destination?.position) && contains(m.bounds, destination.position) &&
      typeof destination.label === 'string' &&
      (destination.approachPosition === undefined || point(destination.approachPosition) && contains(m.bounds, destination.approachPosition)),
    'bad destination ' + key);
  }
  if (m.destinations !== undefined) {
    ensure(Array.isArray(m.destinations), 'bad district destination list');
    const ids = new Set<string>();
    for (const place of m.destinations) {
      ensure(place && typeof place.id === 'string' && /^[a-z][a-z-]+$/.test(place.id) && !ids.has(place.id) &&
        typeof place.ru === 'string' && typeof place.en === 'string' &&
        featureId.test(place.buildingId ?? place.surfaceId ?? place.entranceId ?? place.streetId ?? '') &&
        point(place.position) && contains(m.bounds, place.position), 'bad district destination');
      ids.add(place.id);
    }
  }
  const expected = (maxX - minX) * (maxZ - minZ);
  ensure(m.runtimeRoads === undefined || m.runtimeRoads === 'driving-surface.json', 'bad runtime road reference');
  ensure(m.driving === 'driving.json' && Array.isArray(m.cells) &&
    (m.cellCoverage === 'connected-mask' ? m.cells.length > 0 && m.cells.length <= expected : m.cells.length === expected),
    'missing cells or driving reference');
  const map = new Map<string, CellIndex>();
  for (const row of m.cells) {
    const { id, ix, iz, bounds } = row;
    ensure(Number.isInteger(ix) && Number.isInteger(iz) && ix >= minX && ix < maxX && iz >= minZ && iz < maxZ &&
      id === `c${ix}_${iz}` && !map.has(id) &&
      (row.url === `cells/${id}.json` || /^packs\/[a-z0-9-]+\.json$/.test(row.url)), 'bad cell index ' + id);
    ensure(orderedBounds(bounds) && equalBounds(bounds, {
      minX: ix * m.cellSize, maxX: (ix + 1) * m.cellSize,
      minZ: iz * m.cellSize, maxZ: (iz + 1) * m.cellSize,
    }), 'bad cell bounds ' + id);
    map.set(id, row);
  }
  for (const row of map.values()) {
    const { ix, iz } = row;
    const expected = [`c${ix - 1}_${iz}`, `c${ix + 1}_${iz}`, `c${ix}_${iz - 1}`, `c${ix}_${iz + 1}`]
      .filter(id => map.has(id));
    ensure(Array.isArray(row.neighbors) && row.neighbors.length === expected.length &&
      expected.every(id => row.neighbors.includes(id)), 'invalid neighbors for ' + row.id);
  }
  if (m.cellCoverage === 'connected-mask') {
    const pending = [map.keys().next().value!], visited = new Set(pending);
    for (let i = 0; i < pending.length; i++) {
      for (const peer of map.get(pending[i])!.neighbors) {
        if (visited.has(peer)) continue;
        visited.add(peer);
        pending.push(peer);
      }
    }
    ensure(visited.size === map.size, 'disconnected playable cell mask');
  }
  return map;
}

function checkRecord(layer: FeatureLayer, value: Square[FeatureLayer][number]) {
  ensure(value && featureId.test(value.id) && typeof value.kind === 'string', 'invalid ' + layer + ' record');
  if (layer === 'points') {
    ensure('position' in value && point(value.position), 'bad point ' + value.id);
  } else if (layer === 'roads' || layer === 'paths') {
    ensure('points' in value && Array.isArray(value.points) && value.points.length >= 2 &&
      value.points.every(point) && Number.isFinite(value.width) && value.width > 0, 'bad way ' + value.id);
  } else {
    ensure('rings' in value && Array.isArray(value.rings) && value.rings.length > 0 &&
      value.rings.every(ring => Array.isArray(ring) && ring.length >= 3 && ring.every(point)), 'bad polygon ' + value.id);
    if (layer === 'buildings') {
      ensure('height' in value && Number.isFinite(value.height) && value.height > 0 &&
        Number.isFinite(value.baseHeight), 'bad building height ' + value.id);
    }
  }
}

function packageCells(pack: CellPack, rows: CellIndex[], epoch: string, url: string): Record<string, Cell> {
  ensure(pack && (pack.schemaVersion === 1 || pack.schemaVersion === 2) &&
    pack.cells && Object.keys(pack.cells).length === rows.length, 'invalid cell pack ' + url);
  if (pack.schemaVersion === 1) return pack.cells;
  ensure(pack.sourceSha256 === epoch && pack.features, 'wrong source epoch for ' + url);
  const unpack = <K extends FeatureLayer>(cell: PackedCell, layer: K): Square[K] => {
    const references = cell[layer], records = pack.features[layer];
    ensure(Array.isArray(references) && Array.isArray(records), 'invalid layer references in ' + cell.id);
    return references.map(index => {
      ensure(Number.isInteger(index) && index >= 0 && index < records.length, 'bad feature reference in ' + cell.id);
      return records[index];
    }) as Square[K];
  };
  return Object.fromEntries(rows.map(({ id }) => {
    const cell = pack.cells[id];
    ensure(cell, 'missing cell ' + id + ' in ' + url);
    return [id, { ...cell, buildings: unpack(cell, 'buildings'), surfaces: unpack(cell, 'surfaces'),
      roads: unpack(cell, 'roads'), paths: unpack(cell, 'paths'), points: unpack(cell, 'points') }];
  }));
}

function inspectRuntimeRoads(payload: { schemaVersion: number; sourceSha256: string; segments: number[][] }, epoch: string): RuntimeRoad[] {
  ensure(payload?.schemaVersion === 1 && payload.sourceSha256 === epoch && Array.isArray(payload.segments),
    'invalid runtime road data');
  return payload.segments.map(segment => {
    ensure(Array.isArray(segment) && segment.length === 5 && segment.every(Number.isFinite) && segment[4] > 0,
      'invalid runtime road segment');
    const [ax, az, bx, bz, width] = segment;
    return { points: [[ax, az], [bx, bz]], width };
  });
}

function onBorder(a: Bounds, b: Bounds, [x, z]: Point) {
  const tol = 0.021;
  const lowX = Math.max(a.minX, b.minX), highX = Math.min(a.maxX, b.maxX);
  const lowZ = Math.max(a.minZ, b.minZ), highZ = Math.min(a.maxZ, b.maxZ);
  return x >= lowX - tol && x <= highX + tol && z >= lowZ - tol && z <= highZ + tol;
}

function inspectCell(cell: Cell, row: CellIndex, index: ReadonlyMap<string, CellIndex>) {
  ensure(cell?.schemaVersion === 1 && cell.id === row.id && orderedBounds(cell.bounds) &&
    equalBounds(cell.bounds, row.bounds), 'cell header mismatch ' + row.id);
  ensure(Array.isArray(cell.portals) && cell.portals.length === row.portalCount, 'portal count mismatch ' + row.id);
  for (const layer of layers) {
    ensure(Array.isArray(cell[layer]) && cell[layer].length === row.featureCounts?.[layer], 'feature count mismatch ' + row.id);
    const seen = new Set<string>();
    for (const value of cell[layer]) {
      checkRecord(layer, value);
      ensure(!seen.has(value.id), 'duplicate within cell ' + row.id + ': ' + value.id);
      seen.add(value.id);
    }
  }
  for (const portal of cell.portals) {
    const peer = index.get(portal?.peer);
    ensure(peer && row.neighbors.includes(peer.id) && point(portal.position) &&
      onBorder(row.bounds, peer.bounds, portal.position) && typeof portal.allowsExit === 'boolean' &&
      (portal.kind === 'road' || portal.kind === 'path') && /^way\/[1-9]\d*$/.test(portal.wayId),
    'invalid portal in ' + row.id);
    const referenced = portal.kind === 'road' ? cell.roads : cell.paths;
    ensure(typeof portal.id === 'string' && referenced.some((way: Way) =>
      portal.id.startsWith(way.id + '@') &&
      way.points.slice(1).some((p, i) => segmentDistance(...portal.position, way.points[i], p) <= 0.025)),
    'portal not on its originating way: ' + portal.id);
  }
}

function validateSeams(cells: ReadonlyMap<string, Cell>) {
  const byId = new Map<string, { cell: string; portal: Portal }[]>();
  for (const cell of cells.values()) {
    for (const portal of cell.portals) {
      const entries = byId.get(portal.id) ?? [];
      entries.push({ cell: cell.id, portal });
      byId.set(portal.id, entries);
    }
  }
  for (const [id, pair] of byId) {
    ensure(pair.length === 2, 'unpaired portal ' + id);
    const [a, b] = pair;
    ensure(a.cell !== b.cell && a.cell === b.portal.peer && b.cell === a.portal.peer &&
      a.portal.kind === b.portal.kind && a.portal.wayId === b.portal.wayId &&
      a.portal.position[0] === b.portal.position[0] && a.portal.position[1] === b.portal.position[1] &&
      (a.portal.allowsExit || b.portal.allowsExit), 'inconsistent portal ' + id);
  }
  return byId.size;
}

/**
 * P2 brings up the finite district transactionally. Fetch is nearest-first and at most four
 * requests at once. Physics owns a single deduplicated map and never puts blockers at cell edges.
 * The manifest has an OSM source epoch; cells currently carry schema/ID/bounds/counts but no own
 * hash/epoch. Validation detects inconsistencies across cells, not arbitrary equal-count edits.
 * update() describes visual residency. It does not start fetches or discard physics.
 */
export async function loadStreamedSquare(manifestUrl: URL, options: LoaderOptions = {}) {
  const controller = new AbortController();
  const requestSignal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
  const get = options.fetch ?? globalThis.fetch;
  const read = async <T>(url: URL): Promise<T> => {
    const response = await get(url, { signal: requestSignal, cache: 'no-cache' });
    ensure(response.ok, 'HTTP ' + response.status + ' for ' + url.pathname);
    return await response.json() as T;
  };
  const manifest = await read<StreamedManifest>(manifestUrl);
  const index = inspectManifest(manifest);
  const ordered = [...index.values()].sort((a, b) =>
    distance(a.bounds, manifest.spawn.position) - distance(b.bounds, manifest.spawn.position) || a.id.localeCompare(b.id));
  const packages = new Map<string, CellIndex[]>();
  for (const row of ordered) {
    const rows = packages.get(row.url) ?? [];
    rows.push(row);
    packages.set(row.url, rows);
  }
  const queue: [string, CellIndex[]?][] = [...packages];
  if (manifest.runtimeRoads) queue.unshift([manifest.runtimeRoads]);
  let loaded = 0;
  options.onPackages?.(loaded, queue.length);
  const metrics: Metrics = { fetchedCells: 0, fetchedPackages: 0, peakInFlight: 0, portalPairs: 0, duplicateReferences: 0,
    features: { buildings: 0, surfaces: 0, roads: 0, paths: 0, points: 0 }, epoch: manifest.source.sha256 };
  const cells = new Map<string, Cell>();
  let runtimeRoads: RuntimeRoad[] | undefined;
  let cursor = 0;
  let inFlight = 0;
  const worker = async () => {
    while (!requestSignal.aborted && cursor < queue.length) {
      const [url, rows] = queue[cursor++];
      metrics.peakInFlight = Math.max(metrics.peakInFlight, ++inFlight);
      try {
        const source = new URL(url, manifestUrl);
        if (!rows) {
          runtimeRoads = inspectRuntimeRoads(await read(source), manifest.source.sha256);
          options.onPackages?.(++loaded, queue.length);
          continue;
        }
        let payload: Record<string, Cell>;
        if (url.startsWith('packs/')) {
          const pack = await read<CellPack>(source);
          payload = packageCells(pack, rows, manifest.source.sha256, url);
        } else {
          payload = { [rows[0].id]: await read<Cell>(source) };
        }
        for (const row of rows) {
          const cell = payload[row.id];
          inspectCell(cell, row, index);
          cells.set(row.id, cell);
          metrics.fetchedCells++;
        }
        metrics.fetchedPackages++;
        options.onPackages?.(++loaded, queue.length);
      } catch (error) {
        controller.abort(error);
        throw error;
      } finally {
        inFlight--;
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  requestSignal.throwIfAborted();
  metrics.portalPairs = validateSeams(cells);
  ensure(metrics.portalPairs === manifest.portalPairs, 'wrong number of portal pairs');

  const world: Square = {
    id: manifest.id, schemaVersion: manifest.schemaVersion, bounds: manifest.bounds, spawn: manifest.spawn,
    landmarks: manifest.landmarks, buildings: [], surfaces: [], roads: [], paths: [], points: [],
  };
  if (manifest.cellCoverage === 'connected-mask') world.playableCells = { size: manifest.cellSize, ids: [...index.keys()] };
  const memberships = new Map<string, CellIndex[]>();
  for (const layer of layers) {
    const records = new Map<string, Square[FeatureLayer][number]>();
    for (const row of index.values()) {
      for (const feature of cells.get(row.id)![layer]) {
        const key = layer + ':' + feature.id;
        const refs = memberships.get(key) ?? [];
        refs.push(row);
        memberships.set(key, refs);
        const existing = records.get(feature.id);
        if (existing !== undefined) {
          ensure(existing === feature || JSON.stringify(existing) === JSON.stringify(feature), 'conflicting shared feature ' + key);
          metrics.duplicateReferences++;
        } else {
          records.set(feature.id, feature);
          (world[layer] as Square[FeatureLayer][number][]).push(feature);
        }
      }
    }
    metrics.features[layer] = records.size;
    ensure(records.size === manifest.featureCounts[layer], 'wrong merged count for ' + layer);
  }
  world.buildings = world.buildings.map(stationBuildingEnvelope);
  // Check the archived source counts above, then give the scene and physics the same playable ways.
  const historicalWay = (way: Way) => !historicBridgeExcluded(way.id);
  world.roads = world.roads.filter(historicalWay);
  // The base region crop removes road centerlines inside the P2 cell union.
  // These source OSM carriageways were also absent from the delivered P2 roads.
  const deliveredRoads = new Set(world.roads.map(way => way.id));
  for (const road of bolshevistskaya.roads) {
    if (!deliveredRoads.has(road.id))
      world.roads.push({ ...road, points: road.points as Point[] });
  }
  world.paths = world.paths.filter(historicalWay);
  const owner = (layer: FeatureLayer, id: string, position: Point) => {
    const candidates = memberships.get(layer + ':' + id);
    if (!candidates) return undefined;
    return (candidates.find(row => contains(row.bounds, position)) ??
      candidates.reduce((best, row) => distance(row.bounds, position) < distance(best.bounds, position) ? row : best)).id;
  };
  let previous: readonly string[] = [];
  const update = (position: Point): DistrictZone => {
    ensure(point(position), 'invalid zone position');
    const [x, z] = position;
    const radius = 260, size = manifest.cellSize;
    const nearby: { row: CellIndex; gap: number }[] = [];
    for (let ix = Math.ceil((x - radius) / size) - 1; ix <= Math.floor((x + radius) / size); ix++) {
      for (let iz = Math.ceil((z - radius) / size) - 1; iz <= Math.floor((z + radius) / size); iz++) {
        const row = index.get(`c${ix}_${iz}`);
        if (!row) continue;
        const gap = distance(row.bounds, position);
        if (gap <= radius) nearby.push({ row, gap });
      }
    }
    nearby.sort((a, b) => a.gap - b.gap || a.row.id.localeCompare(b.row.id));
    const center = index.get(`c${Math.floor(x / size)}_${Math.floor(z / size)}`)?.id ?? null;
    const active = nearby.filter(({ gap }) => gap <= 96).map(({ row }) => row.id);
    const preload = nearby.filter(({ gap }) => gap > 96).map(({ row }) => row.id);
    const entered = active.filter(id => !previous.includes(id));
    const exited = previous.filter(id => !active.includes(id));
    previous = active;
    return { center, active, preload, visible: [...active, ...preload], entered, exited };
  };
  return { manifest, world, streetMap: new StreetMap(world), cells: cells as ReadonlyMap<string, Cell>, runtimeRoads, metrics, owner, update,
    featureCells: (layer: FeatureLayer, id: string) => (memberships.get(layer + ':' + id) ?? []).map(row => row.id) };
}
