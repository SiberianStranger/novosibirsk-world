import * as T from 'three';
import { isPhotoKey, photoMask, photoWindows, type PhotoKey } from './photo-window-masks';
import { windowEpoch, windowFraction, windowProfile, windowSeed, type WindowIdentity,
  type WindowSubtype } from './weather/window-occupancy';

interface Binding {
  key:PhotoKey;
  repeat:boolean;
  upper:WindowIdentity;
  shop:WindowIdentity;
}
const bindings=new WeakMap<T.Material,Binding>();

// These are optical zones on named fronts. Archive dates are kept apart
// from the renderer clock. No extrapolation from a shop to the whole block.
export function photoIdentity(key: PhotoKey, storefront: boolean): WindowIdentity {
  const canonicalId=photoWindows[key][2];
  const unknown:WindowIdentity={canonicalId,usage:'unknown',subtype:'unknown',
    zone:storefront?'shop':'upper',confidence:'unknown',epoch:null};
  if (key.startsWith('kalinina-') || key==='telecom') return unknown;
  const retail=storefront&&key.startsWith('coop-');
  const institution=key.startsWith('hall-') || key.startsWith('bank') || key.startsWith('university-');
  const museum=key.startsWith('trade-house-');
  if (!retail&&!institution&&!museum) return unknown;
  return {...unknown,usage:'nonresidential',subtype:retail?'retail':key==='trade-house-metro'?'shift':'office',
    confidence:'supported',epoch:windowEpoch,evidence:retail?'owner faР“В§ades 03, 13 and 14, storefronts only':
      museum?'City Trading House museum and station entrance, district-detail.ts':'centre-frontages-055.md and centre building profiles'};
}

export function photoLighting<TMat extends T.MeshStandardMaterial>(material:TMat, name:string):TMat {
  const key=name.replace(/\.(?:jpg|webp)$/,'');
  if(!isPhotoKey(key))return material;
  const {width,height,data,rooms}=photoMask(key);
  const mask=new T.DataTexture(data,width,height,T.RGFormat,T.UnsignedByteType);
  mask.name='Pane transmission / '+key;
  mask.colorSpace=T.NoColorSpace; mask.generateMipmaps=true;
  mask.magFilter=T.LinearFilter; mask.minFilter=T.LinearMipmapLinearFilter;
  mask.unpackAlignment=1; mask.needsUpdate=true;
  material.emissiveMap=mask;
  material.userData.photoRooms=rooms;
  bindings.set(material,{key,repeat:key.startsWith('kalinina-book-')||key==='university-end',
    upper:photoIdentity(key,false),shop:photoIdentity(key,true)});
  return material;
}

// All pieces of the same material must have identical attribute layouts
// before DetailBatch merges them. UV clones in the yard need their own
// addresses. Both halves of a folded Kalinina strip share one storey key.
export function photoInstance(material:T.Material,geometry:T.BufferGeometry,instance:string){
  const binding=bindings.get(material);
  if(!binding?.repeat)return;
  const value=windowSeed(binding.upper.canonicalId+'/'+binding.key+'/'+instance);
  geometry.setAttribute('windowOffset',new T.Float32BufferAttribute(
    new Float32Array(geometry.getAttribute('position').count).fill(value),1));
}

const fragment=/* glsl */`
#ifdef USE_EMISSIVEMAP
  if (windowStrength > .0001) {
    ivec2 sz = textureSize(emissiveMap, 0);
    ivec2 at = clamp(ivec2(vEmissiveMapUv * vec2(sz)), ivec2(0), sz - ivec2(1));
    float code = floor(texelFetch(emissiveMap, at, 0).g * 255.0 + .5);
    float transmission = texture2D(emissiveMap, vEmissiveMapUv).r;
    float occupied = code > 127.5 ? windowShop : windowUpper;
    float room = fract((mod(code, 128.0) - .5) / 127.0 + vWindowOffset);
    float activation = smoothstep(room - .023, room + .023, occupied);
    float hue = fract(room * 13.71 + .274);
    vec3 light = mix(vec3(1., .55, .265), vec3(.78, .85, .88), hue*hue);
    // Preserve the photographed curtains and reflections. Reject exact
    // frame/sign texels, even when the coverage mip extends beyond a pane.
    float privacy = .46 + .45 * sqrt(max(0., dot(diffuseColor.rgb, vec3(.21,.72,.07))));
    totalEmissiveRadiance += light * (windowStrength * activation * transmission *
      privacy * step(.5,code) * (.69 + .45 * fract(room*27.91)));
  }
#endif
`;

export function createWindowLighting(){
  const strength={value:0};
  const profiles:Record<WindowSubtype,{value:number}>={
    home:{value:0},office:{value:0},retail:{value:0},shift:{value:0},lodging:{value:0},unknown:{value:0},
  };
  const keys=Object.keys(profiles) as WindowSubtype[];
  const seen=new WeakSet<T.Material>();
  let count=0;
  function register(material:T.Material){
    const binding=bindings.get(material);
    if(!binding||seen.has(material))return;
    seen.add(material); count++;
    const previous=material.onBeforeCompile, key=material.customProgramCacheKey();
    const offset=binding.repeat;
    material.customProgramCacheKey=()=>key+'|photo-window-r1-'+Number(offset);
    material.onBeforeCompile=function(shader,renderer){
      previous.call(this,shader,renderer);
      Object.assign(shader.uniforms,{windowStrength:strength,
        windowUpper:profiles[windowProfile(binding.upper)],windowShop:profiles[windowProfile(binding.shop)]});
      shader.vertexShader=(offset?'attribute float windowOffset;\n':'')+'varying float vWindowOffset;\n'+
        shader.vertexShader.replace('#include <project_vertex>',
          '#include <project_vertex>\nvWindowOffset = '+(offset?'windowOffset':'0.0')+';');
      shader.fragmentShader='uniform float windowStrength, windowUpper, windowShop;\nvarying float vWindowOffset;\n'+
        shader.fragmentShader.replace('#include <emissivemap_fragment>',fragment);
    };
    material.needsUpdate=true;
  }
  function update(minute:number, outdoor:boolean, solarAltitude:number){
    const twilight=T.MathUtils.smoothstep(solarAltitude,-5,6);
    strength.value=outdoor?(1-twilight)*.88:0;
    for(const key of keys)profiles[key].value=windowFraction(key,minute);
  }
  return { register,update,stats:()=>({materials:count,strength:strength.value,
    home:profiles.home.value,office:profiles.office.value,retail:profiles.retail.value,unknown:profiles.unknown.value}) };
}
