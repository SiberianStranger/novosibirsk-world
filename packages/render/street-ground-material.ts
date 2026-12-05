import * as T from 'three';

export const streetGroundColors={ soil:0xaea695, park:0x8e9e71, wood:0x798963, grass:0x99a978 };
export type StreetGroundTextures = { grass:T.Texture; asphalt:T.Texture; paving:T.Texture };

function streetSampling(material:T.MeshLambertMaterial,texture:T.Texture,key:string,operation:string) {
  material.customProgramCacheKey=()=>key;
  material.onBeforeCompile=(shader)=>{
    shader.uniforms.streetDetail={value:texture};
    shader.vertexShader=`varying vec2 vStreetPosition;\n${shader.vertexShader}`.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vStreetPosition=(modelMatrix*vec4(position,1.0)).xz;');
    shader.fragmentShader=`varying vec2 vStreetPosition; uniform sampler2D streetDetail;\n${shader.fragmentShader}`.replace(
      '#include <map_fragment>',operation);
  };
  return material;
}

export function withGroundGrain(material:T.MeshLambertMaterial,texture:T.Texture) {
  return streetSampling(material,texture,'street-ground-grain',`
    #include <map_fragment>
    float grain=dot(texture2D(streetDetail,vStreetPosition/3.0).rgb,vec3(0.2126,0.7152,0.0722));
    diffuseColor.rgb *= clamp(0.89 + grain*0.90,0.90,1.17);
  `);
}

export function withLanePaint(material:T.MeshLambertMaterial,asphalt:T.Texture) {
  return streetSampling(material,asphalt,'street-lane-paint',`
    vec4 lanePaint=texture2D(map,vMapUv);
    vec3 asphaltColor=texture2D(streetDetail,vStreetPosition/3.0).rgb*diffuseColor.rgb;
    diffuseColor.rgb=mix(asphaltColor,lanePaint.rgb,lanePaint.a);
  `);
}
