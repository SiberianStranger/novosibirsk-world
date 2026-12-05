const assert = require('node:assert/strict');

const models = {
  '71-619K': { width: 2.50, length: 15.33 },
  '71-605': { width: 2.60, length: 15 },
};
// Points validated against the actual district and regional walk masks. Each
// shot starts at a separate ordinary portable street checkpoint, before motion.
const views = [
  { name:'ktm19-front', id:'tram-3135', model:'71-619K', x:408.440,z:-255.415,yaw:-.105775 },
  { name:'ktm19-rear', id:'tram-3135', model:'71-619K', x:420.621,z:-242.013,yaw:-1.572552 },
  { name:'ktm5-front', id:'tram-ktm5-reconstruction', model:'71-605', x:4234.052,z:-142.866,yaw:2.268205 },
  { name:'ktm5-rear', id:'tram-ktm5-reconstruction', model:'71-605', x:4254.957,z:-162.127,yaw:-.784074 },
];

function transform(matrix, [x,y,z,w]) {
  return [0,1,2,3].map(row => matrix[row]*x + matrix[row+4]*y + matrix[row+8]*z + matrix[row+12]*w);
}

function outline(probe, car) {
  const dimensions = models[car.model];
  const s = Math.sin(car.yaw), c = Math.cos(car.yaw), points=[];
  for (const x of [-dimensions.width/2,dimensions.width/2]) {
    for (const z of [-dimensions.length/2,dimensions.length/2]) {
      for (const y of [.33,3.15]) {
        points.push(transform(probe.cameraView, [car.x+x*c+z*s,car.y+y,car.z-x*s+z*c,1]));
      }
    }
  }
  points.push(transform(probe.cameraView, [car.x-1.8*s,car.y+5.8,car.z-1.8*c,1]));
  assert.ok(points.every(([, ,z])=>z < -1),'Tram outline is in front of the normal camera');
  const projected=points.map(point=>{
    const [x,y,,w]=transform(probe.cameraProjection,point);
    return {x:x/w,y:y/w};
  });
  const xs=projected.map(point=>point.x), ys=projected.map(point=>point.y);
  const width=Math.max(...xs)-Math.min(...xs), height=Math.max(...ys)-Math.min(...ys);
  assert.ok(projected.every(point=>Math.abs(point.x)<1 && Math.abs(point.y)<1),
    `Frame cuts off the tram: ${JSON.stringify(projected)}`);
  assert.ok(width>.41&&height>.24,'The exterior should occupy a significant part of the frame');
  return {width,height};
}

module.exports = async function checkTramViews({begin,pause,save,writeSave,importFile,probe,reset,capture,waitFor}) {
  await begin();
  await pause();
  const {rigidWalker,vehicleDeck,tramRide,...street}=(await save()).snapshot;
  const evidence=[];
  const selected = process.env.NSK_TRAM_VIEW ? views.filter(view => view.name === process.env.NSK_TRAM_VIEW) : views;
  assert.ok(selected.length, 'Unknown tram exterior view');
  for (const [index,fixture] of selected.entries()) {
    if (index) { await reset(); await begin(); await pause(); }
    await importFile(await writeSave(fixture.name,{
      ...street,x:fixture.x,z:fixture.z,yaw:fixture.yaw,cameraYaw:fixture.yaw,cameraPitch:.16,
      cameraDistance:6,velocityX:0,velocityZ:0,
    }));
    let lastProjection;
    const state=await waitFor('ordinary exterior of '+fixture.name,async()=>{
      const value=await probe();
      const car=value.trams.find(item=>item.id===fixture.id&&item.speed<.06);
      if (!car || Math.hypot(value.x-fixture.x,value.z-fixture.z)>.8) return false;
      try { outline(value,car); return value; }
      catch (error) { lastProjection=error.message; return false; }
    },45000).catch(error => { throw new Error(fixture.name+': '+lastProjection,{cause:error}); });
    assert.equal(state.tramRide,undefined);
    const car=state.trams.find(item=>item.id===fixture.id);
    assert.equal(car.model,fixture.model);
    const bounds=outline(state,car);
    const frame=await capture('tram-'+fixture.name);
    evidence.push({name:fixture.name,id:car.id,yaw:fixture.yaw,bounds,sha256:frame.sha256});
  }
  assert.equal(new Set(evidence.map(item=>item.sha256)).size,selected.length);
  console.log('TRAM_EXTERIORS '+JSON.stringify(evidence));
};
