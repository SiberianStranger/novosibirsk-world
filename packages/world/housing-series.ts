import type { Building, Point } from './area';

export type HousingSeriesId =
  | '1-468'
  | '1-447'
  | '1-464'
  | '111-97'
  | 'stalinka'
  | 'khrushchyovka'
  | 'brezhnevka'
  | 'modern-monolith';

export type BuildingMaterialKind = 'brick' | 'panel' | 'plaster' | 'concrete' | 'wood' | 'metal' | 'glass';
export type BuildingRoofShape = 'flat' | 'gabled' | 'hipped' | 'pyramidal';
export type BalconyPattern = 'none' | 'alternating' | 'paired' | 'grouped' | 'loggia' | 'classic';

export interface HousingSeriesDescriptor {
  readonly id: HousingSeriesId;
  readonly label: string;
  readonly eraRange: readonly [number, number];
  readonly material: BuildingMaterialKind;
  readonly wallTint: readonly [number, number, number];
  readonly trimTint: readonly [number, number, number];
  readonly roofTint: readonly [number, number, number];
  readonly roofShape: BuildingRoofShape;
  readonly parapetM: number;
  readonly storeyHeightM: number;
  readonly bayWidthM: number;
  readonly balconyPattern: BalconyPattern;
  readonly balconyDepthM: number;
  readonly plinthM: number;
  readonly stairCore: boolean;
}

export interface BuildingEnrichmentFields {
  roofShape?: string;
  buildingColour?: string;
  buildingMaterial?: string;
  startDate?: string;
  seriesGroup?: string;
}

export type EnrichedBuilding = Building & BuildingEnrichmentFields;

export interface ResolvedBuildingArchetype {
  readonly series: HousingSeriesId | null;
  readonly material: BuildingMaterialKind;
  readonly wallTint: readonly [number, number, number];
  readonly trimTint: readonly [number, number, number];
  readonly roofTint: readonly [number, number, number];
  readonly roofShape: BuildingRoofShape;
  readonly roofRiseM: number;
  readonly parapetM: number;
  readonly plinthM: number;
  readonly bayWidthM: number;
  readonly balconyPattern: BalconyPattern;
  readonly balconyDepthM: number;
  readonly stairCore: boolean;
}

