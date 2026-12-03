const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {shapes}=require('./centre-frontages.cjs');
const root=path.resolve(__dirname,'../..'),data=path.join(root,'apps/web/public/scenery/centre');
const regions={
 bank:[['v',[.21,.19,.43,.35]],['h',[.29,.37,.392,.47]]],
 'coop-square':[['v',[.32,.23,.45,.39]],['h',[.39,.38,.44,.46]]],
 'coop-avenue':[['v',[.4,.19,.53,.38]],['h',[.43,.22,.48,.32]]],
 'university-end':[['v',[.39,.31,.54,.72]],['h',[.15,.67,.38,.80]]],
 'university-front':[['v',[.06,.27,.216,.64]],['v',[.44,.28,.52,.76]],['v',[.84,.31,.95,.68]],['h',[.33,.70,.59,.79]]],
 'hall-side':[['v',[.26,.25,.45,.86]],['h',[.12,.14,.79,.25]]],
 'hall-front':[['v',[.29,.28,.41,.70]],['h',[.4,.1,.68,.2]]],
};
// Search over slopes rather than forcing the fitted edge to coincide with the axes.
function edge(gray,w,h,axis,r){
 const vertical=axis==='v',dim=vertical?[w,h]:[h,w],range=vertical?r:[r[1],r[0],r[3],r[2]];
 const [x0,y0,x1,y1]=range.map((v,i)=>Math.round(v*dim[i%2]));
 const read=(x,y)=>vertical?gray[y*w+x]:gray[x*w+y],mid=(y0+y1-1)/2;
 let best={score:-Infinity};
 for(let sample=-50;sample<=50;sample++){
   const slope=sample*.0026;
   for(let x=x0;x<x1;x++){
     let sum=0,n=0;
     for(let y=y0;y<y1;y++){
       const q=x+(y-mid)*slope,ix=Math.floor(q),f=q-ix;
       if(ix<1||ix+2>=dim[0])continue;
       sum+=.5*((read(ix+1,y)-read(ix-1,y))*(1-f)+(read(ix+2,y)-read(ix,y))*f);n++;
     }
     const score=Math.abs(sum/Math.max(1,n));if(score>best.score)best={score,slope,x};
   }
 }
 const start=[best.x+(y0-mid)*best.slope,y0],end=[best.x+(y1-1-mid)*best.slope,y1-1];
 return {axis,region:r,start:vertical?start:start.reverse(),end:vertical?end:end.reverse(),contrast:+best.score.toFixed(2),
   degrees:+(Math.atan(Math.abs(best.slope))*180/Math.PI).toFixed(3),span:y1-y0};
}
function centrePatches(){
 const files=Object.keys(shapes).filter(n=>n!=='telecom-observation').concat('telecom');
 return files.map(id=>{
   const spec=shapes[id]??{num:26,w:1024,h:416,quad:shapes['telecom-observation'].quad};
   const file=id+'.jpg',source=path.join(data,file),input=regions[id]??(id.startsWith('oriel-')?[['v',[.035,.18,.965,.40]],['v',[.035,.66,.965,.91]]]:[]);
   const controls=[];
   if(input.length){
     let gray;
     if(process.env.FACADE_JPEG_DECODER){
       const decoded=require(process.env.FACADE_JPEG_DECODER).decode(fs.readFileSync(source),{useTArray:true});
       if(decoded.width!==spec.w || decoded.height!==spec.h)throw Error('JPEG dimensions differ from recipe for '+id);
       gray=new Uint8Array(decoded.width*decoded.height);
       for(let i=0;i<gray.length;i++)gray[i]=Math.round(.299*decoded.data[4*i]+.587*decoded.data[4*i+1]+.114*decoded.data[4*i+2]);
     }else{
       const r=spawnSync('ffmpeg',['-v','error','-threads','1','-i',source,'-frames:v','1','-threads','1','-f','rawvideo','-pix_fmt','gray','pipe:1'],{maxBuffer:2*1024*1024});
       if(r.error||r.status!==0||r.stdout.length!==spec.w*spec.h)throw Error('Cannot decode '+id+': '+(r.error?.message??r.stderr.toString()));
       gray=r.stdout;
     }
     input.forEach(([axis,region])=>controls.push(edge(gray,spec.w,spec.h,axis,region)));
   }
   return {id,file,source:'Owner reference '+spec.num,corners:spec.quad,size:[spec.w,spec.h],controls,uv:[0,0,1,1],
     image:'data:image/jpeg;base64,'+fs.readFileSync(source).toString('base64')};
 });
}
module.exports={centrePatches};
if(require.main===module){
 const out=process.argv[2]??'local/qa/facades055/flat';fs.mkdirSync(out,{recursive:true});
 const report=centrePatches().map(({image,...r})=>r);
 fs.writeFileSync(path.join(out,'controls.json'),JSON.stringify(report,null,2));
 console.log(report.flatMap(p=>p.controls.map(c=>[p.id,c.contrast,c.degrees])));
}
