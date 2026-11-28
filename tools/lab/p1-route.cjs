// Runs the public walking controls at normal speed, with read-only lab telemetry.
require('./local-admission.cjs')('3d-route');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const target = new URL(process.argv[2] || 'http://localhost:5173/');
target.searchParams.set('lab','1');
const dir = path.resolve('local/screenshots/game');
fs.mkdirSync(dir,{recursive:true});fs.mkdirSync('local/qa',{recursive:true});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined,headless:true,args:['--enable-gpu','--use-angle=d3d11','--disable-extensions']});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:720},locale:'ru-RU'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const startTime=Date.now();
  await page.goto(target.href,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>typeof window.nskProbe==='function',null,{timeout:60000});
  const loadMs=Date.now()-startTime;
  await page.locator('#start').click();
  if(!await page.evaluate(()=>Boolean(document.pointerLockElement))){await page.mouse.move(740,360);await page.mouse.down()}
  const measure=await page.evaluate(()=>{
    const meta={frames:[],calls:0,triangles:0,gpu:''};
    const g=document.querySelector('#world').getContext('webgl2');
    const ext=g.getExtension('WEBGL_debug_renderer_info');meta.gpu=ext?g.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown';
    window.routeMeasurements=meta;
    let last=0;
    function capture(t){
      const p=window.nskProbe();
      if(p.phase==='walk'&&!p.overlay){if(last)meta.frames.push(t-last);last=t;
        meta.calls=Math.max(meta.calls,p.calls);meta.triangles=Math.max(meta.triangles,p.triangles);
      }else last=0;
      requestAnimationFrame(capture);
    }
    requestAnimationFrame(capture);return meta.gpu;
  });
  const stop=(x,z)=>[x,z];
  const spawn=stop(51.65,-146.35);
  const fork=stop(57.99,-204.89);
  const legs=[
    {name:'04-monument',points:[stop(60,-135)],look:stop(78.25,-115.34)},
    {name:'05-metro',points:[spawn,stop(41.05,-209.86),fork,stop(51.5,-202.91)],look:stop(51.5,-202.91)},
    {name:'06-opera-house',points:[fork,stop(83.05,-168.87),stop(87.01,-152.43),stop(96.76,-130.02),stop(119.43,-133.67),stop(169.15,-141.69),stop(173.89,-142.45),stop(183.38,-143.98),stop(198.70,-140.78)],look:stop(240,-145)}
  ];
  const reached=[];
  for(const leg of legs){
    const outcome=await page.evaluate(async({points,look})=>{
      function headingTo(x,z){
        const p=window.nskProbe(),a=Math.atan2(x-p.x,z-p.z);
        const turn=Math.atan2(Math.sin(a-p.cameraYaw),Math.cos(a-p.cameraYaw));
        // Feed the same DOM events a dragged mouse emits. Input never writes a pose.
        window.dispatchEvent(new PointerEvent('pointermove',{pointerId:1,movementX:-turn/.003,bubbles:true}));
      }
      const key=(type,code)=>document.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true}));
      const start=performance.now();
      key('keydown','ShiftLeft');key('keydown','KeyW');
      try{
        for(const [x,z] of points){
          for(;;){
            const p=window.nskProbe();
            if(p.phase!=='walk'||p.overlay||performance.now()-start>120000)throw Error('Route blocked '+JSON.stringify({p,x,z}));
            if(Math.hypot(p.x-x,p.z-z)<.72)break;
            // Mouse movement is measured relative to the last camera yaw.
            headingTo(x,z);
            await new Promise(ok=>setTimeout(ok,75));
          }
        }
      }finally{key('keyup','KeyW');key('keyup','ShiftLeft')}
      headingTo(...look);return window.nskProbe();
    },leg);
    reached.push({leg:leg.name,x:outcome.x,z:outcome.z,tick:outcome.tick});
    await page.waitForTimeout(150);await page.screenshot({path:path.join(dir,leg.name+'.png')});
    console.log('arrived',reached.at(-1));
  }
  const m=await page.evaluate(()=>window.routeMeasurements);
  const samples=m.frames.sort((a,b)=>a-b);
  const q=f=>Math.round(samples[Math.min(samples.length-1,Math.floor(f*samples.length))]*10)/10;
  const report={loadMs,gpu:measure,viewport:[1280,720],frames:samples.length,p50:q(.5),p95:q(.95),p99:q(.99),max:q(1),over100:samples.filter(x=>x>100).length,peakDrawCalls:m.calls,peakTriangles:m.triangles,reached,errors};
  fs.writeFileSync('local/qa/p1-route-results.json',JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
