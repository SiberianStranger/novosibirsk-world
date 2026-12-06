import visualLeads from '../../data/catalogs/building-use-visual-leads.json';
import policy from '../../data/catalogs/building-use-policy.json';

export const buildingUseEpoch = policy.epoch;
export const visualUses = ['unknown', 'home', 'dormitory', 'office', 'school', 'retail', 'lodging',
  'shift', 'industrial', 'dark'] as const;
export type BuildingVisualUse = typeof visualUses[number];
export type BuildingUsage = 'residential' | 'nonresidential' | 'mixed' | 'unknown';

const byKind = new Map<string, BuildingVisualUse>(
  Object.entries(policy.profiles).flatMap(([profile, kinds]) =>
    kinds.map(kind => [kind, profile as BuildingVisualUse] as const)),
);
const evidenceLeads: Readonly<Record<string, readonly string[]>> = visualLeads;
const known: Readonly<Record<string, readonly string[]>> = policy.known;

export function canonicalBuildingId(id: string) {
  return /^(?:way|relation)\/\d+/.exec(id)?.[0] ?? id;
}

export function classifyBuilding(id: string, kind: string, part = false) {
  const canonicalId = canonicalBuildingId(id);
  const record = known[canonicalId];
  const usage = (record?.[0] ?? 'unknown') as BuildingUsage;
  const lead = evidenceLeads[canonicalId];
  const upper = (record?.[1] ?? (part ? 'unknown' : byKind.get(kind) ?? lead?.[0]) ?? 'unknown') as BuildingVisualUse;
  const ground = (record?.[2] ?? upper) as BuildingVisualUse;
  const evidence = record?.[3] && policy.sources[record[3] as keyof typeof policy.sources];
  return { canonicalId, usage, upper, ground, evidence: evidence || undefined,
    visualEvidence: record?.[3] ?? (part ? undefined : byKind.has(kind) ? 'osm-kind' : lead?.[1]),
    confidence: record ? 'supported' : 'unknown', epoch: record ? buildingUseEpoch : null } as const;
}

export function buildingVisualCodes(id: string, kind: string, part = false) {
  const { upper, ground } = classifyBuilding(id, kind, part);
  return [visualUses.indexOf(upper), visualUses.indexOf(ground)] as const;
}
