const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const {projection}=require('./rectify-northern-frontages.cjs');
// TL, TR, BR, BL in full-resolution owner-prepared input pixels. Each row is one material plane.
const rows=[
  ['bank',2,896,336,[[3,7],[1674,5],[1672,632],[4,634]],1.01],
  ['bank-return',19,208,246,[[694,164],[806,183],[806,314],[694,302]],1.05],
  ['kiosk-menu',25,136,84,[[332,228],[432,237],[430,291],[325,287]],1.0],
  ['coop-square',4,896,366,[[29,30],[1555,32],[1559,658],[28,660]],.98],
  ['coop-avenue',17,1152,355,[[18,36],[1771,36],[1772,583],[18,583]],1.02],
  ['university-end',7,576,450,[[63,23],[1119,23],[1135,854],[48,855]],1.02],
  ['university-front',12,1024,522,[[35,23],[1348,22],[1344,695],[33,696]],1.025],
  ['hall-side',37,576,443,[[52,15],[1143,14],[1155,862],[52,859]],1.06],
  ['hall-front',40,1024,448,[[38,87],[1425,87],[1421,688],[37,688]],1.0],
  ['oriel-s-front',4,100,225,[[243,156],[307,155],[307,436],[244,436]],1.0],
  ['oriel-s-left',4,64,213,[[204,156],[228,157],[228,438],[205,436]],1.0],
  ['oriel-s-right',4,64,213,[[328,156],[356,156],[355,435],[329,435]],1.0],
  ['oriel-a-front',17,102,226,[[392,130],[423,130],[423,408],[392,408]],1.05],
  ['oriel-a-left',17,64,218,[[362,139],[388,136],[389,400],[364,400]],1.06],
  ['oriel-a-centre-right',17,72,224,[[430,131],[454,132],[456,408],[430,408]],1.05],
  ['oriel-a-right',17,64,218,[[461,137],[471,141],[471,406],[461,405]],1.06],
  ['arcade-sign',29,640,54,[[471,119],[941,112],[941,153],[471,157]],1.0],
  ['arcade-kitchen',30,600,55,[[226,39],[628,23],[628,58],[226,74]],1.0],
  ['kiosk-roundel',23,120,124,[[386,45],[501,43],[504,152],[386,157]],1.0],
  ['telecom-observation',26,1024,416,[[634,62],[1725,148],[1774,564],[556,544]],1.0],
];
const shapes=Object.fromEntries(rows.map(([name,num,w,h,quad,gain])=>[name,{num,w,h,quad,gain}]));
function ff(args,input){
 const r=spawnSync('ffmpeg',['-v','error','-y','-threads','1',...args],{input,maxBuffer:44*1024*1024});
 if(r.error)throw r.error;if(r.status!==0)throw Error(r.stderr.toString());return r.stdout;
}
function harmonizeMasonry(rgb,w,h,name) {
 if(!['bank','coop-square','coop-avenue','university-end','university-front','hall-side','hall-front'].includes(name))return;
 const groups=Array.from({length:18},()=>[]), bank=name==='bank';
 for(let y=Math.round(h*.08);y<h*.85;y+=3)for(let x=2;x<w-2;x+=3){
   const id=3*(y*w+x),r=rgb[id],g=rgb[id+1],b=rgb[id+2],lo=Math.min(r,g,b),hi=Math.max(r,g,b);
   if(bank ? !(r>g*1.25 && r>b*1.28 && r<210 && r>70) : !(lo>80 && hi<218 && hi-lo<36))continue;
   groups[Math.min(2,Math.floor(3*y/h))*6+Math.min(5,Math.floor(6*x/w))].push([r,g,b]);
 }
 const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
 const samples=groups.map((g,i)=>g.length<12?null:{x:(i%6+.5)/6-.5,y:(Math.floor(i/6)+.5)/3-.5,
   rgb:[0,1,2].map(k=>median(g.map(c=>c[k])))}).filter(Boolean);
 if(samples.length<8)return;
 const channelMedian=[0,1,2].map(k=>median(samples.map(p=>p.rgb[k])));
 const target=name.startsWith('coop')?[149,148,143]:name.startsWith('hall')?[158,156,148]:[150,146,135];
 const balance=channelMedian.map((m,k)=>bank?1:Math.max(.94,Math.min(1.06,target[k]/m)));
 const light=p=>.25*p.rgb[0]+.55*p.rgb[1]+.20*p.rgb[2],reference=median(samples.map(light));
 const slope=axis=>{
   const avg=samples.reduce((n,p)=>n+p[axis],0)/samples.length;
   return samples.reduce((n,p)=>n+(p[axis]-avg)*(light(p)-reference),0)/
     Math.max(.1,samples.reduce((n,p)=>n+(p[axis]-avg)**2,0));
 };
 const sx=slope('x'),sy=slope('y');
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const correction=Math.max(.92,Math.min(1.08,reference/(reference+.65*(sx*(x/w-.5)+sy*(y/h-.5)))));
   for(let k=0;k<3;k++){const i=(y*w+x)*3+k;rgb[i]=Math.min(255,Math.round(rgb[i]*balance[k]*correction));}
 }
}
function universityPlanes(name){return name==='university-front'?[
     {a:0,b:.218,project:projection([[40,25],[317,26],[320,694],[36,696]])},
     {a:.218,b:.779,project:projection([[331,24],[1051,23],[1050,689],[334,693]])},
     {a:.779,b:1,project:projection([[1066,24],[1346,26],[1342,692],[1063,690]])},
   ]:null;}
