import { createRoadLighting,lightFrame,type RoadLightQueries } from './road-lighting';
import type { Quaternion,Vector3 } from '../../simulation/rigid-transform';
import * as T from 'three';
import { environmentQuality, type EnvironmentQuality } from './environment-state';

type Vector = readonly [number, number, number];
export interface StreetLamp {
  position: Vector;
  aim?: Vector;
  /** Optional explicit ground base elevation so under-bridge fixtures never rely on upper-deck `map.elevation`. */
  groundY?: number;
}
export interface VehicleEffectPose {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  bus?: boolean;
  focus?: boolean;
  running?: boolean;
  /** Optional explicit headlamp override (e.g., true inside daytime tunnels/underpasses, false when parked dark). */
  headlights?: boolean;
  model?: 0|1|2;
  rotation?: Quaternion;
  bodyPosition?: Vector3;
  centerHeight?: number;
  dusty?: boolean;
  slipping?: boolean;
}
interface Source {
  id: string;
  x: number; y: number; z: number;
  tx: number; ty: number; tz: number;
  groundY?: number;
  gainScale: number;
  vehicle: boolean;
  focus: boolean;
}
const streetColor = new T.Color(0xffbd74), headlightColor = new T.Color(0xffe6bd);
const maxSlots = environmentQuality.high.spots;

