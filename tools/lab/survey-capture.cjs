// Capture arbitrary fixed game poses in a single private Chromium context.
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {parseArgs} = require('node:util');
const opts = Object.fromEntries(['base','site','out','plan','id','x','z','height','heading','pitch','hfov',
  'span','width','pixels-high','sweep','reference','metro','metroDoors'].map(k=>[k,{type:'string'}]));
opts['dry-run']={type:'boolean'};
const argv=process.argv.slice(2);
for(let i=0;i+1<argv.length;i++){
  if(/^--(?:x|z|height|heading|pitch|hfov|span)$/.test(argv[i]) && /^-(?:\d|\.\d)/.test(argv[i+1])) {
    argv.splice(i,2,argv[i]+'='+argv[i+1]);
  }
}
const args=parseArgs({options:opts,args:argv}).values;
const plan=args.plan ? JSON.parse(fs.readFileSync(args.plan,'utf8')) : {poses:[args]};
const base=args.base || plan.base || 'http://localhost:5173/';
const root=path.resolve(__dirname,'../..'), privateDir=path.join(root,'local','screenshots');
const out=path.resolve(args.out || path.join(privateDir,'survey'));
if(!out.startsWith(privateDir+path.sep))throw Error('Choose a subdirectory under local/screenshots');
const width=Number(args.width || plan.width || 1280),height=Number(args['pixels-high'] || plan.height || 720);
if(![width,height].every(v=>Number.isInteger(v)&&v>=64&&v<=4096))throw Error('Viewport must be 64–4096 px per side');
const views=plan.poses.flatMap((p,i)=>{
  const id=p.id || 'view-'+(i+1);if(!/^[a-z0-9][a-z0-9_-]*$/i.test(id))throw Error('Invalid view name');
  const viewport=[Number(p.width||width),Number(p['pixels-high']||height)];
  if(!viewport.every(v=>Number.isInteger(v)&&v>=64&&v<=4096))throw Error('Invalid pose viewport');
  const pose=Object.fromEntries(['x','z','height','heading','pitch','hfov',...(p.span!==undefined?['span']:[])].map(k=>[k,Number(p[k])]));
  if(!Object.values(pose).every(Number.isFinite)||pose.hfov<10||pose.hfov>150||Math.abs(pose.pitch)>90||
    pose.height<.05||pose.height>1200||(pose.span!==undefined&&(pose.span<1||pose.span>2500)))throw Error('Invalid game camera: '+id);
  const step=Number(p.sweep || 360);
  if(!(step>=10&&step<=360&&360%step===0))throw Error('Sweep must divide 360 degrees and be at least 10 degrees');
  return Array.from({length:360/step},(_,n)=>{
    if(p.metro!==undefined&&!['lenin','krasny','sibirskaya','garina'].includes(p.metro))throw Error('Unknown metro station');
    if(p.metroDoors!==undefined&&(!p.metro||!['open','closed'].includes(p.metroDoors)))throw Error('Invalid survey doors');
    const heading=((pose.heading+n*step)%360+360)%360,view={...pose,heading,...(p.grounded?{grounded:1}:{}),...(p.metro?{metro:p.metro}:{}),...(p.metroDoors?{metroDoors:p.metroDoors}:{})};
    const url=new URL(base);for(const [k,v] of Object.entries({survey:1,...view}))url.searchParams.set(k,String(v));
    return {viewport,id:step===360?id:id+'-'+String(heading).padStart(3,'0'),pose:view,url:url.href,
      markers:p.markers||[],reference:n===0?p.reference:undefined,crop:p.crop};
  });
});
if(!views.length || new Set(views.map(x=>x.id)).size!==views.length)throw Error('Expected unique camera names');

