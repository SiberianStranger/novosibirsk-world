import * as T from 'three';
import { rotate, type Quaternion, type Vector3 } from '../../simulation/rigid-transform';
import type { VehicleEffectPose } from './night-lights';

export interface RoadLightQueries {
  ground(x:number,z:number):number;
  ray(origin:Vector3,direction:Vector3,range:number,id?:string):number;
}
export interface LampPoint { x:number; y:number; z:number; groundY?:number }
const lensDimensions=[
  [.564,.633,1.754], [.464,.655,1.985], [.458,.674,1.948], [.85,.81,5.264],
] as const;

export function lightFrame(pose:VehicleEffectPose) {
  const [half,height,front]=lensDimensions[pose.bus?3:pose.model??0];
  const q:Quaternion=pose.rotation ?? {x:0,y:Math.sin(pose.yaw/2),z:0,w:Math.cos(pose.yaw/2)};
  const center=pose.centerHeight??0;
  const origin=pose.bodyPosition??{x:pose.x,y:pose.y+center,z:pose.z};
  const lens=(side:number)=>{
    const p=rotate(q,{x:side*half,y:height-center,z:front});
    return {x:origin.x+p.x,y:origin.y+p.y,z:origin.z+p.z};
  };
  const forward=rotate(q,{x:0,y:0,z:1}), up=rotate(q,{x:0,y:1,z:0});
  return {left:lens(1),right:lens(-1),forward,up,height};
}

