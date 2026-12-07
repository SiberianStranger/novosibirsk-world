import * as T from 'three';
import { environmentQuality } from './environment-state';
import type { VehicleEffectPose } from './night-lights';

const maxWisps = environmentQuality.high.wisps;
const maxRain = environmentQuality.high.rain;
const rainSpan = 36;
const ceilingGridSize = 16;

export interface RainCabinBounds {
  x: number;
  y: number;
  z: number;
  yaw: number;
  halfWidth: number;
  halfHeight: number;
  halfLength: number;
}

export interface ParticleWeatherOptions {
  /** Road water film factor in [0, 1]; enables wet-tyre spray when > 0.15 and suppresses dry dust. */
  wetness?: number;
  /** Unified horizontal wind vector in m/s (with gusts) driving raindrop slant & mist drift. */
  wind?: { x: number; z: number; speedMps?: number; gustMps?: number };
  /** Enclosed vehicle/bus/tram/train/cockpit OBB inside which raindrops are masked. */
  cabinBounds?: RainCabinBounds | null;
  /** Optional overhead ceiling/bridge soffit height query returning lowest ceiling Y above referenceY (or null if open sky). */
  ceilingHeight?: (x: number, z: number, referenceY: number) => number | null | undefined;
  /** Optional boolean point predicate returning true when world point (x, y, z) is sheltered under a roof/bridge/cabin. */
  isRainOccluded?: (x: number, y: number, z: number) => boolean;
}

/**
 * Pure geometric raindrop occlusion test matching the GPU rain vertex shader (cabin OBB + overhead roof/bridge soffit).
 */
export function isRainDropOccluded(
  point: { x: number; y: number; z: number },
  options?: Pick<ParticleWeatherOptions, 'cabinBounds' | 'ceilingHeight' | 'isRainOccluded'>,
  referenceY = point.y,
): boolean {
  if (!options) return false;
  if (options.isRainOccluded?.(point.x, point.y, point.z)) return true;
  const cabin = options.cabinBounds;
  if (cabin && cabin.halfWidth > 0 && cabin.halfHeight > 0 && cabin.halfLength > 0) {
    const rx = point.x - cabin.x;
    const ry = point.y - cabin.y;
    const rz = point.z - cabin.z;
    const cs = Math.cos(cabin.yaw);
    const sn = Math.sin(cabin.yaw);
    // Codebase yaw convention: forward = (sin(yaw), 0, cos(yaw)), right = (cos(yaw), 0, -sin(yaw))
    const localX = rx * cs - rz * sn;
    const localZ = rx * sn + rz * cs;
    if (
      Math.abs(localX) < cabin.halfWidth &&
      Math.abs(ry) < cabin.halfHeight &&
      Math.abs(localZ) < cabin.halfLength
    ) {
      return true;
    }
  }
  if (options.ceilingHeight) {
    const ceilingY = options.ceilingHeight(point.x, point.z, referenceY);
    if (typeof ceilingY === 'number' && Number.isFinite(ceilingY) && point.y < ceilingY) {
      return true;
    }
  }
  return false;
}

export function deriveVehicleCabinBounds(pose: VehicleEffectPose): RainCabinBounds {
  if (pose.bus) {
    return {
      x: pose.x,
      y: pose.y + 1.64,
      z: pose.z,
      yaw: pose.yaw,
      halfWidth: 1.24,
      halfHeight: 1.38,
      halfLength: 5.85,
    };
  }
  return {
    x: pose.x,
    y: pose.y + 0.88,
    z: pose.z,
    yaw: pose.yaw,
    halfWidth: 0.78,
    halfHeight: 0.58,
    halfLength: 1.82,
  };
}

type WispKind = 'exhaust' | 'dust' | 'spray';

