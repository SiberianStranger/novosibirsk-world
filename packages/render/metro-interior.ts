import * as T from 'three';
import { stationFloor, stationOpen, type PassengerNetwork, type PassengerPresentation } from '../simulation/passenger';
import { metroCabinPoint, metroCabinRotation, metroDepartureRun, metroLayout as L, metroTrackSide, metroTrackZ, metroPlatformPhase, type MetroTrackSide } from '../world/metro-layout';
import { createMetroStation } from './metro-station';
import { createMetroTrain } from './metro-train';
import { finish, MetroMesh } from './metro-mesh';
import { seatedCameraDepth, type SeatedPose } from '../simulation/seating';
import type { PersonFrame } from '../simulation/people';
import { passengerCamera, type PassengerOrbit } from './passenger-camera';

export function createMetroInterior(network:PassengerNetwork) {
  const root=new T.Group();root.name='Public underground passenger scene';
  const halls=new Map<number,T.Group>();
  let consist:ReturnType<typeof createMetroTrain>|null=null,tunnel:T.Group|null=null;
  let visibleOrigin: 0 | 1 | undefined, visibleRun: number | undefined;
  let lastRidden: {origin:0|1; run:number} | undefined;
  const railFloor=stationFloor(L.hallStart+.5);

  function showHall(index:0|1,offset:number,side:MetroTrackSide=1,seconds=0,departure?:{track:MetroTrackSide;at:number}) {
    let hall=halls.get(index);
    if(!hall){const stop=network.metro.stops[index];hall=createMetroStation(index,stop.label,stop.portals);halls.set(index,hall);root.add(hall);}
    hall.visible=true;
    hall.rotation.y=side===1?0:Math.PI;
    hall.position.z=metroTrackZ(0,side)+offset;
    hall.userData.updateClock(seconds,network.metro.headway,network.metro.dwell,departure);
  }
  function passingTunnel(){
    if(tunnel)return tunnel;
    const m=new MetroMesh(), concrete=finish(0x31363a,.19),dark=finish(0x22282c,.16),glow=finish(0xe5d8a6,.74);
    m.box(dark,L.trackX,3.45,L.firstCarZ+30,3.62,.22,160);
    m.box(concrete,L.trackX,-1.42,L.firstCarZ+30,3.62,.14,160);
    for(const side of [-1,1]){
      const x=L.trackX+side*1.76;
      m.box(dark,x,1.65,L.firstCarZ+30,.11,4.8,160);
      for(let z=-46;z<135;z+=2)m.box(concrete,x-side*.075,1.6,z,.12,4.65,.19);
      for(let z=-37;z<132;z+=16)m.box(glow,x-side*.13,1.57,z,.08,.14,.81);
    }
    tunnel=m.finish('Window view during travel');tunnel.position.y=railFloor;root.add(tunnel);return tunnel;
  }
  function update(p:PassengerPresentation) {
    root.visible=p.scene==='station'||p.scene==='metro';
    visibleOrigin=visibleRun=undefined;
    if(!root.visible)return;
    for(const hall of halls.values())hall.visible=false;
    if(!consist){consist=createMetroTrain([network.metro.direction,network.metro.reverseDirection??'Площадь Маркса']);root.add(consist.group);}
    const origin=p.state.metroOrigin??p.metroBerthOrigin??p.state.station;
    consist.direction(origin);
    visibleOrigin=origin;
    const { headway,dwell,travelSeconds }=network.metro;
    const clock=p.state.clock;
    visibleRun=metroDepartureRun(clock,headway);
    if (p.scene==='metro') {
      const run=p.state.zone==='arrived' && lastRidden?.origin===origin
        ? lastRidden.run : metroDepartureRun(clock,headway,p.state.elapsed);
      visibleRun=run;
      lastRidden={origin,run};
    } else if (p.state.station!==origin) {
      visibleRun=lastRidden?.origin===origin ? lastRidden.run : metroDepartureRun(clock,headway,dwell+travelSeconds);
    } else if (!p.doorsOpen && clock%headway>headway-9) visibleRun++;

    if(tunnel)tunnel.visible=false;
    const train=consist.group;
    const track=p.scene==='station'?metroTrackSide(p.state.station,origin):1;
    train.position.set(0,railFloor,metroTrackZ(0,track));
    train.rotation.y=track===1?0:Math.PI;
    train.visible=true;
    consist.doors(p.doorsOpen?1:0);
    if(p.scene==='station'){
      const departure=p.metroDepartureSeconds===undefined?undefined:{track,at:p.state.clock-p.metroDepartureSeconds};
      showHall(p.state.station,0,1,p.state.clock,departure);
      const phase=p.state.clock%network.metro.headway,dwell=network.metro.dwell;
      if(p.doorsOpen)train.position.z=metroTrackZ(0,track);
      else if(p.metroDepartureSeconds!==undefined)train.position.z=metroTrackZ(-1.6*p.metroDepartureSeconds**2,track);
      else if(phase<dwell+9)train.position.z=metroTrackZ(-1.6*(phase-dwell)**2,track);
      else if(phase>network.metro.headway-9)train.position.z=metroTrackZ(1.6*(network.metro.headway-phase)**2,track);
      else{
        // Between outbound services the opposite working enters from the other
        // bore, stands on the far track, then continues beyond this route.
        const opposite=metroPlatformPhase(p.state.clock,network.metro.headway,-1);
        const entering=opposite>network.metro.headway-9;
        train.visible=entering||opposite<dwell+9;
        if(train.visible){
          const offset=entering?1.6*(network.metro.headway-opposite)**2:
            opposite<dwell?0:-1.6*(opposite-dwell)**2;
          train.rotation.y=Math.PI;train.position.z=metroTrackZ(offset,-1);
          visibleOrigin = p.state.station === 0 ? 1 : 0;
          consist.direction(visibleOrigin);
          visibleRun=metroDepartureRun(clock-headway/2,headway)+(entering?1:0);
        }
      }
    }else{
      const destination=origin===0?1:0;
      const length=p.metroJourney?.lengthMeters??1285;
      const distance=p.progress*length,left=length-distance;
      const departure=p.state.elapsed<0?undefined:{track:metroTrackSide(origin,origin),at:p.state.clock-p.state.elapsed};
      if(distance<120)showHall(origin,distance,1,p.state.clock,departure);
      else if(left<120)showHall(destination,-left,metroTrackSide(destination,origin),p.state.clock);
      // The public platform remains visible through the actual windows at dwell.
      // While passing into a tunnel, only add the wall beyond the end of the hall.
      const tube=passingTunnel();
      if(distance>=120&&left>=120){
        tube.visible=true;
        tube.position.z=distance%16;
      }else tube.visible=false;
    }
  }

  function view(p:PassengerPresentation,offset:number,orbit:PassengerOrbit,seat?:SeatedPose) {
    const st=p.state,inside=p.scene==='metro';
    const {x,z}=inside?metroCabinPoint(st.x,st.z,1):st;
    const yaw=inside?st.yaw+metroCabinRotation(1):st.yaw;
    const portals=network.metro.stops[st.station].portals;
    const y=offset+(inside?railFloor:stationFloor(st.z,st.x,portals,st.station));
    const car=L.firstCarZ+Math.round((z-L.firstCarZ)/L.carPitch)*L.carPitch;
    const depth = seatedCameraDepth(seat);
    const pivotX = inside ? x - Math.sin(yaw) * .27 * depth : x;
    const shot = passengerCamera(pivotX,y,z,yaw,orbit,inside?Math.PI:0,(cx,cy,cz)=>{
      if(inside)return Math.abs(cx-L.trackX)<1.17&&Math.abs(cz-car)<L.carLength/2-.20&&cy>y+.18&&cy<y+2.22;
      if(!stationOpen(cx,cz,portals,st.station))return false;
      const floor=offset+stationFloor(cz,cx,portals,st.station);
      const flatEnd=Math.abs(cz-(L.hallStart+L.hallEnd)/2)>L.leninVaultLength/2;
      const headroom=cz<L.hallStart||cz>L.hallEnd?3.39:st.station===0?(flatEnd?5.93:
        2.14+(L.leninCrown-2.14)*Math.sqrt(1-(cx/8.35)**2)-.65):L.krasnyCeiling-.70;
      return cy>floor+.18&&cy<floor+headroom;
    },st.squatting ? 1.00 : 1.51-depth*.26);
    if (inside && seat && shot.distance < .75) {
      shot.position.set(L.trackX + Math.sin(yaw) * .31,y + 1.45,
        z + (z > car ? -.89 : .89));
      shot.target.set(pivotX,y + 1.04,z);
      shot.distance = shot.position.distanceTo(shot.target);
    }
    shot.actor.x = x;
    return shot;
  }
  function peoplePose(person: PersonFrame) {
    if (!root.visible) return;
    const [space,key] = person.space.split('/');
    const index = Number(key) as 0|1;
    if (space === 'station') {
      const hall = halls.get(index);
      if (!hall?.visible) return;
      const floor = stationFloor(person.z,person.x,network.metro.stops[index].portals,index);
      return { position:hall.localToWorld(new T.Vector3(person.x,floor+.006,person.z)), yaw:person.yaw+hall.rotation.y };
    }
    if (space !== 'metro' || visibleOrigin !== index || visibleRun!==person.tripRun || !consist?.group.visible) return;
    const {x,z} = metroCabinPoint(person.x,person.z,1);
    return {position:consist.group.localToWorld(new T.Vector3(x,person.y??.006,z)),
      yaw:person.yaw+Math.PI+consist.group.rotation.y};
  }

  function survey(index:0|1,open:boolean){
    root.visible=true;
    for(const hall of halls.values())hall.visible=false;
    showHall(index,0);
    if(!consist){consist=createMetroTrain([network.metro.direction,network.metro.reverseDirection??'Площадь Маркса']);root.add(consist.group);}
    consist.group.visible=true;consist.group.position.set(0,railFloor,0);consist.group.rotation.y=0;
    consist.doors(open?1:0);consist.direction(index);
    if(tunnel)tunnel.visible=false;
    return railFloor;
  }
  return {root,update,view,survey,peoplePose};
}
