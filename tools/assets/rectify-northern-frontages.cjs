const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

// Four coplanar source-pixel intersections, clockwise from the top left.
// Interior checks are independent of the fitted quadrilateral.
const planes = [
  {id:'cooperative-window',source:'cooperative.jpg',asset:'coop-tall-light.jpg',size:[192,288],
    corners:[[2061,966],[2205,998],[2220,1275],[2079,1254]],
    checks:[['horizontal',[2074,1136],[2210,1158]],['vertical',[2094,979],[2109,1253]]]},
  {id:'cooperative-door',source:'cooperative.jpg',asset:'coop-pharmacy-door.jpg',size:[160,232],
    corners:[[1890,2007],[1986,2003],[1993,2142],[1896,2148]],
    checks:[['vertical',[1952,2011],[1959,2137]]]},
  {id:'cooperative-sign',source:'cooperative.jpg',asset:'coop-pharmacy-door.jpg',size:[256,64],
    corners:[[1833,1684],[1981,1690],[1984,1729],[1836,1724]],
    checks:[['vertical',[1867,1690],[1869,1720]],['horizontal',[1868,1689],[1917,1691]]]},
  {id:'book-west',source:'book.jpg',asset:'kalinina-book-west.jpg',size:[768,64],
    corners:[[958,769],[1727,880],[1726,979],[956,876]],
    checks:[['vertical',[1155,807],[1153,888]],['vertical',[1361,836],[1360,915]]]},
  {id:'book-east',source:'book.jpg',asset:'kalinina-book-east.jpg',size:[768,64],
    corners:[[1935,882],[2732,790],[2732,891],[1935,983]],
    checks:[['vertical',[2165,860],[2165,943]],['vertical',[2443,825],[2444,906]]]},
  {id:'cafe-fascia',source:'kalinin.jpg',asset:'kalinina-cafe-sign.jpg',size:[856,96],
    corners:[[1661,592],[3073,991],[3075,1211],[1668,969]],
    checks:[['vertical',[2031,711],[2035,995]],['vertical',[2560,862],[2563,1102]]]},
  {id:'cafe-timber',source:'kalinin.jpg',asset:'kalinina-cafe-slats.jpg',size:[40,176],
    corners:[[833,970],[940,982],[949,1555],[840,1570]],
    checks:[['vertical',[870,980],[876,1560]],['vertical',[905,986],[912,1553]]]},
];
function projection(c) {
  const [a,b,d,e]=c, x=b[0]-d[0],y=b[1]-d[1],xx=e[0]-d[0],yy=e[1]-d[1];
  const rx=a[0]-b[0]+d[0]-e[0],ry=a[1]-b[1]+d[1]-e[1],det=x*yy-xx*y;
  const g=(rx*yy-xx*ry)/det,h=(x*ry-rx*y)/det;
  const A=b[0]-a[0]+g*b[0],B=e[0]-a[0]+h*e[0],D=b[1]-a[1]+g*b[1],E=e[1]-a[1]+h*e[1];
  return {
    source(u,v) {const z=1+g*u+h*v;return [(A*u+B*v+a[0])/z,(D*u+E*v+a[1])/z];},
    unit(x,y) {const aa=A-x*g,bb=B-x*h,dd=D-y*g,ee=E-y*h,det=aa*ee-bb*dd;
      return [((x-a[0])*ee-bb*(y-a[1]))/det,(aa*(y-a[1])-dd*(x-a[0]))/det];},
  };
}
function ff(args,input) {
  const r=spawnSync('ffmpeg',['-v','error','-threads','1',...args],{input,maxBuffer:24*1024*1024});
  if(r.error)throw r.error;
  if(r.status!==0)throw Error(r.stderr.toString());
  return r.stdout;
}
function rectify(p,sourceDir) {
  const [w,h]=p.size, x0=Math.floor(Math.min(...p.corners.map(v=>v[0]))/2)*2-2,y0=Math.floor(Math.min(...p.corners.map(v=>v[1]))/2)*2-2;
  const width=Math.ceil((Math.max(...p.corners.map(v=>v[0]))-x0+3)/2)*2,height=Math.ceil((Math.max(...p.corners.map(v=>v[1]))-y0+3)/2)*2;
  const src=ff(['-i',path.join(sourceDir,p.source),'-vf',`crop=${width}:${height}:${x0}:${y0}`,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
  if(src.length!==width*height*3)throw Error('Unexpected decoded plane '+p.id);
  const out=Buffer.alloc(w*h*3),matrix=projection(p.corners);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const [sx,sy]=matrix.source((x+.5)/w,(y+.5)/h);
    const ix=Math.floor(sx)-x0,iy=Math.floor(sy)-y0,fx=sx-Math.floor(sx),fy=sy-Math.floor(sy);
    for(let k=0;k<3;k++){
      const at=(dx,dy)=>src[3*((iy+dy)*width+ix+dx)+k];
      out[3*(y*w+x)+k]=Math.round((1-fy)*((1-fx)*at(0,0)+fx*at(1,0))+fy*((1-fx)*at(0,1)+fx*at(1,1)));
    }
  }
  return out;
}
function encode(file,w,h,buf) {
  ff(['-y','-f','rawvideo','-pix_fmt','rgb24','-s',w+'x'+h,'-i','pipe:0','-frames:v','1','-q:v','2','-pix_fmt','yuvj444p',file],buf);
}
function bake(sourceDir,dest) {
  const current=new Map();
  for(const p of planes){
    const bytes=rectify(p,sourceDir);current.set(p.id,bytes);
    if(!p.id.startsWith('cooperative-door')&&!p.id.startsWith('cooperative-sign'))encode(path.join(dest,p.asset),...p.size,bytes);
  }
  // Guard bands around independent atlas regions avoid linear filtering across the door and sign.
  const atlas=Buffer.alloc(256*440*3);
  for(let y=0;y<440;y++)for(let x=0;x<256;x++){
    const door=y<356,id=door?'cooperative-door':'cooperative-sign',width=door?160:256;
    const sx=door?Math.min(159,Math.max(0,x-48)):x,sy=door?Math.min(231,Math.max(0,y-6)):Math.min(63,Math.max(0,y-366));
    current.get(id).copy(atlas,(y*256+x)*3,(sy*width+sx)*3,(sy*width+sx+1)*3);
  }
  encode(path.join(dest,'coop-pharmacy-door.jpg'),256,440,atlas);
}
module.exports={planes,projection,bake};
if(require.main===module){if(process.argv.length!==4)throw Error('Expected original image directory and texture directory');bake(process.argv[2],process.argv[3]);}