export function createWeatherParticles(scene: T.Scene) {
  let seed = 83371;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const rainSeeds = new Float32Array(maxRain * 6), endpoints = new Float32Array(maxRain * 2);
  for (let i = 0; i < maxRain; i++) {
    const n = i * 6;
    rainSeeds[n] = rainSeeds[n + 3] = random();
    rainSeeds[n + 1] = rainSeeds[n + 4] = random();
    rainSeeds[n + 2] = rainSeeds[n + 5] = random();
    endpoints[i * 2 + 1] = 1;
  }
  const lights = Array.from({ length: 4 }, () => new T.Vector4());
  const cones = Array.from({ length: 4 }, () => new T.Vector4());
  const radii = new T.Vector4();

  // Pre-allocated 16x16 overhead ceiling map (255 = open sky; 0..254 = ceilingY in [emitter.y - 12, emitter.y + 20]).
  const ceilingData = new Uint8Array(ceilingGridSize * ceilingGridSize);
  ceilingData.fill(255);
  const ceilingTexture = new T.DataTexture(ceilingData, ceilingGridSize, ceilingGridSize, T.RedFormat);
  ceilingTexture.name = 'Camera-local rain roof occlusion';
  ceilingTexture.magFilter = T.LinearFilter;
  ceilingTexture.minFilter = T.LinearFilter;
  ceilingTexture.wrapS = T.ClampToEdgeWrapping;
  ceilingTexture.wrapT = T.ClampToEdgeWrapping;
  ceilingTexture.generateMipmaps = false;
  ceilingTexture.needsUpdate = true;

  const rainGeometry = new T.BufferGeometry();
  rainGeometry.setAttribute('position', new T.BufferAttribute(rainSeeds, 3));
  rainGeometry.setAttribute('tip', new T.BufferAttribute(endpoints, 1));
  const rainUniforms = {
    windClock: { value: 0 },
    windPhase: { value: new T.Vector2(0, 0) },
    windSlant: { value: new T.Vector2(-0.08, -0.035) },
    strength: { value: 0 },
    night: { value: 0 },
    emitter: { value: new T.Vector3() },
    cabinOrigin: { value: new T.Vector4(0, 0, 0, 0) },
    cabinHalf: { value: new T.Vector3(0, 0, 0) },
    ceilingMap: { value: ceilingTexture },
    lights: { value: lights },
    cones: { value: cones },
    radii: { value: radii },
  };
  const rain = new T.LineSegments(rainGeometry, new T.ShaderMaterial({
    depthWrite: false, transparent: true, uniforms: rainUniforms,
    vertexShader: /* glsl */`
      uniform float windClock, strength, night;
      uniform vec2 windPhase, windSlant;
      uniform vec3 emitter, cabinHalf;
      uniform vec4 cabinOrigin;
      uniform sampler2D ceilingMap;
      uniform vec4 lights[4], cones[4], radii;
      attribute float tip;
      varying vec4 rainColor;
      void main() {
        vec3 base = emitter + vec3(
          (fract(position.x + windPhase.x) - .5) * 36.0,
          fract(position.y - windClock * (.61 + position.z * .22)) * 21.0 - 12.0,
          (fract(position.z + windPhase.y) - .5) * 36.0);
        float streakScale = .25 + position.y * .36;
        vec3 p = base + tip * vec3(windSlant.x * (0.7 + position.y * 0.6), streakScale, windSlant.y * (0.7 + position.y * 0.6));
        float edge = 1.0 - smoothstep(13.0, 18.0, length(p.xz - emitter.xz));
        float distanceToEye = length(p - cameraPosition);
        float alpha = strength * edge * smoothstep(.45, 2.5, distanceToEye) * (1.0 - smoothstep(11.0, 22.0, distanceToEye));

        // Mask raindrops beneath bridges, overpasses, and shelter roofs.
        vec2 ceilUv = clamp((base.xz - emitter.xz) / 36.0 + 0.5, 0.0, 1.0);
        float ceilSample = texture2D(ceilingMap, ceilUv).r;
        if (ceilSample < 0.998) {
          float ceilingY = emitter.y - 12.0 + (ceilSample * (255.0 / 254.0)) * 32.0;
          if (base.y < ceilingY) alpha = 0.0;
        }

        // Mask raindrops inside enclosed vehicle/bus/tram/train/cockpit cabins.
        if (cabinHalf.x > 0.0) {
          vec3 rel = base - cabinOrigin.xyz;
          float cs = cos(cabinOrigin.w), sn = sin(cabinOrigin.w);
          vec3 local = vec3(rel.x * cs - rel.z * sn, rel.y, rel.x * sn + rel.z * cs);
          if (abs(local.x) < cabinHalf.x && abs(local.y) < cabinHalf.y && abs(local.z) < cabinHalf.z) {
            alpha = 0.0;
          }
        }
        if (alpha <= 0.0001) p = base;

        float lit = 0.0;
        for (int i = 0; i < 4; i++) {
          float d = length(p - lights[i].xyz);
          float alignment = dot((p - lights[i].xyz) / max(.01, d), cones[i].xyz);
          float cone = cones[i].w < 0. ? 1. : smoothstep(cones[i].w, min(1., cones[i].w + .09), alignment);
          lit += lights[i].w * cone * (1.0 - smoothstep(1.0, radii[i], d));
        }
        vec3 color = mix(vec3(.51, .68, .83), vec3(.19, .31, .53), night);
        color = mix(color, vec3(1.0, .78, .48), min(.85, lit));
        rainColor = vec4(color, alpha * mix(.32, .17, tip) * (1.0 + lit * .65));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      varying vec4 rainColor;
      void main() {
        gl_FragColor = rainColor;
        #include <colorspace_fragment>
      }
    `,
  }));
  rain.name = 'Camera-local bounded rainfall';
  rain.frustumCulled = false;
  rain.renderOrder = 8;
  scene.add(rain);

  const positions = new Float32Array(maxWisps * 3), appearances = new Float32Array(maxWisps * 4);
  const wispGeometry = new T.BufferGeometry();
  const position = new T.BufferAttribute(positions, 3).setUsage(T.DynamicDrawUsage);
  const appearance = new T.BufferAttribute(appearances, 4).setUsage(T.DynamicDrawUsage);
  wispGeometry.setAttribute('position', position);
  wispGeometry.setAttribute('appearance', appearance);
  const uniforms = { viewport: { value: 720 }, ambient: { value: new T.Color() } };
  const wisps = new T.Points(wispGeometry, new T.ShaderMaterial({
    depthWrite: false, transparent: true, uniforms,
    vertexShader: /* glsl */`
      uniform float viewport;
      attribute vec4 appearance;
      varying vec3 wisp;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(appearance.x * viewport * projectionMatrix[1][1] / max(.6, -view.z), 1.0, 96.0);
        gl_Position = projectionMatrix * view;
        wisp = appearance.yzw;
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 ambient;
      varying vec3 wisp;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r = dot(p, p);
        float shape = max(0.0, 1.0 - r) * (.86 + .14 * sin(13.0 * p.x + 4.0 * p.y) * cos(10.0 * p.y));
        vec3 dryOrExhaust = mix(vec3(.58, .42, .25), vec3(.58, .65, .70), clamp(wisp.y, 0.0, 1.0));
        float sprayMix = clamp(wisp.y - 1.0, 0.0, 1.0);
        vec3 pigment = mix(dryOrExhaust, vec3(.75, .82, .88), sprayMix);
        vec3 color = mix(pigment * ambient, vec3(.78, .59, .39), min(.82, wisp.z));
        gl_FragColor = vec4(color, shape * shape * wisp.x);
        #include <colorspace_fragment>
      }
    `,
  }));
  wisps.name = 'Bounded wheel dust, wet spray and exhaust wisps';
  wisps.frustumCulled = false;
  wisps.renderOrder = 7;
  scene.add(wisps);

  const state = Array.from({ length: maxWisps }, () => ({
    x: 0, y: 0, z: 0, vx: 0, vz: 0, age: 0, lifetime: 0, kind: 'exhaust' as WispKind, strength: 1,
  }));
  let cursor = 0, rainTime = 0, windPhaseX = 0, windPhaseZ = 0, emissionTime = 0, visibleCount = 0;
  let dustCount = 0, exhaustCount = 0, sprayCount = 0;
  let rainOcclusion = 0, cabinMasked = false, ceilingClear = true;
  const lastCeilingOrigin = new T.Vector3(NaN, NaN, NaN);
  const particlePosition = new T.Vector3(), lightDirection = new T.Vector3(), lightTarget = new T.Vector3();

  function spawn(
    vehicle: VehicleEffectPose,
    kind: WispKind,
    side: number,
    limit: number,
    windX: number,
    windZ: number,
    wetness: number,
  ) {
    const p = state[cursor++ % limit];
    const exhaust = kind === 'exhaust';
    const spray = kind === 'spray';
    const yaw = vehicle.yaw, forward = Math.sin(yaw), along = Math.cos(yaw);
    const rear = vehicle.bus ? (exhaust ? 5.04 : 3.23) : (exhaust ? 2.17 : 1.38);
    const lateral = side * (vehicle.bus ? 1.02 : .74) + (random() - .5) * (spray ? .16 : .21);
    p.x = vehicle.x - forward * rear + along * lateral;
    p.y = vehicle.y + (exhaust ? (vehicle.bus ? .48 : .27) : spray ? .12 : .09);
    p.z = vehicle.z - along * rear - forward * lateral;
    const carry = exhaust ? .12 : spray ? .18 : .28;
    const kickBack = spray ? -Math.min(2.6, Math.abs(vehicle.speed) * 0.14) * Math.sign(vehicle.speed || 1) : 0;
    p.vx = (Math.max(-2.3, Math.min(2.3, vehicle.speed * carry)) + kickBack) * forward +
      windX * 0.22 + (random() - .5) * (spray ? .85 : .7);
    p.vz = (Math.max(-2.3, Math.min(2.3, vehicle.speed * carry)) + kickBack) * along +
      windZ * 0.22 + (random() - .5) * (spray ? .85 : .65);
    p.age = 0;
    p.lifetime = (exhaust ? .95 : spray ? .82 : 1.8) * (.77 + random() * .46);
    p.kind = kind;
    p.strength = spray ? Math.min(1, wetness * Math.min(1, Math.abs(vehicle.speed) / 14)) : 1;
  }

  function updateCeilingGrid(camera: T.Vector3, options?: ParticleWeatherOptions) {
    const hasHeight = typeof options?.ceilingHeight === 'function';
    const hasPredicate = typeof options?.isRainOccluded === 'function';
    if (!hasHeight && !hasPredicate) {
      if (!ceilingClear) {
        ceilingData.fill(255);
        ceilingTexture.needsUpdate = true;
        ceilingClear = true;
      }
      rainOcclusion = 0;
      return;
    }

    // Refresh 16x16 camera-local grid when observer shifts >= 1.1 m or when callbacks are supplied.
    const moved = !Number.isFinite(lastCeilingOrigin.x) ||
      Math.hypot(camera.x - lastCeilingOrigin.x, camera.y - lastCeilingOrigin.y, camera.z - lastCeilingOrigin.z) >= 1.1;
    if (!moved && !ceilingClear) return;

    lastCeilingOrigin.copy(camera);
    let occludedCells = 0;
    const cellStep = rainSpan / ceilingGridSize;
    const startOffset = -rainSpan * 0.5 + cellStep * 0.5;

    for (let iz = 0; iz < ceilingGridSize; iz++) {
      const worldZ = camera.z + startOffset + iz * cellStep;
      for (let ix = 0; ix < ceilingGridSize; ix++) {
        const worldX = camera.x + startOffset + ix * cellStep;
        const idx = iz * ceilingGridSize + ix;
        let ceilingY: number | null | undefined = null;

        if (hasHeight) {
          ceilingY = options!.ceilingHeight!(worldX, worldZ, camera.y);
        } else if (hasPredicate) {
          if (options!.isRainOccluded!(worldX, camera.y, worldZ)) {
            ceilingY = camera.y + 12;
          }
        }

        if (typeof ceilingY === 'number' && Number.isFinite(ceilingY) && ceilingY > camera.y - 11.5) {
          const clampedRel = Math.max(0, Math.min(32, ceilingY - (camera.y - 12)));
          ceilingData[idx] = Math.min(254, Math.max(0, Math.round((clampedRel / 32) * 254)));
          if (ceilingY >= camera.y) occludedCells++;
        } else {
          ceilingData[idx] = 255;
        }
      }
    }
    ceilingClear = false;
    ceilingTexture.needsUpdate = true;
    rainOcclusion = Number((occludedCells / (ceilingGridSize * ceilingGridSize)).toFixed(4));
  }

  function resolveCabin(
    camera: T.Vector3,
    vehicles: readonly VehicleEffectPose[],
    explicitCabin?: RainCabinBounds | null,
  ): RainCabinBounds | undefined {
    if (explicitCabin && explicitCabin.halfWidth > 0) return explicitCabin;
    if (explicitCabin === null) return undefined;
    for (const v of vehicles) {
      if (!v.focus) continue;
      if (Math.hypot(v.x - camera.x, v.z - camera.z) <= (v.bus ? 14 : 8)) {
        return deriveVehicleCabinBounds(v);
      }
    }
    return undefined;
  }

  function draw(
    camera: T.Vector3,
    dt: number,
    outdoor: boolean,
    intensity: number,
    night: number,
    width: number,
    rainCount: number,
    wispLimit: number,
    vehicles: readonly VehicleEffectPose[],
    spots: readonly T.SpotLight[],
    directional = false,
    options?: ParticleWeatherOptions,
  ) {
    const windX = options?.wind?.x ?? 1.62;
    const windZ = options?.wind?.z ?? 0.684;
    const wetness = Math.max(0, Math.min(1, options?.wetness ?? intensity));

    rain.visible = outdoor && intensity > .015;
    if (rain.visible) {
      rainTime = (rainTime + dt) % 2000;
      windPhaseX = (((windPhaseX + (windX / rainSpan) * dt) % 1) + 1) % 1;
      windPhaseZ = (((windPhaseZ + (windZ / rainSpan) * dt) % 1) + 1) % 1;
      rainUniforms.windClock.value = rainTime;
      rainUniforms.windPhase.value.set(windPhaseX, windPhaseZ);
      // Terminal drop speed ~9.2 m/s: streak tail points upwind proportionally to instantaneous wind + gust.
      rainUniforms.windSlant.value.set(
        Math.max(-0.48, Math.min(0.48, -windX * 0.049)),
        Math.max(-0.48, Math.min(0.48, -windZ * 0.049)),
      );
      rainUniforms.strength.value = intensity;
      rainUniforms.night.value = night;
      rainUniforms.emitter.value.copy(camera);

      updateCeilingGrid(camera, options);
      const cabin = resolveCabin(camera, vehicles, options?.cabinBounds);
      if (cabin) {
        rainUniforms.cabinOrigin.value.set(cabin.x, cabin.y, cabin.z, cabin.yaw);
        rainUniforms.cabinHalf.value.set(cabin.halfWidth, cabin.halfHeight, cabin.halfLength);
        cabinMasked = true;
      } else {
        rainUniforms.cabinHalf.value.set(0, 0, 0);
        cabinMasked = false;
      }

      for (let i = 0; i < 4; i++) {
        const lamp = spots[i];
        if (!lamp) { lights[i].set(0, 0, 0, 0); radii.setComponent(i, 20); continue; }
        lights[i].set(lamp.position.x, lamp.position.y, lamp.position.z, Math.min(1, lamp.intensity / 700));
        lightDirection.subVectors(lamp.target.position, lamp.position).normalize();
        cones[i].set(lightDirection.x, lightDirection.y, lightDirection.z, directional ? Math.cos(lamp.angle) : -1);
        radii.setComponent(i, directional ? lamp.distance : 20);
      }
      rainGeometry.setDrawRange(0, rainCount * 2);
    } else {
      cabinMasked = false;
      rainOcclusion = 0;
    }

    if (!outdoor) {
      for (const particle of state) particle.lifetime = 0;
      visibleCount = dustCount = exhaustCount = sprayCount = 0;
      rainOcclusion = 0;
      cabinMasked = false;
      emissionTime = 0;
      wisps.visible = false;
      return;
    }

    emissionTime += dt;
    if (emissionTime >= .12) {
      emissionTime %= .12;
      let emitted = 0;
      const dryRoad = wetness <= 0.15 && intensity < .42;
      const wetSprayActive = wetness > 0.15;
      for (const vehicle of vehicles) {
        if (emitted >= 12) break;
        if (vehicle.running === false || Math.hypot(vehicle.x - camera.x, vehicle.y - camera.y, vehicle.z - camera.z) > 45) continue;
        if (random() < (vehicle.bus ? .72 : .46)) {
          spawn(vehicle, 'exhaust', -1, wispLimit, windX, windZ, wetness);
          emitted++;
        }
        const absSpeed = Math.abs(vehicle.speed);
        if (dryRoad && absSpeed > 3 && (vehicle.slipping || vehicle.dusty)) {
          spawn(vehicle, 'dust', 1, wispLimit, windX, windZ, wetness);
          spawn(vehicle, 'dust', -1, wispLimit, windX, windZ, wetness);
          emitted += 2;
        } else if (wetSprayActive && absSpeed > 3.5) {
          spawn(vehicle, 'spray', 1, wispLimit, windX, windZ, wetness);
          spawn(vehicle, 'spray', -1, wispLimit, windX, windZ, wetness);
          emitted += 2;
        }
      }
    }

    visibleCount = dustCount = exhaustCount = sprayCount = 0;
    const windRelax = Math.min(1, dt * 0.85);
    for (let i = 0; i < state.length; i++) {
      const p = state[i];
      if (i >= wispLimit) p.lifetime = 0;
      p.age += dt;
      if (p.age >= p.lifetime) continue;
      const life = p.age / p.lifetime, offset = visibleCount * 3, style = visibleCount * 4;
      p.vx += (windX * 0.25 - p.vx) * windRelax * 0.35;
      p.vz += (windZ * 0.25 - p.vz) * windRelax * 0.35;
      p.x += p.vx * dt;
      const riseRate = p.kind === 'exhaust' ? .35 : p.kind === 'spray' ? .24 : .18;
      p.y += dt * riseRate * (1 - life * (p.kind === 'spray' ? .65 : .35));
      p.z += p.vz * dt;
      positions[offset] = p.x;
      positions[offset + 1] = p.y;
      positions[offset + 2] = p.z;
      appearances[style] = (p.kind === 'exhaust' ? .13 : p.kind === 'spray' ? .20 : .25) +
        life * (p.kind === 'exhaust' ? .57 : p.kind === 'spray' ? 1.08 : 1.35);
      const baseOpacity = p.kind === 'exhaust'
        ? .23
        : p.kind === 'spray'
          ? .28 * p.strength
          : .31 * (1 - intensity);
      appearances[style + 1] = Math.sin(Math.PI * life) * baseOpacity;
      // wisp.y pigment selector: 0 = dry dust, 1 = exhaust, 2 = wet wheel spray
      appearances[style + 2] = p.kind === 'exhaust' ? 1 : p.kind === 'spray' ? 2 : 0;
      let illumination = 0;
      for (const spot of spots) {
        if (spot.intensity < 1) continue;
        particlePosition.set(p.x, p.y, p.z).sub(spot.position);
        const distance = particlePosition.length();
        if (distance >= spot.distance || distance < .01) continue;
        const alignment = lightDirection.subVectors(spot.target.position, spot.position).normalize()
          .dot(lightTarget.copy(particlePosition).divideScalar(distance));
        const edge = Math.cos(spot.angle);
        if (alignment > edge) illumination += (1 - distance / spot.distance) * spot.intensity / 700 *
          (directional ? T.MathUtils.smoothstep(alignment, edge, Math.min(1, edge + .08)) : 1);
      }
      appearances[style + 3] = illumination;
      visibleCount++;
      if (p.kind === 'exhaust') exhaustCount++;
      else if (p.kind === 'spray') sprayCount++;
      else dustCount++;
    }
    uniforms.viewport.value = width;
    uniforms.ambient.value.setRGB(1 - .67 * night, 1 - .60 * night, 1 - .47 * night);
    wisps.visible = visibleCount > 0;
    wispGeometry.setDrawRange(0, visibleCount);
    if (visibleCount) position.needsUpdate = appearance.needsUpdate = true;
  }

  return {
    draw,
    stats: () => ({
      rainStrokes: rain.visible ? rainGeometry.drawRange.count / 2 : 0,
      wisps: visibleCount,
      dustWisps: dustCount,
      exhaustWisps: exhaustCount,
      sprayWisps: sprayCount,
    }),
    maskStats: () => ({
      rainOcclusion,
      cabinMasked,
      windSlant: rainUniforms.windSlant.value.toArray() as [number, number],
    }),
  };
}
