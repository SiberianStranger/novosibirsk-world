/** Reproduce surface defects on the shipped component libraries. Use --report for an old baseline. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { strict as assert } from 'node:assert';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Raycaster, Vector3 } from 'three';

const directory = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'apps/web/public/scenery/cars';
const report = [];
const ray = new Raycaster();
const down = new Vector3(0, -1, 0), back = new Vector3(0, 0, -1);
const limit = Math.cos(Math.PI / 6);
for (const model of [2101, 2114, 21099]) {
  const bytes = readFileSync(resolve(directory, 'vaz-' + model + '.glb'));
  const { scene } = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  for (let lod = 0; lod < 3; lod++) {
    const meshes = scene.children.filter(o => o.name.endsWith(String(lod)) && !o.name.startsWith('wheel'));
    const paint = scene.getObjectByName('paint' + lod);
    const glass = scene.getObjectByName('glass' + lod);
    const problems = { missingNormals: 0, invalidNormals: 0, bonnetHoles: 0, bonnetIntrusions: 0,
      steepBonnetFaces: 0, steepBonnetNormals: 0, abruptReflections: 0,
      openDoors: 0, missingFuelDoor: 0, roofIntrusions: 0, coveredWindscreen: 0, coveredBacklight: 0, unpaintedBridge: 0 };
    for (const { geometry } of meshes) {
      if (!geometry.attributes.normal) {
        problems.missingNormals++;
        geometry.computeVertexNormals(); // Match the 0.5.6 loader for baseline comparisons.
      }
      const normals = geometry.attributes.normal;
      for (let i=0; i<normals.count; i++) {
        const length = Math.hypot(normals.getX(i),normals.getY(i),normals.getZ(i));
        if (!(Math.abs(length - 1) < .001)) problems.invalidNormals++;
      }
    }
    for (let i = -15; i <= 15; i++) {
      let previous;
      for (let j = 0; j < 27; j++) {
        const z = 1.03 + j * (model === 2101 ? .024 : .032);
        ray.set(new Vector3(i * .034, 2, z), down);
        const hit = ray.intersectObjects(meshes)[0];
        if (!hit || hit.point.y < .6) { problems.bonnetHoles++; continue; }
        // Source 8ed7c416: the last two rows turn down to the actual headlight
        // lenses. Compare each sample with node 85 or 149/172 at the same X/Z.
        if (model === 21099 && j >= 25) {
          const lens = j === 26 && Math.abs(i) >= 10;
          const profile = j === 25
            ? [.7777,.7777,.7777,.7777,.7776,.7775,.7774,.7772,.777,.7765,.7758,.7747,.7723,.7688,.7649,.7603]
            : [.752,.7518,.7515,.7512,.7506,.7495,.7484,.7472,.7457,.7433,.7338,.7261,.7181,.71,.702,.6943];
          if (hit.object.name !== (lens ? 'trim' : 'paint') + lod) problems.bonnetIntrusions++;
          if (Math.abs(hit.point.y - profile[Math.abs(i)]) > (lens ? [.003,.008,.016][lod] : .002))
            problems.steepBonnetFaces++;
          continue;
        }
        if (hit.object !== paint) problems.bonnetIntrusions++;
        // The 87-Motors stamping turns down at both outer ends of the leading fold.
        // At these two samples the unmodified source normal has |Y| = 0.863.
        const fold = model === 2114 && lod < 2 && Math.abs(i) === 15 && j === 26;
        if (fold ? Math.abs(Math.abs(hit.normal.y) - .863) > .003 :
          Math.abs(hit.normal.y) < limit) problems.steepBonnetNormals++;
        if (Math.abs(hit.face.normal.y) < limit) problems.steepBonnetFaces++;
        if (previous && previous.dot(hit.normal) < limit) problems.abruptReflections++;
        previous = hit.normal;
      }
    }
    for (const side of [-1,1]) for (let i=0; i<45; i++) for (let j=0; j<23; j++) {
      ray.set(new Vector3(2*side, .365+j*.022, -.865+i*.036), new Vector3(-side,0,0));
      const hit = ray.intersectObject(paint)[0];
      if (!hit || hit.point.x*side < .66) problems.openDoors++;
    }
    for (let i=0; i<35; i++) for (let j=0; j<10; j++) {
      const x = (i-17)*.03, y = 1.004+j*.025;
      ray.set(new Vector3(x,2,(y-1)*4-.765),down);
      if (ray.intersectObjects(meshes)[0]?.object !== paint) problems.roofIntrusions++;
      if (Math.abs(x) > .46) continue;
      ray.set(new Vector3(x,y,3),back);
      const hits = ray.intersectObjects([paint,glass]);
      const inRange = (a,b) => hits.some(h => h.object === paint && h.point.z > a && h.point.z < b);
      if (inRange(.205,.84)) problems.coveredWindscreen++;
      if (inRange(-1.875,-.95)) problems.coveredBacklight++;
    }
    if (model === 2114) for (let i=-54; i<=54; i++) {
      ray.set(new Vector3(i*.01,.58,3),back);
      const hit = ray.intersectObjects(meshes)[0];
      if (!hit || hit.object !== paint || hit.point.z < 1.90) problems.unpaintedBridge++;
    }
    // Node 285 is the separate fuel filler flap on the right rear quarter.
    if (model === 2114 && lod < 2) for (let i=0; i<11; i++) for (let j=0; j<9; j++) {
      ray.set(new Vector3(-2, .60+j*.014, -1.78+i*.014), new Vector3(1,0,0));
      const hit = ray.intersectObject(paint)[0];
      if (!hit || hit.point.x > -.749) problems.missingFuelDoor++;
    }
    const wheels = scene.getObjectByName('wheel'+lod);
    const triangles = [...meshes, wheels].reduce((n,m) => n + m.geometry.index.count/3 * (m===wheels ? 4 : 1), 0);
    report.push({ model, lod, triangles, problems });
  }
}
console.log(JSON.stringify(report, null, 2));
if (!process.argv.includes('--report')) for (const {model,lod,problems} of report)
  for (const [name, count] of Object.entries(problems)) assert.equal(count,0,model+' LOD'+lod+' '+name);
