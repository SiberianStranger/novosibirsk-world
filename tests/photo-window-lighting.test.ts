import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {photoMask,photoWindows,type PhotoKey} from '../packages/render/photo-window-masks';
import {photoLighting,photoIdentity,createWindowLighting} from '../packages/render/photo-window-lighting';
import {windowProfile,windowEpoch,windowFraction,windowSeed} from '../packages/render/weather/window-occupancy';
import {createWeatherSky} from '../packages/render/weather/sky';
import {cooperativeAvenue,cooperativeSquare} from '../packages/render/centre-cooperative-measurements';
import {makeKalininaLandmarks} from '../packages/render/kalinina-landmarks';
import {makeSquarePerimeter} from '../packages/render/square-perimeter';
import {makeTradeHouse} from '../packages/render/trade-house';
import {makeOpera} from '../packages/render/landmarks';
import {makeOperaFrontages} from '../packages/render/opera-frontages';
import {makeOperaStreetDetails} from '../packages/render/opera-street-details';
import {StreetMap} from '../packages/world/area';

test('photo masks reject masonry, lettering, shop signs, mullions and doors',t=>{
  let bytes=0,rooms=0;
  for(const key of Object.keys(photoWindows) as PhotoKey[]){
    const m=photoMask(key), at=(x:number,y:number)=>m.data[2*((m.height-1-y)*m.width+x)];
    assert.ok(m.data.some((v,i)=>i%2===0&&v>0),key);
    assert.deepEqual(m.data,photoMask(key).data);
    assert.equal(at(0,0),0);
    bytes+=m.data.length;rooms+=m.rooms;
    if(key==='coop-avenue'||key==='coop-square'){
      const face=key==='coop-avenue'?cooperativeAvenue:cooperativeSquare;
      for(const shop of face.shops)for(const [l,t,r,b] of shop.signs??[])
        for(let y=t;y<b;y++)for(let x=l;x<r;x++)assert.equal(at(x,y),0,key+' sign');
      for(const [l,t,r,b] of [...face.firstOfficeFloor,...face.secondOfficeFloor,...face.oriels.flatMap(o=>o.panes.flat())]){
        let active=false;
        for(let x=l;x<r&&!active;x++)for(let y=t;y<b;y++)if(at(x,y)){active=true;break;}
        assert.ok(active,key+' missing aperture '+[l,t,r,b]);
      }
    }
    const excluded:Partial<Record<PhotoKey,number[][]>>={
      'coop-square':[[380,45],[246,112],[300,195]],'coop-avenue':[[644,279],[728,278],[510,282],[373,130]],
      'hall-front':[[509,31],[512,405],[304,102]],'hall-side':[[288,390],[544,356]],
      'university-front':[[259,470],[764,460]],'university-end':[[302,410],[521,405]],
      bank:[[112,65],[321,27],[221,90]],telecom:[[460,228],[319,317]],
      'trade-house-facade':[[380,228],[1014,85]],'trade-house-metro':[[200,12],[51,132]],
    };
    for(const [x,y] of excluded[key]??[])assert.equal(at(x,y),0,key+' '+x+','+y);
  }
  assert.equal(bytes,7656928);assert.equal(Object.keys(photoWindows).length,13);
  t.diagnostic(JSON.stringify({bytes,rooms}));
});

test('same clock and identity give stable occupancy, with distinct profiles and a cautious fallback',()=>{
  const home={canonicalId:'way/1',usage:'residential',subtype:'home',zone:'upper',
    confidence:'supported',epoch:windowEpoch,evidence:'test fixture'} as const;
  assert.equal(windowProfile(home),'home');
  assert.equal(windowProfile({...home,confidence:'tentative'}),'unknown');
  assert.equal(windowProfile({...home,epoch:null}),'unknown');
  assert.equal(windowProfile({...home,usage:'mixed',zone:'other'}),'unknown');
  assert.equal(windowProfile({...home,usage:'mixed',zone:'shop',subtype:'retail'}),'retail');
  assert.equal(windowProfile(photoIdentity('coop-square',true)),'retail');
  assert.equal(windowProfile(photoIdentity('coop-square',false)),'unknown');
  assert.equal(windowSeed('way/7/front/3/5'),windowSeed('way/7/front/3/5'));
  assert.notEqual(windowSeed('way/7/front/3/5'),windowSeed('way/7/front/4/5'));
  assert.ok(windowFraction('home',1200)>windowFraction('home',1380));
  assert.ok(windowFraction('home',1380)>windowFraction('home',120));
  assert.ok(windowFraction('home',300)>windowFraction('home',120));
  assert.equal(windowFraction('office',-1),windowFraction('office',1439));
  assert.ok(Math.abs(windowFraction('office',1439.99)-windowFraction('office',0))<.0001);
});

