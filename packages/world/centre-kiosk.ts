export const podorozhnikKiosk={x:-103.10,z:-223.07,yaw:-.342};
export function touchesPodorozhnik(x:number,z:number,r:number){
  const dx=x-podorozhnikKiosk.x,dz=z-podorozhnikKiosk.z;
  if(Math.abs(dx)>3.1+r||Math.abs(dz)>3.1+r)return false;
  const c=Math.cos(podorozhnikKiosk.yaw),s=Math.sin(podorozhnikKiosk.yaw);
  const u=c*dx-s*dz,v=s*dx+c*dz;
  return Math.abs(u)<1.99+r && Math.abs(v)<1.38+r && u+v<2.48+r*Math.SQRT2;
}
// Retain object identity across street-furniture updates; the rigid world diffs collider objects.
const widthSlices=[[-1.99,1.10,1.38],[1.10,1.32,1.28],[1.32,1.54,1.08],[1.54,1.76,.88],[1.76,1.99,.67]];
export const kioskCollisionBoxes=widthSlices.map(([a,b,front])=>{
  const u=(a+b)/2,v=(front-1.38)/2,c=Math.cos(podorozhnikKiosk.yaw),s=Math.sin(podorozhnikKiosk.yaw);
  return {x:podorozhnikKiosk.x+c*u+s*v,z:podorozhnikKiosk.z-s*u+c*v,width:b-a,depth:front+1.38,
    bottom:.03,top:3.04,yaw:podorozhnikKiosk.yaw};
});
