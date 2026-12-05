/** Headless Chrome writes per-view evidence locally. The server is restricted to the four test inputs. */
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, mkdtemp } from 'node:fs/promises';
import { resolve } from 'node:path';
import { once } from 'node:events';
const output = resolve(process.env.NSK_BROWSER_CAPTURES || 'local/qa/vehicle-views');
await mkdir(output,{recursive:true});
const profile = await mkdtemp(resolve(output,'../vaz-chrome-'));
const script = (await build({entryPoints:['tools/lab/vaz-inspection.ts'],write:false,bundle:true,
  format:'esm',target:'es2022',define:{'import.meta.env.BASE_URL':'"/"'}})).outputFiles[0].contents;
const allowed = ['/people/civilian.glb',...['2101','2114','21099'].map(id=>'/scenery/cars/vaz-'+id+'.glb')];
const done = Promise.withResolvers();
let saved=0;
const server=createServer(async (req,res)=>{
  try {
    const url=req.url;
    if(url==='/') return res.writeHead(200,{'content-type':'text/html'}).end(
      '<!doctype html><script type=module>import("/inspect.js").catch(e=>fetch("/error",{method:"POST",body:String(e.stack||e)}))</script>');
    if(url==='/inspect.js') return res.writeHead(200,{'content-type':'text/javascript'}).end(script);
    if(allowed.includes(url)) return res.writeHead(200,{'content-type':'model/gltf-binary'}).end(
      await readFile('apps/web/public'+url));
    if(req.method==='POST'&&(url==='/error'||/^\/save\/(?:[a-z0-9-]+\.png|frames\.json)$/.test(url))){
      const chunks=[];for await (const chunk of req) chunks.push(chunk);
      const data=Buffer.concat(chunks);
      if(url==='/error') throw Error(data.toString());
      if(url.endsWith('.png')){
        if(data.length<1400) throw Error('Empty frame '+url);
        saved++;
      }
      await writeFile(resolve(output,url.slice(6)),data);
      res.end('ok');
      if(url.endsWith('.json')){
        const log=JSON.parse(data);
        if(log.length!==180||saved!==18) throw Error('Incomplete camera sweep');
        done.resolve({frames:log.length,sheets:saved});
      }
      return;
    }
    res.writeHead(404).end();
  } catch(e) {done.reject(e);res.end();}
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const browser=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--no-first-run','--no-default-browser-check',
  '--disable-background-networking','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader',
  '--enable-unsafe-swiftshader','--user-data-dir='+profile,'http://127.0.0.1:'+server.address().port+'/'],{stdio:'ignore'});
browser.on('error',done.reject);browser.on('exit',code=>done.reject(Error('Chrome exited '+code)));
const timeout=setTimeout(()=>done.reject(Error('Sweep timed out')),180000);
try {console.log(await done.promise);} finally {clearTimeout(timeout);browser.kill();server.close();}
