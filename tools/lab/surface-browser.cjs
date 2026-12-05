const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

module.exports = async function checkSurfaces({probe, begin, holdKey, pause, save, writeSave, importFile,
  evaluate, capture, resize, waitFor, simulatedTime, aerialSurface = false}) {
  const report = [];
  await resize(900, 600);
  await begin();
  await pause();
  const seed = (await save()).snapshot;
  const still = async name => {
    const {snapshot:p, canvasImage} = await evaluate(`new Promise(resolve => requestAnimationFrame(() => {
      const canvas = document.querySelector('canvas#world');
      const {x,z,tick,walkingGround,cameraPosition,cameraYaw,cameraPitch,cameraProjection,cameraView,aircraft,regional,calls,triangles} = window.nskProbe();
      resolve({snapshot:{x,z,tick,walkingGround,cameraPosition,cameraYaw,cameraPitch,cameraProjection,cameraView,aircraft,regional,calls,triangles},
        canvasImage:canvas.toDataURL('image/png')});
    }))`, 60000);
    const bytes=Buffer.from(canvasImage.split(',')[1],'base64');
    assert.ok(bytes.length > 5000, 'Game canvas must contain a complete rendered frame');
    if (process.env.NSK_BROWSER_CAPTURES) {
      const directory = path.resolve(process.env.NSK_BROWSER_CAPTURES);
      await fs.mkdir(directory, {recursive: true});
      await fs.writeFile(path.join(directory, name + '.png'),bytes);
    }
    report.push({name, tick: p.tick, position: [p.x, p.z], walkingGround: p.walkingGround,
      camera: p.cameraPosition, cameraYaw: p.cameraYaw, cameraPitch: p.cameraPitch,
      cameraProjection: p.cameraProjection, cameraView: p.cameraView,
      aircraft: p.aircraft, regional: p.regional, calls: p.calls, triangles: p.triangles,
      width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20),
      sha256:require('node:crypto').createHash('sha256').update(bytes).digest('hex')});
    console.log('SURFACE_FRAME ' + JSON.stringify({name, position:[p.x,p.z], camera:p.cameraPosition, calls:p.calls,triangles:p.triangles}));
  };
  async function replayRiverAndSquare() {
    async function restoreFlight(name,x,y,z,pitch,yaw=0) {
      const aircraft={...seed.aircraft,x,y,z,yaw,pitch:0,roll:0,rpm:1,running:true,
        occupied:true,grounded:false,velocityX:0,velocityY:0,velocityZ:0};
      await importFile(await writeSave(name,{...seed,x,z,yaw,cameraYaw:yaw,cameraPitch:pitch,aircraft,rigidWalker:undefined}));
      await waitFor('loaded airspace '+name,async()=>{
        const p=await probe();
        return p.aircraft.occupied && p.regional.resident.length>=2 && p.regional.overview.resident.length>=2;
      },150000);
    }
    for (const [x,y,z] of [[310,254,1854],[1174,315,2529]]) {
      await restoreFlight('river-'+y,x,y,z,.23);
      for(let i=0;i<8;i++){
        if(i>0){
          const yaw=(await probe()).cameraYaw;
          await holdKey('ArrowLeft','ArrowLeft',37,()=>waitFor('next river bearing',()=>evaluate(
            `(()=>{const d=window.nskProbe().cameraYaw-(${yaw});return Math.atan2(Math.sin(d),Math.cos(d))>=.76;})()`),60000));
          await simulatedTime(420);
        }
        await still(`river-${y}-bearing-${i}`);
        const p=report.at(-1);
        assert.ok(p.aircraft.occupied && Math.hypot(p.aircraft.x-x,p.aircraft.z-z)<1);
      }
      await pause();
    }
    await restoreFlight('low-oblique-square',30,67,-346,.06);
    let previous=(await probe()).aircraft.z;
    await holdKey('KeyW','w',87,async()=>{
      for(let i=0;i<8;i++){
        await waitFor('advancing over the square',()=>evaluate(`window.nskProbe().aircraft.z>${previous+3}`),90000);
        await still('square-67-'+i);
        previous=report.at(-1).aircraft.z;
      }
    });
    await pause();
    await restoreFlight('river-tile-crossing',650,315,2010,.42);
    await still('river-crossing-approach');
    await holdKey('KeyW','w',87,async()=>{
      await waitFor('forward across live tile boundary',()=>evaluate('window.nskProbe().aircraft.z>2055'),120000);
      await still('river-crossing-exit');
    });
    assert.ok(report.at(-1).regional.resident.includes('r0_1'));
    for(const p of report){
      assert.ok(p.regional.peakResident<=8 && p.regional.peakInFlight<=2);
      assert.ok(p.regional.overview.peakResident<=9 && p.regional.overview.peakInFlight<=2);
      assert.equal(p.regional.failures+p.regional.overview.failures,0);
    }
  }
  try {
    if(aerialSurface){
      await replayRiverAndSquare();
      return;
    }
    const legs=[[42,80,-545,.65],[75,380,-820,.83],[110,650,-1150,.81],[-1500,260,2010,.8]];
    for (const [x, y, z, pitch] of legs) {
      const aircraft = {...seed.aircraft, x, y, z, yaw: 0, pitch: 0, roll: 0, rpm: 1, running: true,
        occupied: true, grounded: false, velocityX: 0, velocityY: 0, velocityZ: 4};
      await importFile(await writeSave('surfaces-' + y, {...seed, x, z, yaw: 0,
        cameraYaw: 0, cameraPitch: pitch, aircraft, rigidWalker: undefined}));
      await waitFor('flight overview and airborne mode at ' + y, () => evaluate(
        'window.nskProbe().regional.overview.resident.length > 0 && window.nskProbe().aircraft.occupied'), 150000);
      let previous = (await probe()).aircraft.z;
      await holdKey('KeyW', 'w', 87, async () => {
        for (let i = 0; i < 8; i++) {
          await waitFor('moving camera at ' + y + ' frame ' + i, () => evaluate(
            `window.nskProbe().aircraft.z > ${previous + 3}`), 150000);
          await still(`flight-${y}-${i}`);
          const sample = report.at(-1);
          assert.ok(sample.aircraft.occupied && !sample.aircraft.grounded && sample.aircraft.z > previous);
          previous = sample.aircraft.z;
        }
        if (x===-1500) {
          await waitFor('flight crossed the live terrain tile boundary', () => evaluate(
            'window.nskProbe().aircraft.z > 2048'), 150000);
          await still('flight-260-tile-crossing');
        }
      });
      await pause();
    }
    const x = 24, z = -267, yaw = -Math.PI + .18;
    await importFile(await writeSave('surfaces-at-university', {...seed, x, z, yaw,
      cameraYaw: yaw, cameraPitch: .15, velocityX: 0, velocityZ: 0, rigidWalker: undefined}));
    await still('university-walking-start');
    await capture('university-hud');
    const start = await probe();
    await holdKey('KeyW', 'w', 87, async () => {
      await waitFor('walking along the university frontage', () => evaluate(
        `Math.hypot(window.nskProbe().x-(${start.x}), window.nskProbe().z-(${start.z})) > 4`), 150000);
      await still('university-walking-motion');
    });
    assert.ok(report.at(-1).walkingGround >= -.051);
    await pause();
    await importFile(await writeSave('surfaces-at-city-hall', {...seed, x:86.6, z:40, yaw,
      cameraYaw:yaw,cameraPitch:.18,velocityX:0,velocityZ:0,rigidWalker:undefined}));
    await still('city-hall-walking');
    await capture('city-hall-hud');
  } finally {
    if (process.env.NSK_BROWSER_CAPTURES) {
      const directory = path.resolve(process.env.NSK_BROWSER_CAPTURES);
      await fs.mkdir(directory, {recursive: true});
      await fs.writeFile(path.join(directory, 'surface-motion.json'), JSON.stringify(report, null, 2) + '\n');
    }
  }
};
