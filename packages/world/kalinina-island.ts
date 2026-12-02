export const kalininaIsland = {x:-567.84,z:-3364.23,outer:25,platform:12.5,height:4,baseRadius:7.3};
export function kalininaMoundHeight(x:number,z:number) {
  const d=Math.hypot(x-kalininaIsland.x,z-kalininaIsland.z);
  if(d>=kalininaIsland.outer)return 0;
  return kalininaIsland.height*Math.min(1,(kalininaIsland.outer-d)/(kalininaIsland.outer-kalininaIsland.platform));
}
