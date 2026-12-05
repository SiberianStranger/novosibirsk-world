// Focused WebGL review of the production aircraft and live player rig.
// Run from the repository root after installing its normal dependencies.
const fs=require('node:fs'),cp=require('node:child_process'),http=require('node:http'),path=require('node:path');
const esbuild=require('esbuild');
const output=path.resolve(process.env.NSK_BROWSER_CAPTURES||'local/flight/mi2-webgl');
fs.mkdirSync(output,{recursive:true});
const js=esbuild.buildSync({entryPoints:['tools/lab/mi2-webgl.ts'],platform:'browser',format:'iife',
  bundle:true,write:false,define:{'import.meta.env.BASE_URL':'"/"'}}).outputFiles[0].contents;
const frames=new Set();
const server=http.createServer(async(req,res)=>{
  const url=req.url;
  if(url==='/')return res.end('<!DOCTYPE html><body><script src="/test.js"></script></body>');
  if(url==='/test.js')return res.end(js);
  if(req.method==='POST' && (/^\/frame\/[0-8]$/.test(url)||url==='/done')){
    const chunks=[];let size=0;
    for await(const c of req){
      if((size+=c.length)>4000000){res.writeHead(413);res.end();return stop(1);}
      chunks.push(c);
    }
    const data=Buffer.concat(chunks);
    if(url==='/done'){
      console.log(String(data));res.end();
      return stop(String(data).startsWith('FAILED')||frames.size!==9?1:0);
    }
    if(data.length<5000||data.readUInt32BE(0)!==0x89504e47){res.writeHead(400);res.end();return stop(1);}
    fs.writeFileSync(path.join(output,'mi2-'+url.slice(7)+'.png'),data);
    frames.add(url);return res.end('ok');
  }
  if(/^\/people\/mature\/(street-lod[012]\.glb|street-atlas\.jpg|locomotion\.json)$/.test(url))
    return fs.createReadStream('apps/web/public'+url).pipe(res);
  res.writeHead(404);res.end();
});
let child,stopCode;
function stop(code){
  if(stopCode!==undefined)return;
  stopCode=process.exitCode=code;
  server.close();child.kill();
  setTimeout(()=>process.exit(code),1500).unref();
}
server.listen(0,'127.0.0.1',()=>{
  const profile=path.resolve('local/flight/mi2-browser-'+process.pid);
  const exe=process.env.CHROME_BIN||(process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':'google-chrome');
  child=cp.spawn(exe,['--headless','--no-first-run','--disable-background-networking','--no-default-browser-check',
    '--user-data-dir='+profile,'--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
    'http://127.0.0.1:'+server.address().port+'/'],{windowsHide:true,stdio:'ignore'});
  console.log('Mi-2 review process',process.pid,'chrome',child.pid);
  child.on('error',e=>{console.error(e);stop(2);});
  child.on('exit',()=>{if(stopCode===undefined)stop(2);});
  setTimeout(()=>stop(3),45000).unref();
});
