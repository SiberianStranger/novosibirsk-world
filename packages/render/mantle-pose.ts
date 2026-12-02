import * as T from 'three';
import { mantleDuration, phase, type Mantle } from '../simulation/mantle-motion';

export function createMantlePose(model:T.Object3D) {
  const pelvis=model.getObjectByName('Hip')!, spine=model.getObjectByName('Spine01')!;
  const chains = (['L','R'] as const).flatMap((side,i) =>
    [[side+'_Upperarm',side+'_Forearm',side+'_Hand'],[side+'_Thigh',side+'_Calf',side+'_Foot']].map(
      ([a,b,c],kind) => ({a:model.getObjectByName(a)!,b:model.getObjectByName(b)!,c:model.getObjectByName(c)!,
        sign:i ? -1:1, leg:kind===1})));
  const bones=[spine,...chains.flatMap(c=>[c.a,c.b,c.c])];
  const baseline=bones.map(()=>new T.Quaternion()), pelvisHome=new T.Vector3();
  let active=false;
  function aim(bone:T.Object3D, tip:T.Object3D, target:T.Vector3) {
    const pivot=bone.getWorldPosition(new T.Vector3());
    const current=tip.getWorldPosition(new T.Vector3()).sub(pivot).normalize();
    const desired=target.clone().sub(pivot).normalize();
    const corrected=new T.Quaternion().setFromUnitVectors(current,desired).multiply(bone.getWorldQuaternion(new T.Quaternion()));
    bone.quaternion.copy(bone.parent!.getWorldQuaternion(new T.Quaternion()).invert().multiply(corrected));
  }
  function solve(a:T.Object3D,b:T.Object3D,c:T.Object3D,goal:T.Vector3,pole:T.Vector3,weight:number) {
    if (weight<=0)return;
    const start=a.getWorldPosition(new T.Vector3()), mid=b.getWorldPosition(new T.Vector3()),end=c.getWorldPosition(new T.Vector3());
    const l1=start.distanceTo(mid),l2=mid.distanceTo(end);
    const target=end.clone().lerp(goal,weight), axis=target.clone().sub(start);
    const length=T.MathUtils.clamp(axis.length(),Math.abs(l1-l2)+.001,l1+l2-.001);
    axis.normalize();
    const bend=pole.addScaledVector(axis,-pole.dot(axis)).normalize();
    const along=(length*length+l1*l1-l2*l2)/(2*length);
    const joint=start.clone().addScaledVector(axis,along).addScaledVector(bend,Math.sqrt(Math.max(0,l1*l1-along*along)));
    aim(a,b,joint);
    aim(b,c,start.addScaledVector(axis,length));
  }
  return {
    reset() {
      if (!active)return;
      bones.forEach((bone,i)=>bone.quaternion.copy(baseline[i]));
      pelvis.position.copy(pelvisHome);active=false;
    },
    apply(m:Mantle) {
      if (!pelvis || !spine || chains.some(c=>!c.a||!c.b||!c.c))return;
      bones.forEach((bone,i)=>baseline[i].copy(bone.quaternion));
      pelvisHome.copy(pelvis.position); active=true;
      const soleRotations=chains.map(c=>c.c.getWorldQuaternion(new T.Quaternion()));
      const t=m.time/mantleDuration, forward=new T.Vector3().copy(m.inward),side=new T.Vector3(forward.z,0,-forward.x);
      const load=phase(t,.10,.51)*(1-phase(t,.76,1));
      const hip=pelvis.getWorldPosition(new T.Vector3()).addScaledVector(forward,.13*load);
      hip.y-=.64*load;
      pelvis.position.copy(pelvis.parent!.worldToLocal(hip));
      const torsoQ=spine.getWorldQuaternion(new T.Quaternion());
      torsoQ.premultiply(new T.Quaternion().setFromAxisAngle(side,.86*load));
      spine.quaternion.copy(spine.parent!.getWorldQuaternion(new T.Quaternion()).invert().multiply(torsoQ));
      // Lower the common hip only as far as the rig's arm lengths require to keep
      // the palms planted. Pelvis and Waist are siblings in this GLB.
      let reachDrop=0;
      for (const chain of chains.filter(c=>!c.leg)) {
        const shoulder=chain.a.getWorldPosition(new T.Vector3()), elbow=chain.b.getWorldPosition(new T.Vector3());
        const arm=shoulder.distanceTo(elbow)+elbow.distanceTo(chain.c.getWorldPosition(new T.Vector3()))-.008;
        const palm=new T.Vector3().copy(m.edge).addScaledVector(side,chain.sign*.205);
        const lateral=Math.hypot(palm.x-shoulder.x,palm.z-shoulder.z);
        const reachY=Math.sqrt(Math.max(.02,arm*arm-lateral*lateral));
        const weight=phase(t,0,.12)*(1-phase(t,.67,.85));
        reachDrop=Math.max(reachDrop,(shoulder.y-palm.y-.025-reachY)*weight);
      }
      if (reachDrop>0) {
        pelvis.getWorldPosition(hip); hip.y-=Math.min(.26,reachDrop);
        pelvis.position.copy(pelvis.parent!.worldToLocal(hip));
      }
      for(const [i,{a,b,c,sign,leg}] of chains.entries()) {
        if(!leg) {
          const hold=phase(t,0,.12)*(1-phase(t,sign>0?.62:.69,sign>0?.78:.86));
          const palm=new T.Vector3().copy(m.edge).addScaledVector(side,sign*.205);
          palm.y+=.025;
          solve(a,b,c,palm,side.clone().multiplyScalar(sign).addScaledVector(forward,-.42),hold);
        } else {
          const lead=sign>0;
          const lift=phase(t,lead?.22:.55,lead?.57:.83),transfer=phase(t,.7,.96);
          const from=new T.Vector3().copy(m.start).addScaledVector(side,sign*.105);
          const to=new T.Vector3().copy(m.edge).addScaledVector(forward,lead?.27:.14).addScaledVector(side,sign*.105);
          const foot=from.lerp(to,lift).lerp(new T.Vector3().copy(m.landing).addScaledVector(side,sign*.105),transfer);
          foot.y+=.085+.14*Math.sin(lift*Math.PI);
          solve(a,b,c,foot,forward.clone().addScaledVector(side,sign*.20),phase(t,0,.12)*(1-phase(t,.9,1)));
          // A planted foot keeps its sole level as the knee and hip extend above it.
          const sole=c.parent!.getWorldQuaternion(new T.Quaternion()).invert().multiply(soleRotations[i]);
          c.quaternion.slerp(sole,phase(t,lead?.43:.70,lead?.57:.84));
        }
      }
    },
  };
}
