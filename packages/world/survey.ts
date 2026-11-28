import type { Square } from './area';

export interface SurveyView {
  x: number;
  z: number;
  height: number;
  heading: number;
  pitch: number;
  hfov: number;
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
  return {
    x: field('x', bounds.minX, bounds.maxX),
    z: field('z', bounds.minZ, bounds.maxZ),
    height: field('height', 0.3, 60),
    heading: field('heading', 0, 360),
    pitch: field('pitch', -85, 85),
    hfov: field('hfov', 10, 150),
  };
}
