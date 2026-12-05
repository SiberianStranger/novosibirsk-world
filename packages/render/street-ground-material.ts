import * as T from 'three';

export const streetGroundColors={ soil:0xaea695, park:0x8e9e71, wood:0x798963, grass:0x99a978 };
export const streetWaterColor=0x52798e;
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

/** Terrain textures store the water category in alpha. The same water colour
 * stays stable across DEM triangle normals. Fog and the true depth still apply. */
export function withWaterShading(material:T.MeshLambertMaterial) {
  const compile=material.onBeforeCompile.bind(material);
  const key=material.customProgramCacheKey();
  material.customProgramCacheKey=()=>key+':water-shading';
  material.onBeforeCompile=(shader,renderer)=>{
    compile(shader,renderer);
    shader.uniforms.streetWater={value:new T.Color(streetWaterColor)};
    shader.fragmentShader=`uniform vec3 streetWater;\n${shader.fragmentShader}`.replace('#include <envmap_fragment>',`
      outgoingLight=mix(streetWater,outgoingLight,smoothstep(.25,.95,diffuseColor.a));
      #include <envmap_fragment>
    `);
  };
  return material;
}

/** Match the contrast of line paint to its projected width. This also applies
 * at a shallow pedestrian viewing angle, where the visible footprint is long. */
export function withFilteredRoadPaint(material:T.MeshLambertMaterial, width?:number) {
  material.transparent=true;
  material.depthWrite=false;
  material.forceSinglePass=true;
  const source=width===undefined ? 'roadPaintWidth' : 'fixedPaintWidth';
  material.customProgramCacheKey=()=> 'filtered-road-paint-'+source;
  material.onBeforeCompile=shader=>{
    if(width!==undefined) shader.uniforms.fixedPaintWidth={value:width};
    shader.vertexShader=`
      ${width===undefined ? 'attribute float roadPaintWidth;' : 'uniform float fixedPaintWidth;'}
      varying vec2 vRoadPaintPosition;
      varying float vRoadPaintWidth;
      ${shader.vertexShader}`.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vRoadPaintPosition=(modelMatrix*vec4(position,1.0)).xz;
      vRoadPaintWidth=${source};
    `);
    shader.fragmentShader=`
      varying vec2 vRoadPaintPosition;
      varying float vRoadPaintWidth;
      ${shader.fragmentShader}`.replace('#include <color_fragment>',`
      #include <color_fragment>
      float roadPixel=max(length(dFdx(vRoadPaintPosition)),length(dFdy(vRoadPaintPosition)));
      diffuseColor.a*=smoothstep(.22,1.05,vRoadPaintWidth/max(.001,roadPixel));
    `);
  };
  return material;
}
