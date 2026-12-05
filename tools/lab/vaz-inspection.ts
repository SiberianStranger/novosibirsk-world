/** Browser proof with the actual fleet batches. The camera always stays at the measured distance.
 * The inspection views use a long focal length to inspect the lower LOD geometry without forcing it. */
import * as T from 'three';
import { createZhiguliFleet, loadZhiguli, carDriverGeometry } from '../../packages/render/zhiguli';
import { createPedestrian, loadCivilianModel } from '../../packages/render/pedestrian';

const models = ['2101','2114','21099'];
const width = 560, height = 320;
const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(width, height);
const camera = new T.PerspectiveCamera(45, width / height, .08, 220);
const scene = new T.Scene();
scene.background = new T.Color(0xb8c4ca);
const root = new T.Group();
scene.add(root);
const sun = new T.DirectionalLight(0xfff5e0, 2.25);
scene.add(new T.HemisphereLight(0xeef6ff, 0xb7aa9b, 1.88), sun);
const [cars, driver, civilian] = await Promise.all([loadZhiguli(),createPedestrian(4),loadCivilianModel()]);
const rig = carDriverGeometry(driver.root, T.AnimationClip.findByName(civilian.animations, 'Sitting')!);
const fleet = createZhiguliFleet(root,cars,rig,45);
const frustum = new T.Frustum();
const log = [];
const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d')!;
const save = async (name: string) => {
  const blob = await new Promise<Blob>(done => canvas.toBlob(b => done(b!), 'image/png'));
  if (!blob || !(await fetch('/save/'+name+'.png', { method:'POST', body:blob })).ok) throw Error('Capture failed');
};
function shot(model: number, distance: number, azimuth: number, aimZ: number, lightAngle: number, span: number) {
  const pitch = aimZ === .38 ? .57 : aimZ ? .365 : .226;
  const radius = distance * Math.cos(pitch);
  camera.position.set(radius*Math.sin(azimuth), distance*Math.sin(pitch),radius*Math.cos(azimuth));
  camera.fov = span ? T.MathUtils.radToDeg(2*Math.atan(span/(2*Math.max(.5,distance-aimZ)))) : 60;
  camera.lookAt(0,aimZ ? .73 : .755,aimZ);
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  sun.position.set(Math.sin(lightAngle),.65,Math.cos(lightAngle));
  fleet.begin();
  fleet.place(frustum,camera.position,aimZ ? 4 : 9,{x:0,z:0,yaw:0,groundHeight:0,model},true,false,0);
  fleet.end();
  renderer.render(scene,camera);
  const lod = distance < (model ? 14 : 24) ? 0 : distance < (model ? 48 : 70) ? 1 : model === 2 && distance >= 85 ? 3 : 2;
  const name = 'VAZ-'+models[model]+' paint LOD'+lod;
  const mesh = root.getObjectByName(name) as T.InstancedMesh;
  if (!mesh?.visible || mesh.count !== 1 || renderer.info.render.triangles < 1400)
    throw Error('Missing geometry '+name+' at '+distance);
  log.push({model:models[model],lod,distance,azimuth,lightAngle,span,triangles:renderer.info.render.triangles,calls:renderer.info.render.calls});
}
for (let model=0;model<3;model++) {
  for (const [lod,distance] of (model === 2 ? [6.5,35,64,110] : [6.5,35,110]).entries()) {
    canvas.width=width*3;canvas.height=height*4;
    for(let i=0;i<12;i++){
      shot(model,distance,i*Math.PI/6,0,.6+i*Math.PI/4,3.10);
      ctx.drawImage(renderer.domElement,i%3*width,Math.floor(i/3)*height);
    }
    await save('orbit-'+models[model]+'-'+lod);
  }
  canvas.width=width*2;canvas.height=height*4;
  for(let i=0;i<8;i++){
    shot(model,4.25,i%2 ? -.43:.43,1.39,i*Math.PI/4,1.45);
    ctx.drawImage(renderer.domElement,i%2*width,Math.floor(i/2)*height);
  }
  await save('light-'+models[model]);
  // Reproduce the owner's elevated approach to each front door and the nose.
  if (model > 0) {
    canvas.width=width*2; canvas.height=height*4;
    for (const [i,a] of [.61,-.61,1.12,-1.12,1.57,-1.57,2.32,-2.32].entries()) {
      shot(model,3.55,a,.38,1.3+a,0);
      ctx.drawImage(renderer.domElement,i%2*width,Math.floor(i/2)*height);
    }
    await save('approach-'+models[model]);
  }
  canvas.width=width*2;canvas.height=height*(model === 2 ? 4 : 3);
  const bounds = model === 2 ? [7,13.9,14.1,47.9,48.1,84.9,85.1,110] : model ? [7,13.9,14.1,47.9,48.1,110] : [7,23.9,24.1,69.9,70.1,110];
  for (const [i,d] of bounds.entries()) {
    shot(model,d,.93,0,.63,0);
    ctx.drawImage(renderer.domElement,i%2*width,Math.floor(i/2)*height);
  }
  await save('distance-'+models[model]);
}
await fetch('/save/frames.json',{method:'POST',body:JSON.stringify(log,null,2)});
renderer.dispose();