function project(pose,world,width,height) {
  const a=pose.heading*Math.PI/180,b=pose.pitch*Math.PI/180;
  const dx=world[0]-pose.x,dy=world[1]-pose.height,dz=world[2]-pose.z;
  const across=dx*Math.cos(a)+dz*Math.sin(a),forward=dx*Math.sin(a)-dz*Math.cos(a);
  const up=dy*Math.cos(b)-forward*Math.sin(b),depth=dy*Math.sin(b)+forward*Math.cos(b);
  if(depth<.05)return null;
  const px=pose.span ? width/pose.span : width/(2*Math.tan(pose.hfov*Math.PI/360)*depth);
  return [width/2+across*px,height/2-up*px];
}
for(const v of views){
  v.marks=v.markers.map(m=>{
    if(!Array.isArray(m.world)||m.world.length!==3||!m.world.every(Number.isFinite))throw Error('Invalid marker in '+v.id);
    const pixel=project(v.pose,m.world,...v.viewport);
    return {label:m.label||'point',world:m.world,pixel,referencePixel:m.pixel,
      errorPx:pixel&&m.pixel ? Math.hypot(pixel[0]-m.pixel[0],pixel[1]-m.pixel[1]) : null};
  });
}
if(args['dry-run']){console.log(JSON.stringify({width,height,views},null,2));process.exit(0);}
require('./local-admission.cjs')('browser-smoke');
const localPlaywright=path.join(root,'local/qa/playwright/node_modules/playwright');
const { chromium }=require(process.env.PLAYWRIGHT_MODULE || (fs.existsSync(localPlaywright)?localPlaywright:'playwright'));
fs.mkdirSync(out,{recursive:true});
const safe=s=>String(s).replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
(async()=>{
  let server,browser;
  try {
  if(args.site){
    const site=fs.realpathSync(args.site);
    if(!fs.statSync(path.join(site,'index.html')).isFile())throw Error('Missing compiled game index');
    const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json',
      '.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.glb':'model/gltf-binary'};
    server=require('node:http').createServer((req,res)=>{
      let file;
      try{
        const pathname=decodeURIComponent(new URL(req.url,'http://localhost/').pathname);
        file=fs.realpathSync(path.resolve(site,'.'+(pathname==='/'?'/index.html':pathname)));
        if(!file.startsWith(site+path.sep)||!fs.statSync(file).isFile())throw Error('outside site');
      }catch{res.writeHead(404).end();return;}
      res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
      fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res);
    });
    await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok);});
    for(const v of views){const u=new URL(v.url);v.url='http://127.0.0.1:'+server.address().port+'/'+u.search;}
  }
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||undefined,
    args:['--disable-extensions','--no-first-run']});
    const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1});
    const page=await context.newPage(), errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    await page.goto(views[0].url);
    await page.waitForFunction(()=>document.documentElement.dataset.survey==='ready',null,{timeout:120000});
    for(const v of views){
      const [width,height]=v.viewport;
      await page.setViewportSize({width,height});
      v.render=await page.evaluate(p=>{
        document.querySelector('#survey-grid')?.remove();
        return window.nskSetSurveyPose(Object.fromEntries(Object.entries(p).map(([k,v])=>[k,String(v)])));
      },v.pose);
      const file=v.id+'.png';await page.screenshot({path:path.join(out,file)});
      await page.evaluate(({marks,w,h})=>{
        const overlay=document.createElement('canvas');overlay.id='survey-grid';overlay.width=w;overlay.height=h;
        overlay.style.cssText='display:block!important;position:fixed;inset:0;z-index:10000;pointer-events:none';
        document.body.appendChild(overlay);const ctx=overlay.getContext('2d');
        ctx.font='13px monospace';ctx.lineWidth=1;ctx.strokeStyle='rgba(255,255,255,.44)';
        ctx.beginPath();ctx.moveTo(w/2,0);ctx.lineTo(w/2,h);ctx.moveTo(0,h/2);ctx.lineTo(w,h/2);ctx.stroke();
        for(const m of marks){if(!m.pixel)continue;const [x,y]=m.pixel;
          ctx.strokeStyle='#52f4ca';ctx.strokeRect(x-4,y-4,8,8);ctx.fillStyle='#10201f';ctx.fillRect(x+6,y-15,ctx.measureText(m.label).width+8,19);
          ctx.fillStyle='#dbfff4';ctx.fillText(m.label,x+10,y);
          if(m.referencePixel){const [rx,ry]=m.referencePixel;ctx.strokeStyle='#ffbe66';ctx.strokeRect(rx-3,ry-3,6,6);
            ctx.beginPath();ctx.moveTo(rx,ry);ctx.lineTo(x,y);ctx.stroke();}
        }
      },{marks:v.marks,w:width,h:height});
      await page.screenshot({path:path.join(out,v.id+'-measure.png')});
      if(v.reference){
        const source=path.resolve(v.reference);if(!fs.existsSync(source))throw Error('Missing private reference: '+source);
        const data='data:image/'+(path.extname(source).slice(1).replace('jpg','jpeg'))+';base64,'+fs.readFileSync(source).toString('base64');
        // HTML stays private; preserve the complete reference and render the supplied crop separately.
        const compare=await context.newPage();await compare.setViewportSize({width:width*2,height});
        await compare.goto(pathToFileURL(path.join(out,v.id+'-measure.png')).href);
        await compare.setContent('<style>*{margin:0}body{display:flex;background:#181c1d}</style><canvas></canvas><canvas></canvas>');
        await compare.evaluate(async({data,crop,w,h,game})=>{
          const load=url=>new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=no;i.src=url;});
          const pics=await Promise.all([load(data),load(game)]);
          document.querySelectorAll('canvas').forEach((c,i)=>{c.width=w;c.height=h;
            const img=pics[i],rect=i===0&&crop?crop:[0,0,img.width,img.height];
            if(Math.abs(rect[2]/rect[3]-w/h)>.015)throw Error('Reference crop and viewport have different aspect ratios');
            c.getContext('2d').drawImage(img,...rect,0,0,w,h);});
        },{data,crop:v.crop,w:width,h:height,game:pathToFileURL(path.join(out,v.id+'-measure.png')).href});
        await compare.screenshot({path:path.join(out,v.id+'-pair.png')});await compare.close();
      }
    }
    if(errors.length)throw Error(errors.join('\n'));
    fs.writeFileSync(path.join(out,'poses.json'),JSON.stringify({width,height,views},null,2)+'\n');
    fs.writeFileSync(path.join(out,'index.html'),'<meta charset="utf-8"><title>Private game survey</title>'+
      views.map(v=>'<h2>'+safe(v.id)+'</h2><p>'+safe(JSON.stringify(v.pose))+'</p><img style="max-width:100%" src="'+safe(v.id)+(v.reference?'-pair.png':'-measure.png')+'">').join(''));
    console.log(out,views.length+' views');
  } finally{if(browser)await browser.close();if(server)server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
