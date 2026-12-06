/** Evidence is separate from the visual model. An OSM kind alone does not date a use. */
export type WindowUse = 'residential' | 'nonresidential' | 'mixed' | 'unknown';
export type WindowSubtype = 'home' | 'office' | 'retail' | 'shift' | 'lodging' | 'unknown';
export type WindowZone = 'upper' | 'shop' | 'stair' | 'other';
export interface WindowIdentity {
  canonicalId: string;
  usage: WindowUse;
  subtype: WindowSubtype;
  zone: WindowZone;
  confidence: 'confirmed' | 'supported' | 'tentative' | 'unknown';
  epoch: string | null;
  evidence?: string;
}
export const windowEpoch = '2022-01-31T16:59:59Z';
export function windowProfile(record: WindowIdentity): WindowSubtype {
  if (record.epoch !== windowEpoch || !record.evidence ||
      record.confidence === 'unknown' || record.confidence === 'tentative' || record.usage === 'unknown') return 'unknown';
  if (record.usage === 'mixed' && record.zone === 'other') return 'unknown';
  if (record.usage === 'residential') return 'home';
  if (record.usage === 'nonresidential' && record.subtype === 'home') return 'unknown';
  return record.subtype;
}

// Assumed occupancy fractions, independent of apparent solar brightness.
// They are art direction, not observations of the occupants.
const times = [0, 120, 240, 300, 420, 540, 960, 1080, 1200, 1320, 1380, 1440];
const share: Record<WindowSubtype, number[]> = {
  home:    [.42,.14,.09,.16,.46,.23,.24,.53,.79,.72,.59,.42],
  office:  [.14,.065,.045,.08,.25,.73,.71,.57,.37,.24,.18,.14],
  retail:  [.19,.10,.08,.12,.31,.75,.77,.85,.86,.65,.36,.19],
  shift:   [.42,.35,.32,.39,.53,.73,.69,.62,.59,.52,.46,.42],
  lodging: [.51,.28,.19,.24,.43,.32,.38,.54,.69,.67,.61,.51],
  unknown: [.18,.085,.065,.095,.18,.20,.20,.26,.33,.27,.22,.18],
};
export function windowFraction(profile: WindowSubtype, minute: number) {
  const t = ((minute % 1440) + 1440) % 1440;
  let i=1;
  while(i<times.length-1 && t>times[i])i++;
  const a=(t-times[i-1])/(times[i]-times[i-1]);
  return share[profile][i-1]+(share[profile][i]-share[profile][i-1])*a*a*(3-2*a);
}

export function windowSeed(key: string) {
  let h=2166136261;
  for(let i=0;i<key.length;i++) h=Math.imul(h^key.charCodeAt(i),16777619);
  h=Math.imul(h^(h>>>16),0x7feb352d);
  h=Math.imul(h^(h>>>15),0x846ca68b);
  return ((h^(h>>>16))>>>0)/4294967296;
}
