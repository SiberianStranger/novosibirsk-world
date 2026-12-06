import type * as T from 'three';
import { buildingVisualCodes, canonicalBuildingId, visualUses, type BuildingVisualUse } from '../../world/building-use';
import { windowFraction, windowSeed } from './window-occupancy';

export type GenericWindowAddress = readonly [number, number, number];

export function genericWindowAddress(id: string, kind: string, part: boolean,
  a: readonly number[], b: readonly number[]): GenericWindowAddress {
  const idKey = canonicalBuildingId(id);
  const [upper, ground] = buildingVisualCodes(idKey, kind, part);
  const orientation = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const normal = Math.round(orientation * 360 / Math.PI);
  const intercept = Math.round(a[0] * Math.sin(orientation) - a[1] * Math.cos(orientation));
  return [upper, ground, windowSeed(idKey + '/' + normal + '/' + intercept)];
}

export function genericWindowFraction(use: BuildingVisualUse, minute: number) {
  switch (use) {
    case 'dormitory': return windowFraction('home', minute) * .88 + windowFraction('lodging', minute) * .12;
    case 'school': return windowFraction('office', minute) * .36;
    case 'industrial': return windowFraction('shift', minute) * .44;
    case 'dark': return 0;
    default: return windowFraction(use, minute);
  }
}

const fragment = /* glsl */`
#ifdef USE_EMISSIVEMAP
  if (genericWindowStrength > .0001) {
    vec2 roomCell = floor(vEmissiveMapUv * vec2(4., 2.));
    float profile = roomCell.y < .5 ? vBuildingWindow.y : vBuildingWindow.x;
    float fraction = genericWindowDay[int(profile + .5)];
    float room = fract(sin(dot(roomCell, vec2(12.9898, 78.233)) + vBuildingWindow.z * 91.17) * 43758.5453);
    float lit = smoothstep(room - .025, room + .025, fraction) * step(.001, fraction);
    float transmission = texture2D(emissiveMap, vEmissiveMapUv).r;
    vec3 tone = mix(vec3(1., .57, .29), vec3(.76, .87, 1.), fract(room * 11.83) * .52);
    totalEmissiveRadiance += tone * (genericWindowStrength * transmission * lit * (.68 + .36 * room));
  }
#endif
`;

const marked = new WeakSet<T.Material>();
export function markGenericWindowMaterial<M extends T.Material>(material: M): M {
  marked.add(material);
  return material;
}

export function createGenericWindowLighting() {
  const strength = { value: 0 };
  const shares = { value: new Float32Array(visualUses.length) };
  const registered = new WeakSet<T.Material>();
  let materials = 0;
  function register(material: T.Material) {
    if (!marked.has(material) || registered.has(material)) return;
    registered.add(material);
    materials++;
    const previous = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + '|generic-window-r1';
    material.onBeforeCompile = function(shader, renderer) {
      previous.call(this, shader, renderer);
      Object.assign(shader.uniforms, { genericWindowStrength: strength, genericWindowDay: shares });
      shader.vertexShader = 'attribute vec3 buildingWindow;\nvarying vec3 vBuildingWindow;\n' +
        shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvBuildingWindow=buildingWindow;');
      shader.fragmentShader = 'uniform float genericWindowStrength;\nuniform float genericWindowDay[' +
        visualUses.length + '];\nvarying vec3 vBuildingWindow;\n' +
        shader.fragmentShader.replace('#include <emissivemap_fragment>', fragment);
    };
    material.needsUpdate = true;
  }
  function update(minute: number, outdoor: boolean, solar: number) {
    const twilight = Math.max(0, Math.min(1, (solar + 5) / 11));
    strength.value = outdoor ? .85 * (1 - twilight * twilight * (3 - 2 * twilight)) : 0;
    visualUses.forEach((use, i) => { shares.value[i] = genericWindowFraction(use, minute); });
  }
  return { register, update, stats: () => ({ materials, strength: strength.value }) };
}
