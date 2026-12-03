const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {planes,projection} = require('../assets/rectify-northern-frontages.cjs');
const root=path.resolve(__dirname,'../..');
const out=path.resolve(process.argv[2]??path.join(root,'local/screenshots/frontage-planarity'));
fs.mkdirSync(out,{recursive:true});
const patches=process.argv.includes('--centre') ? require('../assets/check-centre-frontages.cjs').centrePatches() : planes.map(p=>{
  const f=projection(p.corners),[w,h]=p.size;
  const controls=p.checks.map(([axis,a,b])=>{
    const s=f.unit(...a),t=f.unit(...b),dx=(s[0]-t[0])*w,dy=(s[1]-t[1])*h;
    return {axis,source:[a,b],degrees:Math.atan(Math.abs(axis==='vertical'?dx/dy:dy/dx))*180/Math.PI};
  });
  for(const c of controls)assert.ok(c.degrees<1.5,p.id+': '+c.degrees.toFixed(2)+' degree residual');
  for(const [u,v] of [[0,0],[1,1],[.3,.8],[.57,.14]]){
    const q=f.unit(...f.source(u,v));assert.ok(Math.hypot(q[0]-u,q[1]-v)<1e-7);
  }
  const uv=p.id==='cooperative-door'?[48/256,6/440,208/256,238/440]:
    p.id==='cooperative-sign'?[0,366/440,1,430/440]:[0,0,1,1];
  return {id:p.id,file:p.asset,source:p.source,corners:p.corners,size:p.size,controls,uv,
    image:'data:image/jpeg;base64,'+fs.readFileSync(path.join(root,'apps/web/public/scenery',p.asset)).toString('base64')};
});
fs.writeFileSync(path.join(out,'controls.json'),JSON.stringify(patches.map(({image,...p})=>p),null,2));
if(process.argv.includes('--measure-only')){console.log(patches.map(p=>[p.id,p.controls.map(c=>c.degrees.toFixed(2))]));process.exit(0);}
const es=require('esbuild');
const script=es.buildSync({stdin:{contents:"import * as T from 'three'; window.T=T;",resolveDir:root},write:false,bundle:true,minify:true,format:'iife'}).outputFiles[0].text;
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||undefined,args:['--enable-unsafe-swiftshader']});
  try {
    const page=await browser.newPage({viewport:{width:1050,height:850},deviceScaleFactor:1});
    await page.setContent('<style>body{margin:20px;font:15px sans-serif;background:#eee;color:#222}section{display:grid;grid-template-columns:1fr 1fr;gap:16px}h2{font-size:16px;margin:12px 0 4px}img{display:block;max-width:100%;margin:auto}figure{margin:0;padding:6px;background:#ddd}h1{font-size:18px}p{margin:3px}</style><h1>Orthographic material check</h1><p>Left: actual game texture and UV region on a flat quad. Right: the same pixels under a square grid.</p>');
    await page.addScriptTag({content:script});
    await page.evaluate(async patches=>{
      const T=window.T,r=new T.WebGLRenderer({antialias:true,alpha:false,preserveDrawingBuffer:true});
      r.outputColorSpace=T.SRGBColorSpace;
      for(const p of patches){
        const ratio=p.size[0]/p.size[1],w=Math.round(Math.min(480,ratio*250)),h=Math.round(w/ratio);
        r.setSize(w,h,false);const scene=new T.Scene();
        const camera=new T.OrthographicCamera(-w/2,w/2,h/2,-h/2,.1,5);camera.position.z=1;
        const texture=await new T.TextureLoader().loadAsync(p.image);texture.colorSpace=T.SRGBColorSpace;
        const geom=new T.PlaneGeometry(w,h),attr=geom.getAttribute('uv'),[l,t,rr,b]=p.uv;
        for(let i=0;i<attr.count;i++)attr.setXY(i,l+attr.getX(i)*(rr-l),1-b+attr.getY(i)*(b-t));
        const material=new T.MeshBasicMaterial({map:texture});scene.add(new T.Mesh(geom,material));r.render(scene,camera);
        const header=document.createElement('h2');header.textContent=p.id+' · '+p.size.join(' × ')+' px';document.body.appendChild(header);
        const row=document.createElement('section');document.body.appendChild(row);
        for(const grid of [false,true]){
          const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');
          ctx.drawImage(r.domElement,0,0);
          if(grid){
            const step=Math.max(12,Math.min(32,Math.round(h/5)));
            for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step)if((x/step+y/step)%2===0){
              ctx.fillStyle='rgba(245,250,255,.18)';ctx.fillRect(x,y,step,step);
            }
            ctx.strokeStyle='rgba(17,131,173,.85)';ctx.lineWidth=1;ctx.beginPath();
            for(let x=0;x<w;x+=step){ctx.moveTo(x+.5,0);ctx.lineTo(x+.5,h);}
            for(let y=0;y<h;y+=step){ctx.moveTo(0,y+.5);ctx.lineTo(w,y+.5);}ctx.stroke();
          }
          const image=new Image();image.src=c.toDataURL();await image.decode();const figure=document.createElement('figure');figure.appendChild(image);row.appendChild(figure);
        }
        material.dispose();texture.dispose();geom.dispose();
      }
      r.dispose();
    },patches);
    await page.screenshot({path:path.join(out,'orthographic-grid.png'),fullPage:true});
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
