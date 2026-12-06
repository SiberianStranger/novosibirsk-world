import * as T from 'three';
import { environmentQuality } from './environment-state';
import type { VehicleEffectPose } from './night-lights';

const maxWisps = environmentQuality.high.wisps;
const maxRain = environmentQuality.high.rain;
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
  const cones=Array.from({length:4},()=>new T.Vector4());
  const radii=new T.Vector4();
  const rainGeometry = new T.BufferGeometry();
  rainGeometry.setAttribute('position', new T.BufferAttribute(rainSeeds, 3));
  rainGeometry.setAttribute('tip', new T.BufferAttribute(endpoints, 1));
  const rainUniforms = {
    windClock: { value: 0 }, strength: { value: 0 }, night: { value: 0 },
    emitter: { value: new T.Vector3() }, lights: { value: lights },cones:{value:cones},radii:{value:radii},
  };
  const rain = new T.LineSegments(rainGeometry, new T.ShaderMaterial({
    depthWrite: false, transparent: true, uniforms: rainUniforms,
    vertexShader: /* glsl */`
      uniform float windClock, strength, night;
      uniform vec3 emitter;
      uniform vec4 lights[4],cones[4],radii;
      attribute float tip;
      varying vec4 rainColor;
      void main() {
        vec3 p = emitter + vec3(
          (fract(position.x + windClock * .045) - .5) * 36.0,
          fract(position.y - windClock * (.61 + position.z * .22)) * 21.0 - 12.0,
          (fract(position.z + windClock * .019) - .5) * 36.0);
        p += tip * vec3(-.08, .25 + position.y * .36, -.035);
        float edge = 1.0 - smoothstep(13.0, 18.0, length(p.xz - emitter.xz));
        float distanceToEye = length(p - cameraPosition);
        float alpha = strength * edge * smoothstep(.45, 2.5, distanceToEye) * (1.0 - smoothstep(11.0, 22.0, distanceToEye));
        float lit = 0.0;
        for (int i = 0; i < 4; i++) {
          float d = length(p - lights[i].xyz);
          float alignment=dot((p-lights[i].xyz)/max(.01,d),cones[i].xyz);
          float cone=cones[i].w<0.?1.:smoothstep(cones[i].w,min(1.,cones[i].w+.09),alignment);
          lit += lights[i].w*cone*(1.0-smoothstep(1.0,radii[i],d));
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
        vec3 pigment = mix(vec3(.58, .42, .25), vec3(.58, .65, .70), wisp.y);
        vec3 color = mix(pigment * ambient, vec3(.78, .59, .39), min(.82, wisp.z));
        gl_FragColor = vec4(color, shape * shape * wisp.x);
        #include <colorspace_fragment>
      }
    `,
  }));
  wisps.name = 'Bounded wheel dust and exhaust wisps';
  wisps.frustumCulled = false;
  wisps.renderOrder = 7;
  scene.add(wisps);
  const state = Array.from({ length: maxWisps }, () => ({
    x: 0, y: 0, z: 0, vx: 0, vz: 0, age: 0, lifetime: 0, exhaust: false,
  }));
  let cursor = 0, rainTime = 0, emissionTime = 0, visibleCount = 0;
  let dustCount = 0, exhaustCount = 0;
  const particlePosition = new T.Vector3(), lightDirection = new T.Vector3(), lightTarget = new T.Vector3();

  function spawn(vehicle: VehicleEffectPose, exhaust: boolean, side: number, limit: number) {
    const p = state[cursor++ % limit];
    const yaw = vehicle.yaw, forward = Math.sin(yaw), along = Math.cos(yaw);
    const rear = vehicle.bus ? (exhaust ? 5.04 : 3.23) : (exhaust ? 2.17 : 1.38);
    const lateral = side * (vehicle.bus ? 1.02 : .74) + (random() - .5) * .21;
    p.x = vehicle.x - forward * rear + along * lateral;
    p.y = vehicle.y + (exhaust ? vehicle.bus ? .48 : .27 : .09);
    p.z = vehicle.z - along * rear - forward * lateral;
    const carry = exhaust ? .12 : .28;
    p.vx = Math.max(-2.3, Math.min(2.3, vehicle.speed * carry)) * forward + .34 + (random() - .5) * .7;
    p.vz = Math.max(-2.3, Math.min(2.3, vehicle.speed * carry)) * along + .12 + (random() - .5) * .65;
    p.age = 0;
    p.lifetime = (exhaust ? .95 : 1.8) * (.77 + random() * .46);
    p.exhaust = exhaust;
  }

  function draw(camera: T.Vector3, dt: number, outdoor: boolean, intensity: number, night: number,
    width: number, rainCount: number, wispLimit: number, vehicles: readonly VehicleEffectPose[], spots: readonly T.SpotLight[],directional=false) {
    rain.visible = outdoor && intensity > .015;
    if (rain.visible) {
      rainTime = (rainTime + dt) % 2000;
      rainUniforms.windClock.value = rainTime;
      rainUniforms.strength.value = intensity;
      rainUniforms.night.value = night;
      rainUniforms.emitter.value.copy(camera);
      for (let i=0;i<4;i++){
        const lamp=spots[i];
        if(!lamp){lights[i].set(0,0,0,0);radii.setComponent(i,20);continue;}
        lights[i].set(lamp.position.x, lamp.position.y, lamp.position.z, Math.min(1, lamp.intensity / 700));
        lightDirection.subVectors(lamp.target.position,lamp.position).normalize();
        cones[i].set(lightDirection.x,lightDirection.y,lightDirection.z,directional?Math.cos(lamp.angle):-1);
        radii.setComponent(i,directional?lamp.distance:20);
      }
      rainGeometry.setDrawRange(0, rainCount * 2);
    }
    if (!outdoor) {
      for (const particle of state) particle.lifetime = 0;
      visibleCount = dustCount = exhaustCount = 0;
      emissionTime = 0;
      wisps.visible = false;
      return;
    }
    emissionTime += dt;
    if (emissionTime >= .12) {
      emissionTime %= .12;
      let emitted = 0;
      for (const vehicle of vehicles) {
        if (emitted >= 12) break;
        if (vehicle.running === false || Math.hypot(vehicle.x - camera.x, vehicle.y - camera.y, vehicle.z - camera.z) > 45) continue;
        if (random() < (vehicle.bus ? .72 : .46)) {
          spawn(vehicle, true, -1, wispLimit);
          emitted++;
        }
        if (intensity < .42 && Math.abs(vehicle.speed) > 3 && (vehicle.slipping || vehicle.dusty)) {
          spawn(vehicle, false, 1, wispLimit);
          spawn(vehicle, false, -1, wispLimit);
          emitted += 2;
        }
      }
    }
    visibleCount = dustCount = exhaustCount = 0;
    for (let i = 0; i < state.length; i++) {
      const p = state[i];
      if (i >= wispLimit) p.lifetime = 0;
      p.age += dt;
      if (p.age >= p.lifetime) continue;
      const life = p.age / p.lifetime, offset = visibleCount * 3, style = visibleCount * 4;
      p.x += p.vx * dt;
      p.y += dt * (p.exhaust ? .35 : .18) * (1 - life * .35);
      p.z += p.vz * dt;
      positions[offset] = p.x;
      positions[offset + 1] = p.y;
      positions[offset + 2] = p.z;
      appearances[style] = (p.exhaust ? .13 : .25) + life * (p.exhaust ? .57 : 1.35);
      appearances[style + 1] = Math.sin(Math.PI * life) * (p.exhaust ? .23 : .31 * (1 - intensity));
      appearances[style + 2] = p.exhaust ? 1 : 0;
      let illumination = 0;
      for (const spot of spots) {
        if (spot.intensity < 1) continue;
        particlePosition.set(p.x, p.y, p.z).sub(spot.position);
        const distance = particlePosition.length();
        if (distance >= spot.distance || distance < .01) continue;
        const alignment = lightDirection.subVectors(spot.target.position, spot.position).normalize()
          .dot(lightTarget.copy(particlePosition).divideScalar(distance));
        const edge=Math.cos(spot.angle);
        if (alignment > edge) illumination += (1 - distance / spot.distance) * spot.intensity / 700 *
          (directional?T.MathUtils.smoothstep(alignment,edge,Math.min(1,edge+.08)):1);
      }
      appearances[style + 3] = illumination;
      visibleCount++;
      if (p.exhaust) exhaustCount++;
      else dustCount++;
    }
    uniforms.viewport.value = width;
    uniforms.ambient.value.setRGB(1 - .67 * night, 1 - .60 * night, 1 - .47 * night);
    wisps.visible = visibleCount > 0;
    wispGeometry.setDrawRange(0, visibleCount);
    if (visibleCount) position.needsUpdate = appearance.needsUpdate = true;
  }
  return { draw, stats: () => ({
    rainStrokes: rain.visible ? rainGeometry.drawRange.count / 2 : 0, wisps: visibleCount,
    dustWisps: dustCount, exhaustWisps: exhaustCount,
  }) };
}