// A single world-locked field. RG store direct beam and lamp irradiance,
// BA encode the corresponding surface elevations relative to the local cell.
const size=192, step=.75, radius=size*step/2, rayCount=17, spread=.325;
const sat=(x:number)=>Math.max(0,Math.min(1,x));
const smooth=(x:number)=>{const t=sat(x);return t*t*(3-2*t);};
const vec=(p:Vector3)=>[p.x,p.y,p.z];
export function createRoadLighting(scene:T.Scene,queries?:RoadLightQueries){
  const pixels=new Uint8Array(size*size*4),base=pixels.slice();
  const field=new T.DataTexture(pixels,size,size,T.RGBAFormat,T.UnsignedByteType);
  field.name='Local road lighting';
  field.magFilter=field.minFilter=T.LinearFilter;
  field.colorSpace=T.NoColorSpace;
  const primaryAxis=new T.Vector4(), primarySpread={value:0};
  const fieldOrigin=new T.Vector3(), gain={value:0}, wet={value:0};
  const patched=new WeakSet<T.Material>();
  let enabled=true,updates=0,pools=0,beams=0,focused=false,range=0;
  let left:number[]|null=null,right:number[]|null=null;
  let cell='',lastRevision=-1,lastLampScale=-1;
  let previousBeams=0;
  const heights=(y:number)=>Math.round(255*sat(.5+(y-fieldOrigin.y)/40));
  const start=(x:number,o:number)=>Math.max(0,Math.floor((x-o)/step));
  const stop=(x:number,o:number)=>Math.min(size,Math.ceil((x-o)/step));
  const limits=new Float32Array(rayCount);
  const fogPositions=new Float32Array(4*3*8*12),fogUVs=new Float32Array(4*3*8*8);
  const fogGeometry=new T.BufferGeometry(),indices:number[]=[];
  for(let i=0;i<fogPositions.length/3;i+=4)indices.push(i,i+1,i+2,i+2,i+1,i+3);
  const verts=new T.BufferAttribute(fogPositions,3).setUsage(T.DynamicDrawUsage);
  const uv=new T.BufferAttribute(fogUVs,2).setUsage(T.DynamicDrawUsage);
  fogGeometry.setAttribute('position',verts);fogGeometry.setAttribute('uv',uv);fogGeometry.setIndex(indices);
  const mist={value:0};
  const fog=new T.Mesh(fogGeometry,new T.ShaderMaterial({
    uniforms:{mist},transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,
    vertexShader:`varying vec2 vBeam;
      void main(){vBeam=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 vBeam;uniform float mist;
      void main(){
        float falloff=1.-smoothstep(.0,1.,abs(vBeam.x));
        float fade=smoothstep(0.,.06,vBeam.y)*(1.-smoothstep(.07,1.,vBeam.y));
        gl_FragColor=vec4(.98,.85,.63,falloff*fade*mist);
        #include <colorspace_fragment>
      }`,
  }));
  fog.name='Clipped headlamp scattering';fog.frustumCulled=false;fog.visible=false;
  fog.material.forceSinglePass=true;fog.renderOrder=5;scene.add(fog);
  let fogVertices=0;
  function scatter(p:Vector3,dx:number,dz:number,slope:number,distance:number){
    if(mist.value<.0005||distance<1)return;
    for(const layer of [-1,0,1])for(let i=0;i<8;i++){
      for(const [side,j] of [[-1,i],[1,i],[-1,i+1],[1,i+1]]){
        const t=j/8,d=t*distance,l=side*(.10+d*.16);
        verts.setXYZ(fogVertices,p.x+dx*d+dz*l,p.y+d*(slope-.015)+layer*(.04+.019*d),p.z+dz*d-dx*l);
        uv.setXY(fogVertices++,side,t);
      }
    }
  }
  function register(m:T.Material){
    if(patched.has(m)||!(m.userData.roadReceiver||typeof m.userData.wetDarkening==='number'))return;
    patched.add(m);
    const prior=m.onBeforeCompile,key=m.customProgramCacheKey();
    m.customProgramCacheKey=()=>key+'|road-irradiance-v1';
    m.onBeforeCompile=function(shader,renderer){
      prior.call(this,shader,renderer);
      Object.assign(shader.uniforms,{roadAxis:{value:primaryAxis},roadHalf:primarySpread,roadField:{value:field},roadOrigin:{value:fieldOrigin},roadGain:gain,roadWet:wet});
      shader.vertexShader='varying vec3 vRoadWorld;\n'+shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\nvRoadWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
      shader.fragmentShader=`varying vec3 vRoadWorld;
        uniform sampler2D roadField;uniform vec4 roadAxis;uniform float roadHalf;uniform vec3 roadOrigin;uniform float roadGain,roadWet;
      `+shader.fragmentShader.replace('#include <opaque_fragment>',`
        if(roadGain>.001){
          vec2 localXZ=(vRoadWorld.xz-roadOrigin.xz)/144.;
          if(all(greaterThanEqual(localXZ,vec2(0.)))&&all(lessThan(localXZ,vec2(1.)))){
            vec4 power=texture2D(roadField,localXZ);
            vec2 level=texelFetch(roadField,ivec2(localXZ*192.),0).ba;
            vec2 delta=abs((level-.5)*40.+roadOrigin.y-vRoadWorld.y);
            vec2 flux=power.rg*(1.-smoothstep(vec2(.65),vec2(2.3),delta));
            if(flux.r>.001&&roadHalf>0.){
              vec2 q=vRoadWorld.xz-roadAxis.xy;
              float along=dot(q,roadAxis.zw);
              if(along>0.&&along<9.){
                float side=abs(dot(q,vec2(roadAxis.w,-roadAxis.z)));
                float beam=1.-smoothstep(.10,.22+along*.20,abs(side-roadHalf-along*.033));
                flux.r*=mix(.32+.85*beam,1.,smoothstep(3.,9.,along));
              }
            }
            vec3 pool=vec3(1.,.79,.51)*flux.r+vec3(1.,.48,.19)*flux.g;
            outgoingLight+=pool*roadGain*sqrt(max(vec3(.003),diffuseColor.rgb))*(.87+.27*roadWet);
          }
        }
        #include <opaque_fragment>`);
    };
    m.needsUpdate=true;
  }
  // Fixed-only lamp rays do not change when the observer crosses a field
  // boundary. Weak keys release the cache as streamed fixtures are retired.
  const lampRays=new WeakMap<LampPoint,Float32Array>();
  const lampGroundCache=new WeakMap<LampPoint,number|null>();

  /**
   * Resolves the road elevation directly beneath lamp `p`.
   * Under Ob bridges and elevated ramps, `queries.ground(p.x, p.z)` (`map.elevation`) returns the UPPER
   * bridge deck above the lamp (`p.y - h < 1`), which previously extinguished lower-street lamps.
   * When an overhead deck is detected, we honour explicit `p.groundY`, probe straight down from below
   * the luminaire, or fall back to nominal pole drop so under-bridge road pools stay properly lit.
   */
  function resolveLampGroundY(p:LampPoint):number|null{
    if(typeof p.groundY==='number'&&Number.isFinite(p.groundY)){
      const explicitDrop=p.y-p.groundY;
      if(explicitDrop>=1&&explicitDrop<=23)return p.groundY;
    }
    if(lampGroundCache.has(p))return lampGroundCache.get(p)!;
    const queried=queries?.ground(p.x,p.z);
    if(queried===undefined){
      const fallback=p.y-8;
      lampGroundCache.set(p,fallback);
      return fallback;
    }
    const drop=p.y-queried;
    if(drop>=1&&drop<=23){
      lampGroundCache.set(p,queried);
      return queried;
    }
    if(drop>23){
      lampGroundCache.set(p,null);
      return null;
    }
    // `drop < 1`: `queries.ground` returned a surface above or within 1 m below the luminaire
    // (an elevated bridge deck or overpass ramp overhead). Probe downward from beneath the lamp head.
    const probeMax=22.8;
    const downHit=queries?.ray({x:p.x,y:p.y-.18,z:p.z},{x:0,y:-1,z:0},probeMax);
    if(downHit!==undefined&&downHit>=.82&&downHit<probeMax-.15){
      const lowerGround=p.y-.18-downHit;
      lampGroundCache.set(p,lowerGround);
      return lowerGround;
    }
    // Elevated deck clearly overhead (`queried > p.y + 0.35`) when Rapier trimesh is absent in unit mocks:
    // use nominal 8 m pole drop so under-bridge fixtures still illuminate their lower street level.
    if(queried>p.y+.35){
      const nominal=p.y-8;
      lampGroundCache.set(p,nominal);
      return nominal;
    }
    lampGroundCache.set(p,null);
    return null;
  }

  function addPool(p:LampPoint,lampScale=1){
    if(lampScale<=.001)return;
    const h=resolveLampGroundY(p);
    if(h===null)return;
    const drop=p.y-h;
    if(drop<1||drop>23)return;
    const r=Math.min(13,drop*1.16);
    const ox=fieldOrigin.x,oz=fieldOrigin.z;
    if(p.x<ox-r||p.x>ox+2*radius+r||p.z<oz-r||p.z>oz+2*radius+r)return;
    const level=heights(h);
    let rays=lampRays.get(p);
    if(!rays){
      rays=new Float32Array(rayCount);
      for(let j=0;j<rayCount;j++){
        const angle=j*Math.PI*2/(rayCount-1);
        rays[j]=queries?.ray(p,{x:Math.cos(angle),y:-(drop-.2)/r,z:Math.sin(angle)},r)??r;
      }
      lampRays.set(p,rays);
    }
    for(let j=start(p.z-r,oz);j<stop(p.z+r,oz);j++){
      const z=oz+(j+.5)*step-p.z;
      for(let i=start(p.x-r,ox);i<stop(p.x+r,ox);i++){
        const x=ox+(i+.5)*step-p.x,d=Math.sqrt(x*x+z*z);
        if(d>=r)continue;
        const k=Math.min(rayCount-2,Math.floor((Math.atan2(z,x)/(2*Math.PI)+1)%1*(rayCount-1)));
        const reach=Math.min(rays[k],rays[k+1]);
        if(d>=reach)continue;
        const f=1-d*d/(r*r),n=(j*size+i)*4;
        const contribution=Math.round(88*lampScale*f*f*smooth((reach-d)/1.25));
        if(contribution>base[n+1])base[n+3]=level;
        base[n+1]=Math.min(140,base[n+1]+contribution);
      }
    }
    pools++;
  }
  function beam(p:Vector3,pose:VehicleEffectPose,forward:Vector3,height:number,side:number,primary:boolean,beamScale=1){
    if(beamScale<=.001)return;
    const norm=Math.hypot(forward.x,forward.z);
    if(norm<.45)return;
    const dx=forward.x/norm,dz=forward.z/norm, slope=forward.y/norm;
    const distance=primary?36:24,ox=fieldOrigin.x,oz=fieldOrigin.z;
    for(let j=0;j<rayCount;j++){
      const w=(j/(rayCount-1)*2-1)*spread+side*.033;
      const direction={x:dx+dz*w,y:slope-.009,z:dz-dx*w};
      limits[j]=queries?.ray(p,direction,distance,pose.id)??distance;
    }
    const limit=limits[8];
    if(beams<2)range=Math.max(range,limit);
    const farX=p.x+dx*distance,farZ=p.z+dz*distance;
    const xRadius=Math.abs(dz)*distance*(spread+.04)+.4,zRadius=Math.abs(dx)*distance*(spread+.04)+.4;
    const i0=start(Math.min(p.x,farX-xRadius),ox),i1=stop(Math.max(p.x,farX+xRadius),ox);
    const j0=start(Math.min(p.z,farZ-zRadius),oz),j1=stop(Math.max(p.z,farZ+zRadius),oz);
    for(let j=j0;j<j1;j++)for(let i=i0;i<i1;i++){
      const x=ox+(i+.5)*step-p.x,z=oz+(j+.5)*step-p.z,d=x*dx+z*dz;
      if(d<.25||d>=distance)continue;
      const u=(x*dz-z*dx-side*d*.033)/(d*spread+.21);
      if(Math.abs(u)>=1)continue;
      const k=Math.max(0,Math.min(15,Math.floor((u+1)*8)));
      const reach=Math.min(limits[k],limits[k+1]);
      if(d>=reach)continue;
      const f=1-u*u;
      const energy=f*f*smooth((d-.25)/3.8)*smooth((reach-d)/Math.min(9,reach*.25))/
        (1+d*d*.0028);
      const n=(j*size+i)*4, value=Math.round((primary?154:89)*beamScale*energy);
      if(value>pixels[n])pixels[n+2]=heights(p.y-height+slope*d);
      pixels[n]=Math.min(244,pixels[n]+value);
    }
    const hazeReach=Math.min(19,...limits.subarray(4,13));
    scatter(p,dx,dz,slope,hazeReach);
    beams++;
  }
  function update(camera:T.Vector3,vehicles:readonly VehicleEffectPose[],street:readonly LampPoint[],
    streamed:readonly LampPoint[],revision:number,strength:number,haze:number,rain:number,quality:string,
    vehicleStrength=strength){
    primarySpread.value=0;left=right=null;range=beams=fogVertices=0;focused=false;fog.visible=false;
    const anyForcedHeadlamp=vehicles.some(v=>v.running!==false&&v.headlights===true);
    const maxVehicleGain=anyForcedHeadlamp?Math.max(vehicleStrength,.85):vehicleStrength;
    const effectiveGain=enabled?Math.max(strength,maxVehicleGain):0;
    gain.value=effectiveGain;wet.value=rain;
    if(effectiveGain<.001){pools=0;cell='';return;}
    const lampScale=Math.min(1,Math.max(0,strength/effectiveGain));
    const lampBucket=Math.round(lampScale*64);
    const x=Math.round(camera.x/12)*12,z=Math.round(camera.z/12)*12;
    // Under an elevated bridge deck, `queries.ground(camera.x, camera.z)` returns the upper deck
    // above `camera.y`; anchor `fieldOrigin.y` to `camera.y` so the lower street stays within +/-20 m.
    const camGround=queries?.ground(camera.x,camera.z);
    const refY=camGround!==undefined&&camGround<=camera.y+2.5?camGround:camera.y;
    const y=Math.round(refY/8)*8;
    const next=x+'/'+z+'/'+y+'/'+quality;
    const rebuild=cell!==next||revision!==lastRevision||lampBucket!==lastLampScale;
    if(rebuild){
      cell=next;lastRevision=revision;lastLampScale=lampBucket;
      fieldOrigin.set(x-radius,y,z-radius);base.fill(0);pools=0;
      if(lampScale>.001){
        const cap=quality==='low'?12:quality==='medium'?24:36;
        const nearest:LampPoint[]=[];
        for(const list of [street,streamed])for(const p of list)
          if(Math.abs(p.x-x)<80&&Math.abs(p.z-z)<80)nearest.push(p);
        nearest.sort((a,b)=>(a.x-x)**2+(a.z-z)**2-(b.x-x)**2-(b.z-z)**2);
        for(const p of nearest.slice(0,cap))addPool(p,lampScale);
      }
      updates++;
    }
    if(previousBeams||rebuild)pixels.set(base);
    let first:VehicleEffectPose|undefined,second:VehicleEffectPose|undefined,a=Infinity,b=Infinity;
    for(const v of vehicles){
      if(v.running===false||v.headlights===false)continue;
      const vGain=v.headlights===true?Math.max(vehicleStrength,.85):vehicleStrength;
      if(vGain<=.001)continue;
      const d=v.focus?-1:(v.x-camera.x)**2+(v.z-camera.z)**2;
      if(d>40*40)continue;
      if(d<a){second=first;b=a;first=v;a=d;}else if(d<b){second=v;b=d;}
    }
    if(first&&!previousBeams&&!rebuild)pixels.set(base);
    mist.value=maxVehicleGain*(quality==='low'?0:.012*rain+.026*smooth((haze-.35)/.65));
    for(const pose of [first,quality==='low'?undefined:second]){
      if(!pose)continue;
      const f=lightFrame(pose);
      if(f.up.y<.4)continue;
      const vGain=pose.headlights===true?Math.max(vehicleStrength,.85):vehicleStrength;
      const beamScale=Math.min(1,Math.max(0,vGain/effectiveGain));
      const primary=pose===first;
      if(primary){
        left=vec(f.left);right=vec(f.right);focused=!!pose.focus;
        primaryAxis.set((f.left.x+f.right.x)/2,(f.left.z+f.right.z)/2,f.forward.x,f.forward.z);
        primarySpread.value=Math.hypot(f.left.x-f.right.x,f.left.z-f.right.z)/2;
      }
      beam(f.left,pose,f.forward,f.height,1,primary,beamScale);
      beam(f.right,pose,f.forward,f.height,-1,primary,beamScale);
    }
    if(beams||previousBeams||rebuild)field.needsUpdate=true;
    previousBeams=beams;
    if(fogVertices){fogGeometry.setDrawRange(0,fogVertices/4*6);verts.needsUpdate=uv.needsUpdate=true;fog.visible=true;}
  }
  return {field,register,update,get enabled(){return enabled;},
    setEnabled(value:boolean){enabled=value;cell='';},
    stats:()=>({enabled,active:enabled&&(beams>0||pools>0),beams,pools,fogTriangles:fogVertices/2,updates,focused,left,right,range})};
}