function rebuildNarrowSash(out,w,h,name){
 // The original oblique side lights are 10–30 pixels wide. Keep their specific glass,
 // excluding shared stone reveals and independently sloping edges of the next storey.
 if(!/^oriel-[as]-(left|right)$/.test(name))return;
 const old=Buffer.from(out), avenue=name.startsWith('oriel-a');
 const apertures=avenue?[[.025,.135,.035,.105],[.188,.485,.22,.35],[.640,.976,.68,.80]]:
   [[.027,.395,.04,.19],[.555,.976,.64,.77]];
 const stone=avenue?[157,160,159]:[169,165,151];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const u=(x+.5)/w,v=(y+.5)/h,opening=apertures.find(a=>v>=a[0]&&v<=a[1]);
   const dst=3*(y*w+x);
   if(!opening || u<.09||u>.92){
     const shade=1+.018*Math.sin(.21*x+.02*y);
     for(let k=0;k<3;k++)out[dst+k]=stone[k]*shade;
     continue;
   }
   const [top,bottom,sourceTop,sourceBottom]=opening;
   const fx=(u-.09)/.83,fy=(v-top)/(bottom-top);
   const sx=Math.min(w-1,Math.floor((.25+.50*fx)*w)),sy=Math.min(h-1,Math.floor((sourceTop+(sourceBottom-sourceTop)*fy)*h));
   for(let k=0;k<3;k++)out[dst+k]=old[3*(sy*w+sx)+k];
   if((v-top)*h<1.2||(bottom-v)*h<1.1||Math.abs(fy-.64)<.013)
     for(let k=0;k<3;k++)out[dst+k]=stone[k]*.83;
 }
}
function bake(manifest,destination,privateDir){
 const records=JSON.parse(fs.readFileSync(manifest,'utf8').replace(/^\uFEFF/,'')).records;
 fs.mkdirSync(destination,{recursive:true});fs.mkdirSync(privateDir,{recursive:true});
 for(const [name,{num,w,h,quad,gain}] of Object.entries(shapes)){
   const rec=records.find(r=>r.number===num),file=rec.copy;
   const hash=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
   if(hash!==rec.sha256)throw Error('Original checksum mismatch '+num);
   const x0=Math.max(0,2*Math.floor(Math.min(...quad.map(p=>p[0]))/2)-2),y0=Math.max(0,2*Math.floor(Math.min(...quad.map(p=>p[1]))/2)-2);
   const sw=2*Math.ceil((Math.max(...quad.map(p=>p[0]))-x0+2)/2),sh=2*Math.ceil((Math.max(...quad.map(p=>p[1]))-y0+2)/2);
   const raw=ff(['-i',file,'-vf',`crop=${sw}:${sh}:${x0}:${y0}`,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
   const p=projection(quad),out=Buffer.alloc(w*h*3);
   // The avenue photograph includes two projecting wings and a recessed middle.
   // Rectify them independently to the three corresponding OSM wall runs.
   const pieces=universityPlanes(name);
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const u=(x+.5)/w,v=(y+.5)/h,piece=pieces?.find(section=>u>=section.a&&u<section.b);
      const [px,py]=piece?piece.project.source((u-piece.a)/(piece.b-piece.a),v):p.source(u,v);
      const sx=px-x0,sy=py-y0,ix=Math.floor(sx),iy=Math.floor(sy),fx=sx-ix,fy=sy-iy;
      for(let k=0;k<3;k++){
        const at=(a,b)=>raw[3*((iy+b)*sw+ix+a)+k];
        const v=(1-fy)*((1-fx)*at(0,0)+fx*at(1,0))+fy*((1-fx)*at(0,1)+fx*at(1,1));
        out[3*(y*w+x)+k]=Math.min(255,Math.round(v*gain));
      }
   }
   harmonizeMasonry(out,w,h,name);
   rebuildNarrowSash(out,w,h,name);
   const dest=name==='telecom-observation'?privateDir:destination;
   ff(['-f','rawvideo','-pix_fmt','rgb24','-s',w+'x'+h,'-i','pipe:0','-frames:v','1','-q:v','3',path.join(dest,name+'.jpg')],out);
 }
}
module.exports={shapes,bake,universityPlanes};
if(require.main===module)bake(...process.argv.slice(2));
