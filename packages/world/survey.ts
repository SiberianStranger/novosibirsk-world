import type { Square } from './area';
import type { MetroStationKind } from './metro-dzerzhinskaya';

export interface SurveyView {
  x: number;
  z: number;
  height: number;
  heading: number;
  pitch: number;
  hfov: number;
  span?: number;
  metro?: MetroStationKind;
  metroDoors?: 'open'|'closed';
}
// This camera is opt-in, never writes a save and cannot move the player.
export function readSurvey(search: URLSearchParams, bounds: Square['bounds']): SurveyView | null {
  if (search.get('survey') !== '1') return null;
  function field(name: string, min: number, max: number) {
    const raw = search.get(name);
    if (raw === null || !raw.trim()) throw new Error('Missing survey parameter ' + name);
    const value = Number(raw);
    if (!Number.isFinite(value) || value < min || value > max)
      throw new Error('Invalid survey parameter ' + name);
    return value;
  }
  const metro=search.get('metro');
  if(metro!==null&&metro!=='lenin'&&metro!=='krasny'&&metro!=='sibirskaya'&&metro!=='garina')throw new Error('Invalid metro survey station');
  const doors=search.get('metroDoors');
  if(doors!==null&&(!metro||(doors!=='open'&&doors!=='closed')))throw new Error('Invalid metro survey doors');
  return {
    x: field('x', bounds.minX, bounds.maxX),
    z: field('z', bounds.minZ, bounds.maxZ),
    height: field('height', 0.05, 1200),
    heading: field('heading', 0, 360),
    pitch: field('pitch', -90, 90),
    hfov: field('hfov', 10, 150),
    span: search.has('span') ? field('span', 1, 2500) : undefined,
    metro: metro??undefined,
    metroDoors:doors??undefined,
  };
}
