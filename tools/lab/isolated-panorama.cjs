#!/usr/bin/env node
'use strict';
// Isolated headless browser only. No CDP, OS input, shared profile, or system proxy changes.
require('./local-admission.cjs')('panorama');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = path.resolve(__dirname, '../../local/screenshots/panorama');
const args = process.argv.slice(2);
function arg(flag) { const i=args.indexOf(flag); if (i<0) return null; if(!args[i+1] || args[i+1].startsWith('--')) throw Error(`Missing value for ${flag}`); return args[i+1]; }
function pose(url) {
  const p=new URL(url).searchParams;
  const pair=k => { const x=p.get(k); if(!x) return null; const a=x.split(',').map(Number); return a.length===2 && a.every(Number.isFinite)?a:null; };
  const point=pair('panorama[point]'), direction=pair('panorama[direction]'), span=pair('panorama[span]');
  return {panoId:p.get('panorama[id]'), longitude:point?.[0]??null, latitude:point?.[1]??null, directionProviderDeg:direction, spanProviderDeg:span, eyeHeightM:null, rollDeg:null};
}
function publicUrl(text) {
  const u=new URL(text); if(u.protocol!=='https:' || u.username || u.password || !['yandex.ru','yandex.com','www.google.com','google.com'].includes(u.hostname) || !u.pathname.startsWith('/maps')) throw Error('Only ordinary public Yandex/Google Maps HTTPS URLs are accepted');
  for(const k of u.searchParams.keys()) if(/token|key|signature|auth|cookie/i.test(k)) throw Error('Credential-bearing URLs are not accepted');
  return u.href;
}
function totalBytes(dir) { if(!fs.existsSync(dir)) return 0; return fs.readdirSync(dir,{withFileTypes:true}).reduce((n,e)=>n+(e.isFile()?fs.statSync(path.join(dir,e.name)).size:0),0); }
(async()=>{
 let browser;
 try {
  const urlOpt=arg('--url'), frameOpt=arg('--frame');
  if(Boolean(urlOpt)===Boolean(frameOpt)) throw Error('Select exactly one of --url or --frame (1-based index)');
  let raw=urlOpt;
  if(frameOpt){ const n=Number(frameOpt); const list=JSON.parse(fs.readFileSync(path.join(base,'live-yandex-poses.json'),'utf8').replace(/^\uFEFF/,'')); if(!Number.isInteger(n)||n<1||n>list.frames.length) throw Error('Invalid frame index'); raw=list.frames[n-1].url; }
  const requested=publicUrl(raw);
  const drag=arg('--drag'); let move=null;
  if(drag){move=drag.split(',').map(Number); if(move.length!==4||!move.every(Number.isFinite)||move.some((v,i)=>v<0||v>=(i%2?720:1280))) throw Error('--drag requires x1,y1,x2,y2 inside 1280x720');}
  // Explicit image opt-in: retain only where applicable rights permit; never crop attribution.
  const save=args.includes('--save-image'); const budget=15*1024*1024;
  const output=path.join(base,'isolated'); fs.mkdirSync(output,{recursive:true});
  const proxyServer=process.env.PANORAMA_PROXY; const launch={headless:true,args:['--disable-gpu']};
  if(proxyServer) { const proxy=new URL(proxyServer); if(!['http:','https:','socks5:'].includes(proxy.protocol) || proxy.username || proxy.password || proxy.pathname!=='/' || proxy.search || proxy.hash) throw Error('Invalid proxy; supply an authorised proxy endpoint without credentials'); launch.proxy={server:proxyServer}; }
  const executable=process.env.PANORAMA_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'; launch.executablePath=executable;
  browser=await chromium.launch(launch); const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1}); const page=await context.newPage();
  let response=null, navigationError=null;
  try {response=await page.goto(requested,{waitUntil:'domcontentloaded',timeout:30000}); await page.waitForTimeout(10000);} catch(e){navigationError=e.name;}
  let body=(await page.locator('body').innerText({timeout:3000}).catch(()=>''));
  const httpStatus=response?.status()??null; let status='unverified';
  if(httpStatus===429 || /(^|\s)limited(\s|$)|too many requests/i.test(body)) status='rate_limited';
  else if(/captcha|verify you are human|подтвердите, что вы не робот/i.test(body)) status='captcha';
  else if(/no street view imagery available|здесь нет изображений просмотра улиц/i.test(body)) status='no_imagery';
  else if(navigationError || (httpStatus && httpStatus>=400)) status='navigation_error';
  // Never claim success from HTML: visible scene and attribution require human review.
  if(move && status==='unverified'){await page.mouse.move(move[0],move[1]); await page.mouse.down(); await page.mouse.move(move[2],move[3],{steps:12}); await page.mouse.up(); await page.waitForTimeout(3000);}
  let actual=null; try {actual=publicUrl(page.url());} catch {};
  let image=null; if(save && status==='unverified'){
   const buffer=await page.screenshot({type:'jpeg',quality:82,fullPage:false});
   if(totalBytes(output)+buffer.length>budget) throw Error('15 MiB isolated output budget exceeded');
   const name=`view-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.jpg`; fs.writeFileSync(path.join(output,name),buffer,{flag:'wx'});
   image={file:name,bytes:buffer.length,sha256:crypto.createHash('sha256').update(buffer).digest('hex'),format:'JPEG quality 82',viewport:[1280,720],crop:null,rights:'Local reference only when permitted; verify retention rights. Attribution must remain visible.'};
  }
  const result={time:new Date().toISOString(),status,httpStatus,navigationError,requestedUrl:requested,actualUrl:actual,requestedPose:pose(requested),actualPose:actual?pose(actual):null,drag:move,image,note:'Unverified means manual visual inspection is required; URL parameters are not proof of displayed pose.'};
  const record=JSON.stringify(result); if(totalBytes(output)+Buffer.byteLength(record)+1>budget) throw Error('15 MiB isolated output budget exceeded'); fs.appendFileSync(path.join(output,'results.jsonl'),record+'\n'); console.log(record);
  if(status==='rate_limited') console.error('Rate limited: stop; do not retry automatically.');
 } catch(e){console.error(`Error: ${e.message.replace(/https?:\/\/\S+/g,'[redacted]')}`); process.exitCode=1;} finally{if(browser) await browser.close();}
})();