export function createNightLights(scene: T.Scene,queries?:RoadLightQueries) {
  const road=createRoadLighting(scene,queries);
  let revision=0;
  const street: Source[] = [];
  let streamed: Source[] = [], north:Source[] = [], south:Source[] = [];
  let tick = 0, refreshes = 0, active = 0, shadowed = 0;
  const lamps = Array.from({ length: maxSlots }, (_, index) => {
    const light = new T.SpotLight(streetColor, 0, 35, .92, .76, 2);
    light.name = 'Pooled local light ' + (index + 1);
    light.shadow.autoUpdate = false;
    light.shadow.mapSize.set(512, 512);
    light.shadow.camera.near = .18;
    light.shadow.bias = -.00035;
    light.shadow.normalBias = .035;
    light.shadow.intensity = .82;
    light.shadow.radius = 2;
    scene.add(light, light.target);
    return { light, source: undefined as Source | undefined, fade: 0, next: 0 };
  });

  function streetSource(lamp: StreetLamp, id: string): Source {
    const [x, y, z] = lamp.position, [tx, ty, tz] = lamp.aim ?? [x, y - 9, z];
    const inferredGround = lamp.groundY ?? (lamp.aim && y - lamp.aim[1] >= 1 && y - lamp.aim[1] <= 23 ? lamp.aim[1] : undefined);
    return { id, x, y, z, tx, ty, tz, groundY: inferredGround, gainScale: 1, vehicle: false, focus: false };
  }
  function addLamp(lamp: StreetLamp) {
    revision++;
    street.push(streetSource(lamp, 'lamp/' + street.length));
  }
  function setStreamedLamps(lamps: readonly StreetLamp[]) {
    revision++;
    north = lamps.map(lamp => {
      const [x, ,z] = lamp.position;
      return streetSource(lamp, 'streamed-lamp/' + Math.round(x * 4) + '/' + Math.round(z * 4));
    });
    streamed=north.concat(south);
  }
  function setSouthernLamps(lamps:readonly StreetLamp[]){
    revision++;
    south=lamps.map(lamp=>streetSource(lamp,'southern-lamp/'+lamp.position[0].toFixed(2)+'/'+lamp.position[2].toFixed(2)));
    streamed=north.concat(south);
  }

  const haloPositions = new Float32Array(96 * 3), haloTypes = new Float32Array(96);
  const haloGeometry = new T.BufferGeometry();
  const haloPosition = new T.BufferAttribute(haloPositions, 3).setUsage(T.DynamicDrawUsage);
  const haloType = new T.BufferAttribute(haloTypes, 1).setUsage(T.DynamicDrawUsage);
  haloGeometry.setAttribute('position', haloPosition);
  haloGeometry.setAttribute('lens', haloType);
  const haloUniforms = { strength: { value: 0 }, vehicleStrength: { value: 0 }, haze: { value: 0 }, pixelHeight: { value: 720 } };
  const haloes = new T.Points(haloGeometry, new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: haloUniforms,
    vertexShader: /* glsl */`
      uniform float pixelHeight, haze;
      attribute float lens;
      varying float headlight;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp((.29 + haze * .57) * pixelHeight * projectionMatrix[1][1] / max(1.0, -view.z), 2.5, 62.0);
        gl_Position = projectionMatrix * view;
        headlight = lens;
      }
    `,
    fragmentShader: /* glsl */`
      uniform float strength, vehicleStrength, haze;
      varying float headlight;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r = dot(p, p), edge = max(0.0, 1.0 - r);
        float core = exp(-r * 23.0) * .83;
        float veil = edge * edge * (.06 + haze * .15);
        vec3 tint = mix(vec3(1.0, .55, .22), vec3(1.0, .87, .62), step(0.5, headlight));
        float gain = headlight > 0.5 ? vehicleStrength * headlight : strength;
        gl_FragColor = vec4(tint, (core + veil) * gain * smoothstep(0.0, .18, edge));
        #include <colorspace_fragment>
      }
    `,
  }));
  haloes.name = 'Street lamp and headlamp glows';
  haloes.frustumCulled = false;
  haloes.renderOrder = 6;
  scene.add(haloes);
  let visibleHalos = 0;
  function addHalo(x: number, y: number, z: number, lensValue: number) {
    if (visibleHalos === haloTypes.length) return;
    const index = visibleHalos++;
    haloPosition.setXYZ(index, x, y, z);
    haloType.setX(index, lensValue);
  }
  const selected: Source[] = [], scores: number[] = [], headlamps: Source[] = [];

  function update(camera: T.Vector3, vehicles: readonly VehicleEffectPose[], dt: number, strength: number,
    quality: EnvironmentQuality, refresh: boolean, haze: number, pixelHeight: number, rain=0, vehicleStrength=strength) {
    road.update(camera,vehicles,street,streamed,revision,strength,haze,rain,quality,vehicleStrength);
    tick += dt;
    const tier = environmentQuality[quality];
    let dirty = false;
    visibleHalos = 0;
    const anyForcedHeadlamp = vehicles.some(v => v.running !== false && v.headlights === true);
    const maxVehicleStrength = anyForcedHeadlamp ? Math.max(vehicleStrength, .85) : vehicleStrength;
    const masterStrength = Math.max(strength, maxVehicleStrength);
    haloUniforms.strength.value = strength;
    haloUniforms.vehicleStrength.value = maxVehicleStrength;
    haloUniforms.haze.value = haze;
    haloUniforms.pixelHeight.value = pixelHeight;
    selected.length = scores.length = 0;
    if (masterStrength > .003) {
      function consider(source: Source) {
        const distance = Math.hypot(source.x - camera.x, (source.y - camera.y) * 1.65, source.z - camera.z);
        if (distance > (source.focus ? 105 : source.vehicle ? 68 : 76)) return;
        const stable = lamps.some(slot => slot.source?.id === source.id) ? 9 : 0;
        const score = distance - stable - (source.focus ? 22 : 0);
        let index = scores.length;
        while (index > 0 && score < scores[index - 1]) index--;
        if (index >= tier.spots) return;
        selected.splice(index, 0, source);
        scores.splice(index, 0, score);
        selected.length = scores.length = Math.min(scores.length, tier.spots);
      }
      if (strength > .003) {
        for (const collection of [street, streamed]) for (const lamp of collection) {
          lamp.gainScale = strength / masterStrength;
          consider(lamp);
          if (Math.hypot(lamp.x - camera.x, lamp.y - camera.y, lamp.z - camera.z) < 155)
            addHalo(lamp.x, lamp.y, lamp.z, 0);
        }
      }
      for (const [i, pose] of vehicles.entries()) {
        if (pose.running === false || pose.headlights === false) continue;
        const carGain = pose.headlights === true ? Math.max(vehicleStrength, .85) : vehicleStrength;
        if (carGain <= .003) continue;
        const dx = Math.sin(pose.yaw), dz = Math.cos(pose.yaw);
        const length = pose.bus ? 5.35 : 2.16, y = pose.y + (pose.bus ? .8 : .67);
        if (headlamps[i]?.id !== pose.id) headlamps[i] = { id: pose.id, x: 0, y, z: 0, tx: 0, ty: 0, tz: 0,
          gainScale: 1, vehicle: true, focus: false };
        const data = headlamps[i];
        data.x = pose.x + dx * length;
        data.z = pose.z + dz * length;
        data.y = y;
        data.tx = data.x + dx * 17;
        data.ty = y - 1.35;
        data.tz = data.z + dz * 17;
        data.gainScale = carGain / masterStrength;
        const optics=road.enabled?lightFrame(pose):undefined;
        if(optics){
          if(optics.up.y<.4)continue;
          const {left,right,forward}=optics;
          data.x=(left.x+right.x)/2+forward.x*.21;
          data.y=(left.y+right.y)/2+forward.y*.21;
          data.z=(left.z+right.z)/2+forward.z*.21;
          data.tx=data.x+forward.x*17;
          data.ty=data.y+forward.y*17-1.12;
          data.tz=data.z+forward.z*17;
        }
        data.focus = !!pose.focus;
        consider(data);
        // The near-facing pair is visible even while this vehicle has no allocated spot.
        const vx = camera.x - data.x, vz = camera.z - data.z;
        if (Math.hypot(vx, vz) < 110 && vx * dx + vz * dz > .2) {
          const offset = pose.bus ? .85 : .64;
          const haloRatio = Math.max(0.55, Math.min(1, carGain / Math.max(1e-4, maxVehicleStrength)));
          if(optics){
            for(const p of [optics.left,optics.right])addHalo(p.x+optics.forward.x*.025,p.y,p.z+optics.forward.z*.025,haloRatio);
          }else for (const side of [-1, 1]) addHalo(data.x + dz * offset * side, y, data.z - dx * offset * side, haloRatio);
        }
      }
    }
    haloes.visible = visibleHalos > 0;
    haloGeometry.setDrawRange(0, visibleHalos);
    if (haloes.visible) haloPosition.needsUpdate = haloType.needsUpdate = true;
    active = shadowed = 0;
    for (const [index, slot] of lamps.entries()) {
      const light = slot.light;
      const next = selected[index];
      const shadow = index < tier.spotMaps;
      const inTier = index < tier.spots && masterStrength > .003;
      light.visible = inTier;
      light.castShadow = shadow;
      if (slot.source?.id !== next?.id) {
        slot.fade = Math.max(0, slot.fade - dt * 8);
        if (slot.fade === 0 || refresh) {
          slot.source = next;
          slot.next = 0;
          slot.fade = refresh && next ? 1 : 0;
        }
      } else {
        slot.fade = Math.min(1, slot.fade + dt * 4);
      }
      const source = slot.source;
      light.intensity = inTier && source
        ? masterStrength * source.gainScale * slot.fade * (source.vehicle ? (road.enabled ? 135 : 760) : 560)
        : 0;
      if (!source || light.intensity < .01) continue;
      active++;
      if (shadow) shadowed++;
      light.position.set(source.x, source.y, source.z);
      light.target.position.set(source.tx, source.ty, source.tz);
      light.color.copy(source.vehicle ? headlightColor : streetColor);
      light.distance = source.vehicle ? 38 : 30;
      light.angle = source.vehicle ? .43 : .91;
      light.penumbra = source.vehicle ? .68 : .75;
      if (shadow && (refresh || tick >= slot.next)) {
        light.shadow.needsUpdate = true;
        slot.next = tick + 1 / tier.spotHz;
        refreshes++;
        dirty = true;
      }
    }
    return dirty;
  }

  return { road, addLamp, setStreamedLamps, setSouthernLamps, update, lights: lamps.map(slot => slot.light),
    stats: () => ({ lamps: street.length + streamed.length, active, shadowed, shadowUpdates: refreshes, visibleHalos }) };
}