export const HOUSING_SERIES: Readonly<Record<HousingSeriesId, HousingSeriesDescriptor>> = {
  '1-468': {
    id: '1-468',
    label: 'Series 1-468 wide-bay Siberian panel',
    eraRange: [1964, 1987],
    material: 'panel',
    wallTint: [0.89, 0.87, 0.82],
    trimTint: [0.76, 0.74, 0.69],
    roofTint: [0.50, 0.50, 0.49],
    roofShape: 'flat',
    parapetM: 0.45,
    storeyHeightM: 2.85,
    bayWidthM: 3.2,
    balconyPattern: 'alternating',
    balconyDepthM: 1.05,
    plinthM: 0.75,
    stairCore: true,
  },
  '1-447': {
    id: '1-447',
    label: 'Series 1-447 5-storey brick',
    eraRange: [1958, 1972],
    material: 'brick',
    wallTint: [0.93, 0.84, 0.75],
    trimTint: [0.83, 0.79, 0.72],
    roofTint: [0.46, 0.43, 0.41],
    roofShape: 'hipped',
    parapetM: 0.25,
    storeyHeightM: 2.75,
    bayWidthM: 3.0,
    balconyPattern: 'paired',
    balconyDepthM: 0.95,
    plinthM: 0.85,
    stairCore: true,
  },
  '1-464': {
    id: '1-464',
    label: 'Series 1-464 narrow-step panel',
    eraRange: [1959, 1976],
    material: 'panel',
    wallTint: [0.85, 0.87, 0.85],
    trimTint: [0.74, 0.76, 0.74],
    roofTint: [0.49, 0.50, 0.49],
    roofShape: 'flat',
    parapetM: 0.40,
    storeyHeightM: 2.70,
    bayWidthM: 2.8,
    balconyPattern: 'grouped',
    balconyDepthM: 0.95,
    plinthM: 0.70,
    stairCore: true,
  },
  '111-97': {
    id: '111-97',
    label: 'Series 111-97 Siberian 9-10 storey panel',
    eraRange: [1975, 2005],
    material: 'panel',
    wallTint: [0.89, 0.92, 0.94],
    trimTint: [0.72, 0.78, 0.82],
    roofTint: [0.51, 0.53, 0.54],
    roofShape: 'flat',
    parapetM: 0.85,
    storeyHeightM: 2.85,
    bayWidthM: 3.3,
    balconyPattern: 'loggia',
    balconyDepthM: 1.15,
    plinthM: 0.90,
    stairCore: true,
  },
  stalinka: {
    id: 'stalinka',
    label: 'Stalinka neoclassical / constructivist masonry',
    eraRange: [1930, 1956],
    material: 'plaster',
    wallTint: [0.97, 0.88, 0.75],
    trimTint: [0.92, 0.88, 0.80],
    roofTint: [0.47, 0.36, 0.32],
    roofShape: 'hipped',
    parapetM: 0.55,
    storeyHeightM: 3.45,
    bayWidthM: 3.4,
    balconyPattern: 'classic',
    balconyDepthM: 1.0,
    plinthM: 1.10,
    stairCore: false,
  },
  khrushchyovka: {
    id: 'khrushchyovka',
    label: 'Khrushchyovka 4-5 storey mass housing',
    eraRange: [1957, 1970],
    material: 'brick',
    wallTint: [0.89, 0.84, 0.77],
    trimTint: [0.78, 0.75, 0.70],
    roofTint: [0.49, 0.49, 0.47],
    roofShape: 'flat',
    parapetM: 0.30,
    storeyHeightM: 2.72,
    bayWidthM: 2.9,
    balconyPattern: 'paired',
    balconyDepthM: 0.95,
    plinthM: 0.75,
    stairCore: true,
  },
  brezhnevka: {
    id: 'brezhnevka',
    label: 'Brezhnevka 9-12 storey panel/brick',
    eraRange: [1971, 1991],
    material: 'panel',
    wallTint: [0.88, 0.88, 0.85],
    trimTint: [0.75, 0.77, 0.78],
    roofTint: [0.51, 0.52, 0.51],
    roofShape: 'flat',
    parapetM: 0.70,
    storeyHeightM: 2.82,
    bayWidthM: 3.2,
    balconyPattern: 'loggia',
    balconyDepthM: 1.10,
    plinthM: 0.85,
    stairCore: true,
  },
  'modern-monolith': {
    id: 'modern-monolith',
    label: 'Post-1991 monolith / ventilated facade tower',
    eraRange: [1992, 2026],
    material: 'plaster',
    wallTint: [0.95, 0.93, 0.89],
    trimTint: [0.66, 0.69, 0.73],
    roofTint: [0.53, 0.54, 0.55],
    roofShape: 'flat',
    parapetM: 0.95,
    storeyHeightM: 3.05,
    bayWidthM: 3.5,
    balconyPattern: 'loggia',
    balconyDepthM: 1.20,
    plinthM: 1.20,
    stairCore: false,
  },
};

const SERIES_ALIASES: Readonly<Record<string, HousingSeriesId>> = {
  '1-468': '1-468',
  '1-447': '1-447',
  '1-464': '1-464',
  '1-46': '1-464',
  '111-97': '111-97',
  '1-97': '111-97',
  '1-90': 'brezhnevka',
  '111-90': 'brezhnevka',
  '1-466': '1-464',
  '1-335': 'khrushchyovka',
  '1-419': 'khrushchyovka',
  '1-528': 'khrushchyovka',
  stalinka: 'stalinka',
  khrushchyovka: 'khrushchyovka',
  brezhnevka: 'brezhnevka',
  'modern-monolith': 'modern-monolith',
};

const NAMED_COLOURS: Readonly<Record<string, readonly [number, number, number]>> = {
  white: [0.95, 0.95, 0.93],
  beige: [0.90, 0.84, 0.72],
  cream: [0.95, 0.91, 0.80],
  yellow: [0.93, 0.85, 0.61],
  ochre: [0.87, 0.72, 0.50],
  orange: [0.89, 0.67, 0.50],
  red: [0.76, 0.45, 0.39],
  brown: [0.68, 0.55, 0.46],
  terracotta: [0.80, 0.53, 0.42],
  pink: [0.89, 0.76, 0.74],
  grey: [0.78, 0.79, 0.79],
  gray: [0.78, 0.79, 0.79],
  lightgrey: [0.87, 0.87, 0.86],
  lightgray: [0.87, 0.87, 0.86],
  darkgrey: [0.60, 0.62, 0.63],
  darkgray: [0.60, 0.62, 0.63],
  blue: [0.71, 0.80, 0.88],
  lightblue: [0.79, 0.87, 0.93],
  green: [0.73, 0.82, 0.74],
  lightgreen: [0.80, 0.88, 0.79],
  maroon: [0.63, 0.40, 0.39],
  tan: [0.84, 0.75, 0.62],
};

