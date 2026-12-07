import * as T from 'three';

const densitySource = /* glsl */`
  float cloudDensity(vec2 p, float cover) {
    float field = texture2D(cloudField, (p - cloudDrift) / 8192.0).r;
    return smoothstep(0.91 - cover * 0.74, 1.08 - cover * 0.78, field);
  }
`;

function cloudTexture() {
  // Sample a periodic value-noise field once. Both shaders consume this exact field.
  const size = 256, data = new Uint8Array(size * size);
  const layers = [4, 9, 19, 37, 78].map((frequency, index) => {
    let seed = 238263 + index * 8543;
    const values = Float32Array.from({length: frequency * frequency}, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    });
    return { frequency, values };
  });
  for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
    let amount = 0, weight = .51;
    for (const { frequency, values } of layers) {
      const u = x / size * frequency, v = z / size * frequency;
      const ix = Math.floor(u), iz = Math.floor(v);
      const jx = (ix + 1) % frequency, jz = (iz + 1) % frequency;
      let a = u - ix, b = v - iz;
      a *= a * (3 - 2 * a);
      b *= b * (3 - 2 * b);
      amount += weight * T.MathUtils.lerp(
        T.MathUtils.lerp(values[iz * frequency + ix], values[iz * frequency + jx], a),
        T.MathUtils.lerp(values[jz * frequency + ix], values[jz * frequency + jx], a), b);
      weight *= .51;
    }
    data[z * size + x] = Math.round(255 * Math.min(1, Math.max(0, .51 + (amount - .51) * 1.52)));
  }
  const texture = new T.DataTexture(data, size, size, T.RedFormat);
  texture.name = 'Shared periodic cloud density';
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function createWeatherSky(scene: T.Scene) {
  const cloudField = { value: cloudTexture() }, cloudDrift = { value: new T.Vector2() };
  const sunVector = { value: new T.Vector3(0, 1, 0) }, cloudCover = { value: .29 };
  const cloudStrength = { value: 0 };
  const uniforms = {
    cloudField, cloudDrift, sunVector, cloudCover,
    zenith: { value: new T.Color() }, horizon: { value: new T.Color() },
    twilight: { value: new T.Color() }, cloudLight: { value: new T.Color() },
    cloudDark: { value: new T.Color() }, sunColor: { value: new T.Color() },
    observer: { value: new T.Vector3() },
    dusk: { value: 0 }, night: { value: 0 }, rain: { value: 0 },
  };
  const material = new T.ShaderMaterial({
    uniforms, side: T.BackSide, depthWrite: false, fog: false, toneMapped: false,
    vertexShader: /* glsl */`
      varying vec3 skyRay;
      #include <common>
      void main() {
        skyRay = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w;
      }
    `,
    fragmentShader: /* glsl */`
      uniform sampler2D cloudField;
      uniform vec2 cloudDrift;
      uniform vec3 sunVector, zenith, horizon, twilight, cloudLight, cloudDark, sunColor, observer;
      uniform float cloudCover, dusk, night, rain;
      varying vec3 skyRay;
      ${densitySource}
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec3 ray = normalize(skyRay);
        float up = max(0.0, ray.y);
        float sunward = max(0.0, dot(ray, sunVector));
        float glow = exp(-max(0.0, 1.0 - sunward) * 13.0);
        float horizonGlow = exp(-up * 5.8) * (0.36 + 0.64 * glow);
        vec3 sky = mix(horizon, zenith, pow(up, 0.57));
        sky += twilight * (horizonGlow * dusk * 0.84 + pow(sunward, 32.0) * dusk * 0.15);
        sky += sunColor * exp(-(1.0 - sunward) * 110.0) * (0.10 + dusk * 0.17) * (1.0 - night);
        float disc = smoothstep(0.999985, 0.999994, sunward) * smoothstep(-0.025, 0.01, sunVector.y);
        sky += disc * sunColor * 1.25;

        // Stars occupy a fixed sky, independent of ground or camera translation.
        if (night > 0.0) {
          vec2 starGrid = vec2(atan(ray.z, ray.x) * 183.0, asin(ray.y) * 205.0);
          vec2 starCell = floor(starGrid);
          float seed = hash(starCell);
          vec2 starOffset = .23 + .54 * vec2(hash(starCell + 9.0), hash(starCell + 29.0));
          float star = (1.0 - smoothstep(.025, .14, length(fract(starGrid) - starOffset))) * step(.991, seed);
          sky += vec3(.49, .63, .85) * star * night * smoothstep(.02, .27, up) * .58;
        }

        // The projected sheet uses the same coordinates as the directional transmittance.
        float height = max(80.0, 780.0 - observer.y);
        vec2 point = observer.xz + ray.xz * (height / max(.028, ray.y));
        float cloud = cloudDensity(point, cloudCover);
        vec2 silverOffset = normalize(sunVector.xz + vec2(.0001)) * 180.0;
        float silver = max(0.0, cloud - cloudDensity(point + silverOffset, cloudCover));
        float wispy = cloudDensity(point * 0.49 + vec2(1473.0, -591.0), cloudCover * .84) * .31;
        float visibility = smoothstep(.012, .095, up);
        vec3 cloudColor = mix(cloudLight, cloudDark, smoothstep(.32, 1.0, cloud));
        cloudColor += twilight * dusk * (0.27 + 0.52 * glow + silver * 0.95);
        cloudColor += sunColor * silver * (0.11 + glow * .37) * (1.0 - night) * (1.0 - rain);
        sky = mix(sky, cloudLight, wispy * visibility);
        float broken = cloudDensity(point * 2.15 + vec2(-148.0, 1265.0), .79);
        cloudColor = mix(cloudColor, cloudDark, broken * cloud * .18);
        sky = mix(sky, cloudColor, cloud * visibility * .96);
        gl_FragColor = vec4(max(vec3(0.0), sky), 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new T.Mesh(new T.SphereGeometry(1, 32, 16), material);
  mesh.name = 'Solar sky and wind-advected clouds';
  mesh.frustumCulled = false;
  // At far depth the already drawn opaque city masks the sky. Transparent
  // windows, rain and haze still compose over it in the transparent pass.
  mesh.renderOrder = 1000;
  scene.add(mesh);

  const patched = new WeakSet<T.Material>();
  function cloudShadows(target: T.Material) {
    if (!(target instanceof T.MeshStandardMaterial || target instanceof T.MeshLambertMaterial) || patched.has(target)) return;
    patched.add(target);
    const originalCompile = target.onBeforeCompile, key = target.customProgramCacheKey();
    target.customProgramCacheKey = () => key + '|world-cloud-r180';
    target.onBeforeCompile = function (shader, renderer) {
      originalCompile.call(this, shader, renderer);
      Object.assign(shader.uniforms, { cloudField, cloudDrift, sunVector, cloudCover, cloudStrength });
      shader.vertexShader = 'varying vec3 vCloudWorld;\n' + shader.vertexShader.replace('#include <project_vertex>', `
        #include <project_vertex>
        vec4 cloudWorld = vec4(transformed, 1.0);
        #ifdef USE_BATCHING
          cloudWorld = batchingMatrix * cloudWorld;
        #endif
        #ifdef USE_INSTANCING
          cloudWorld = instanceMatrix * cloudWorld;
        #endif
        vCloudWorld = (modelMatrix * cloudWorld).xyz;
      `);
      const direct = T.ShaderChunk.lights_fragment_begin.replace(
        'getDirectionalLightInfo( directionalLight, directLight );',
        `getDirectionalLightInfo( directionalLight, directLight );
        if (cloudStrength > 0.001) {
          vec2 projected = vCloudWorld.xz + sunVector.xz * ((780.0 - vCloudWorld.y) / max(.10, sunVector.y));
          directLight.color *= 1.0 - cloudDensity(projected, cloudCover) * cloudStrength;
        }`);
      shader.fragmentShader = `uniform sampler2D cloudField;
        uniform vec2 cloudDrift;
        uniform vec3 sunVector;
        uniform float cloudCover, cloudStrength;
        varying vec3 vCloudWorld;
        ${densitySource}\n` + shader.fragmentShader.replace('#include <lights_fragment_begin>', direct);
    };
    target.needsUpdate = true;
  }

  function draw(camera: T.Camera, outdoor: boolean, clockSeconds: number, windDrift?: { x: number; z: number }) {
    mesh.visible = outdoor;
    if (!outdoor) return;
    mesh.position.copy(camera.position);
    const radius = 'far' in camera && typeof camera.far === 'number' ? camera.far * .78 : 1000;
    mesh.scale.setScalar(radius);
    uniforms.observer.value.copy(camera.position);
    if (windDrift) {
      cloudDrift.value.set(((windDrift.x % 8192) + 8192) % 8192, ((windDrift.z % 8192) + 8192) % 8192);
    } else {
      cloudDrift.value.set((clockSeconds * 11.3) % 8192, (clockSeconds * 3.9) % 8192);
    }
  }

  return { uniforms, cloudStrength, cloudShadows, draw };
}
