const {spawnSync}=require('node:child_process');
const path=require('node:path');
// Rectified owner view 26 defines these silhouette coordinates on the north street wall.
// The pier hidden by the foreground pole repeats the pitch between its two visible neighbours.
const width=1024,height=416, rgb=Buffer.alloc(width*height*3);
const white=(x,y)=>
  (x>=4&&x<130&&y>=69&&y<141)||(x>=80&&x<130&&y>=69&&y<308)||
  (x>=182&&x<345&&y>=68&&y<266)||(x>=646&&x<819&&y>=70&&y<269)||
  (x>=405&&x<580&&y>=68&&y<87)||(x>=405&&x<425&&y>=68&&y<310)||(x>=560&&x<580&&y>=68&&y<311)||
  (x>=445&&x<540&&y>=131&&y<149)||(x>=445&&x<465&&y>=131&&y<309)||(x>=521&&x<541&&y>=131&&y<309)||
  (x>=884&&x<1024&&y>=72&&y<148)||(x>=884&&x<937&&y>=72&&y<310);
const windowX=[29,65,104,204,242,279,318,665,703,741,782,910,947,985];
for(let y=0;y<height;y++)for(let x=0;x<width;x++){
 const col=Math.floor(x/19.75),row=Math.floor(y/19.6),seam=(x%19.75<1.1||y%19.6<.90);
 const variation=((col*7+row*3)%9)-4,reflection=9*Math.sin(x*.026+y*.013);
 let c;
 if(y<20||y>376)c=[37,66,103];
 else if(y>310)c=(x%44<2||y<319)?[44,62,74]:[62+reflection,91+reflection,113+reflection];
 else if(white(x,y)){
   const w=windowX.some(c=>Math.abs(c-x)<10.7)&&[105,168,229,288].some(c=>Math.abs(c-y)<21.7);
   c=w?[68+reflection,96+reflection,120+reflection]:[158+variation,170+variation,182+variation];
   if(w && (windowX.some(c=>Math.abs(c-x)<.9)||[106,169,230,289].some(c=>Math.abs(c-y)<.8)))c=[60,78,91];
 }else{
   const lit=(row%3!==0 && col%3!==0) || y<68&&x%38<14;
   c=lit?[76+reflection+variation,107+reflection+variation,135+reflection+variation]:[45+variation,77+variation,116+variation];
 }
 for(let k=0;k<3;k++)rgb[(y*width+x)*3+k]=Math.round(c[k]*(seam?.91:1));
}
const out=path.join(process.argv[2]??'apps/web/public/scenery/centre','telecom.jpg');
const r=spawnSync('ffmpeg',['-v','error','-y','-threads','1','-f','rawvideo','-pix_fmt','rgb24','-s','1024x416','-i','pipe:0','-frames:v','1','-q:v','2',out],{input:rgb});
if(r.status!==0)throw Error(r.stderr.toString());