const RESIDENTIAL_KINDS = new Set(['apartments', 'residential', 'dormitory', 'house', 'detached']);

/** Parse an OSM `building:colour` tag (#rrggbb, #rgb, or named colour) into normalized RGB [0..1]. */
export function parseBuildingColour(raw?: string): readonly [number, number, number] | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/[_\s-]+/g, '');
  const named = NAMED_COLOURS[cleaned];
  if (named) return named;
  const hex6 = /^#([0-9a-f]{6})$/.exec(cleaned);
  if (hex6) {
    const v = parseInt(hex6[1], 16);
    return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
  }
  const hex3 = /^#([0-9a-f]{3})$/.exec(cleaned);
  if (hex3) {
    const [r, g, b] = hex3[1].split('').map(c => parseInt(c + c, 16) / 255);
    return [r, g, b];
  }
  return undefined;
}

/** Extract a 4-digit construction year (1880..2026) from an OSM `start_date` string. */
export function parseStartYear(raw?: string): number | undefined {
  if (!raw) return undefined;
  const match = /\b(18[89]\d|19\d\d|20[0-2]\d)\b/.exec(raw);
  return match ? Number(match[1]) : undefined;
}

/** Normalize an OSM `building:material` tag into a coarse material family. */
export function normalizeMaterial(raw?: string): BuildingMaterialKind | undefined {
  if (!raw) return undefined;
  const v = raw.trim().toLowerCase();
  if (v.includes('brick')) return 'brick';
  if (v.includes('panel') || v.includes('concrete_block') || v.includes('precast')) return 'panel';
  if (v.includes('plaster') || v.includes('stucco') || v.includes('render')) return 'plaster';
  if (v.includes('concrete') || v.includes('monolith')) return 'concrete';
  if (v.includes('wood') || v.includes('timber') || v.includes('log')) return 'wood';
  if (v.includes('metal') || v.includes('steel') || v.includes('aluminium')) return 'metal';
  if (v.includes('glass')) return 'glass';
  return undefined;
}

/** Normalize an OSM `roof:shape` tag to the supported procedural roof family. */
export function normalizeRoofShape(raw?: string): BuildingRoofShape | undefined {
  if (!raw) return undefined;
  const v = raw.trim().toLowerCase();
  if (v === 'gabled' || v === 'gable' || v === 'saltbox' || v === 'half-hipped') return 'gabled';
  if (v === 'hipped' || v === 'mansard') return 'hipped';
  if (v === 'pyramidal') return 'pyramidal';
  if (v === 'flat' || v === 'skillion') return 'flat';
  return undefined;
}

/** Resolve explicit series code/group string (e.g. '1-468', '1-464-А', '111-97') to a HousingSeriesId. */
export function normalizeSeriesId(raw?: string): HousingSeriesId | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, '');
  if (cleaned in SERIES_ALIASES) return SERIES_ALIASES[cleaned];
  for (const [prefix, id] of Object.entries(SERIES_ALIASES)) {
    if (cleaned.startsWith(prefix)) return id;
  }
  return null;
}

function footprintSpan(ring: readonly Point[]) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const dx = maxX - minX, dz = maxZ - minZ;
  const shortSide = Math.min(dx, dz), longSide = Math.max(dx, dz);
  return { shortSide, longSide };
}