test('the emission hook preserves albedo, cloud shading and one material per atlas',()=>{
  const tex=new T.Texture(),material=new T.MeshStandardMaterial({map:tex});
  const sky=createWeatherSky(new T.Scene()),clock=createWindowLighting();
  assert.equal(photoLighting(material,'coop-square'),material);
  sky.cloudShadows(material);
  clock.register(material);clock.register(material);
  const shader={uniforms:{},vertexShader:T.ShaderLib.standard.vertexShader,fragmentShader:T.ShaderLib.standard.fragmentShader};
  material.onBeforeCompile(shader as any,{} as T.WebGLRenderer);
  assert.ok(shader.fragmentShader.includes('cloudDensity')&&shader.fragmentShader.includes('texelFetch(emissiveMap'));
  assert.ok(shader.vertexShader.includes('vCloudWorld')&&shader.vertexShader.includes('vWindowOffset'));
  assert.strictEqual(material.map,tex);assert.equal(material.emissiveMap?.format,T.RGFormat);
  assert.equal(clock.stats().materials,1);
  clock.update(720,true,52);assert.equal(clock.stats().strength,0);
  clock.update(120,true,-13);assert.ok(clock.stats().strength>.8);
  clock.update(120,false,-13);assert.equal(clock.stats().strength,0);
  assert.equal(photoLighting(new T.MeshStandardMaterial(),'coop-lettering.png').emissiveMap,null);
});

test('the physical floor is stable across the Kalinina fold and the courtyard UV reuse',()=>{
  const loader=new T.TextureLoader();loader.load=()=>new T.Texture();
  const book={id:'way/53163510',kind:'yes',height:35,baseHeight:0,rings:[[[0,0],[1,0],[1,1],[0,1],[0,0]]]};
  const [item]=makeKalininaLandmarks({buildings:[book]} as any,loader);
  const wing=item.mass.children.find((m:any)=>m.material.name==='kalinina-book-east.jpg') as T.Mesh;
  const offset=wing.geometry.getAttribute('windowOffset');
  assert.equal(offset.count,80);
  const levels=Array.from({length:10},(_,i)=>offset.getX(i*4));
  assert.equal(new Set(levels).size,10);
  assert.deepEqual(levels,Array.from({length:10},(_,i)=>offset.getX(40+i*4)));
  const world=JSON.parse(readFileSync('apps/web/public/world/lenin-square.json','utf8'));
  const model=makeSquarePerimeter(world,loader).find(m=>m.id==='way/29110443')!;
  const end=model.mass.children.find((m:any)=>m.material.name==='Centre elevation: university-end') as T.Mesh;
  const v=end.geometry.getAttribute('windowOffset'), uv=end.geometry.getAttribute('uv');
  assert.equal(v.count,uv.count);
  const repeated=[];
  for(let i=0;i<uv.count;i+=4)
    if(Math.abs(uv.getX(i)*576-28)<.001&&Math.abs((1-uv.getY(i))*450-92)<.001)repeated.push(v.getX(i));
  assert.equal(new Set(repeated).size,7);
  const museum=makeTradeHouse(world.buildings.find((b:any)=>b.id==='way/25657749'),loader);
  for(const group of [museum.mass,museum.detail])assert.equal(group.children.filter((o:any)=>o.material.emissiveMap).length,1);
});

test('upgraded Opera House, Ring 1 LED clock, Ring 2 frontages, and park posts expose valid nightEmission hooks',()=>{
  const world=JSON.parse(readFileSync('apps/web/public/world/lenin-square.json','utf8'));
  const map=new StreetMap(world);
  const loader={load:()=>new T.Texture()} as T.TextureLoader;
  const opera=makeOpera();
  const perimeter=makeSquarePerimeter(world,loader);
  const frontages=makeOperaFrontages(world,loader);
  const fittings=makeOperaStreetDetails(world,map);

  const collectEmissive=(root:T.Object3D)=>{
    const found:T.Material[]=[];
    root.traverse(n=>{
      const mat=(n as T.Mesh<T.BufferGeometry,T.Material>).material;
      if(mat&&typeof mat.userData?.nightEmission==='number'&&mat.userData.nightEmission>0)found.push(mat);
    });
    return found;
  };
  assert.ok(collectEmissive(opera).length>=2,'Opera lantern globes and vestibule glazing');
  assert.ok(perimeter.some(g=>collectEmissive(g.detail).length>0),'City Hall corner LED clock');
  assert.ok(frontages.every(g=>collectEmissive(g.mass).length===1),'every Ring 2 frontage group carries shared night-lit windows');
  assert.ok(collectEmissive(fittings).length>=1,'Theatre Square post lanterns');
});