/** Infer housing series from explicit seriesGroup, startDate, storeys, material, and footprint geometry. */
export function inferHousingSeries(b: EnrichedBuilding): HousingSeriesId | null {
  const explicit = normalizeSeriesId(b.seriesGroup);
  if (explicit) return explicit;
  if (b.part || b.baseHeight > 0) return null;
  const levels = b.levels ?? Math.max(1, Math.round(b.height / 3.0));
  const residential = RESIDENTIAL_KINDS.has(b.kind) || (b.kind === 'yes' && levels >= 4);
  if (!residential || levels < 2) return null;
  if (b.kind === 'detached' || b.kind === 'house') return null;

  const year = parseStartYear(b.startDate);
  const material = normalizeMaterial(b.buildingMaterial);
  const { shortSide, longSide } = b.rings[0]?.length ? footprintSpan(b.rings[0]) : { shortSide: 12, longSide: 40 };

  if (year !== undefined) {
    if (year <= 1956 && levels <= 7) return 'stalinka';
    if (year <= 1970 && levels <= 6) return material === 'panel' ? '1-464' : '1-447';
    if (year <= 1991) return levels >= 8 ? '111-97' : material === 'brick' ? '1-447' : '1-468';
    return levels >= 10 ? 'modern-monolith' : '111-97';
  }

  // Cautious structural heuristic for un-dated multi-family slabs only.
  if (b.kind === 'apartments' || b.kind === 'residential' || b.kind === 'dormitory') {
    if (levels >= 12) return 'modern-monolith';
    if (levels >= 8 && levels <= 11 && longSide >= 22) return '111-97';
    if (levels === 5 && shortSide >= 9 && shortSide <= 18 && longSide >= 28) {
      return material === 'brick' ? '1-447' : material === 'panel' ? '1-468' : 'khrushchyovka';
    }
    if (levels >= 6 && levels <= 7) return 'brezhnevka';
    if (levels >= 3 && levels <= 4 && material === 'plaster') return 'stalinka';
  }
  return null;
}

const DEFAULT_ARCHETYPE: ResolvedBuildingArchetype = {
  series: null,
  material: 'concrete',
  wallTint: [1.0, 1.0, 1.0],
  trimTint: [0.75, 0.72, 0.66],
  roofTint: [0.58, 0.57, 0.55],
  roofShape: 'flat',
  roofRiseM: 0,
  parapetM: 0.17,
  plinthM: 0.72,
  bayWidthM: 3.15,
  balconyPattern: 'none',
  balconyDepthM: 0,
  stairCore: false,
};

/** Resolve complete procedural facade, material, colour, and roof descriptors for a building. */
export function resolveBuildingArchetype(b: EnrichedBuilding): ResolvedBuildingArchetype {
  const seriesId = inferHousingSeries(b);
  const spec = seriesId ? HOUSING_SERIES[seriesId] : null;
  const explicitMaterial = normalizeMaterial(b.buildingMaterial);
  const explicitColour = parseBuildingColour(b.buildingColour);
  const explicitRoof = normalizeRoofShape(b.roofShape);

  const material: BuildingMaterialKind =
    explicitMaterial ??
    spec?.material ??
    (b.kind === 'industrial' || b.kind === 'warehouse' || b.kind === 'hangar' || b.kind === 'garages' || b.kind === 'garage'
      ? 'metal'
      : 'concrete');

  const wallTint: readonly [number, number, number] =
    explicitColour ??
    spec?.wallTint ??
    (material === 'brick'
      ? [0.90, 0.78, 0.70]
      : material === 'metal'
        ? [0.83, 0.87, 0.89]
        : DEFAULT_ARCHETYPE.wallTint);

  const canPitch = b.rings.length === 1 && (b.rings[0]?.length ?? 0) >= 4 && (b.rings[0]?.length ?? 0) <= 10 && !b.part;
  let roofShape: BuildingRoofShape = explicitRoof ?? spec?.roofShape ?? 'flat';
  if (roofShape !== 'flat' && !canPitch) roofShape = 'flat';

  const { shortSide } = b.rings[0]?.length ? footprintSpan(b.rings[0]) : { shortSide: 10 };
  const roofRiseM =
    roofShape === 'flat'
      ? 0
      : Math.min(3.6, Math.max(1.2, shortSide * (roofShape === 'pyramidal' ? 0.24 : 0.18)));

  const roofTint: readonly [number, number, number] =
    roofShape === 'flat'
      ? (spec?.roofTint ?? DEFAULT_ARCHETYPE.roofTint)
      : [0.46, 0.34, 0.30];

  return {
    series: seriesId,
    material,
    wallTint,
    trimTint: spec?.trimTint ?? DEFAULT_ARCHETYPE.trimTint,
    roofTint,
    roofShape,
    roofRiseM,
    parapetM: roofShape === 'flat' ? (spec?.parapetM ?? DEFAULT_ARCHETYPE.parapetM) : 0,
    plinthM: spec?.plinthM ?? DEFAULT_ARCHETYPE.plinthM,
    bayWidthM: spec?.bayWidthM ?? DEFAULT_ARCHETYPE.bayWidthM,
    balconyPattern: spec?.balconyPattern ?? 'none',
    balconyDepthM: spec?.balconyDepthM ?? 0,
    stairCore: spec?.stairCore ?? false,
  };
}
