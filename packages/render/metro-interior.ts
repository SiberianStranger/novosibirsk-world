import * as T from 'three';
import { stationFloor, stationOpen, type PassengerNetwork, type PassengerPresentation } from '../simulation/passenger';
import { metroLayout as L, metroDepartureEnd } from '../world/metro-layout';
import { createMetroStation } from './metro-station';
import { createMetroTrain } from './metro-train';
import { finish, MetroMesh } from './metro-mesh';
import { passengerCamera, type PassengerOrbit } from './passenger-camera';

export function createMetroInterior(network:PassengerNetwork) {
  const root=new T.Group();root.name='Public underground passenger scene';
  const halls=new Map<number,T.Group>();
  let consist:ReturnType<typeof createMetroTrain>|null=null,tunnel:T.Group|null=null;
  const railFloor=stationFloor(L.hallStart+.5);

  function showHall(index:0|1,offset:number,seconds=0,trackSide=1) {
    let hall=halls.get(index);
    if(!hall){const stop=network.metro.stops[index];hall=createMetroStation(index,stop.label,stop.portals);halls.set(index,hall);root.add(hall);}
    hall.visible=true;hall.position.z=offset;hall.userData.updateClock(seconds,network.metro.headway,network.metro.dwell,trackSide);
  }
  function passingTunnel(){
    if(tunnel)return tunnel;
    const m=new MetroMesh(), concrete=finish(0x31363a,.19),dark=finish(0x22282c,.16),glow=finish(0xe5d8a6,.74);
    for(const side of [-1,1]){
      const x=L.trackX+side*2.60;
      m.box(dark,x,1.65,L.firstCarZ+30,.11,4.8,160);
      for(let z=-46;z<135;z+=2)m.box(concrete,x-side*.075,1.6,z,.12,4.65,.19);
      for(let z=-37;z<132;z+=16)m.box(glow,x-side*.13,1.57,z,.08,.14,.81);
    }
    tunnel=m.finish('Window view during travel');tunnel.position.y=railFloor;root.add(tunnel);return tunnel;
  }
  function update(p:PassengerPresentation) {
    root.visible=p.scene==='station'||p.scene==='metro';
    if(!root.visible)return;
    for(const hall of halls.values())hall.visible=false;
    if(!consist){consist=createMetroTrain([network.metro.direction,network.metro.reverseDirection??'Площадь Маркса']);root.add(consist.group);}
    consist.direction(p.state.metroOrigin??p.state.station);
    if(tunnel)tunnel.visible=false;
    const train=consist.group;train.position.set(0,railFloor,0);train.visible=true;
    consist.doors(p.doorsOpen?1:0);
    if(p.scene==='station'){
      showHall(p.state.station,0,p.state.clock);
      const phase=p.state.clock%network.metro.headway,dwell=network.metro.dwell;
      if(p.doorsOpen)train.position.z=0;
      else if(phase<dwell+9)train.position.z=metroDepartureEnd(1)*1.6*(phase-dwell)**2;
      else if(phase>network.metro.headway-9)train.position.z=-metroDepartureEnd(1)*1.6*(network.metro.headway-phase)**2;
      else train.visible=false;
    }else{
      const origin=p.state.metroOrigin??0,destination=origin===0?1:0;
      const length=p.metroJourney?.lengthMeters??1285;
      const distance=p.progress*length,left=length-distance;
      if(distance<120)showHall(origin,distance,p.state.clock);
      else if(left<120)showHall(destination,-left,p.state.clock);
      // The public platform remains visible through the actual windows at dwell.
      // While passing into a tunnel, only add the wall beyond the end of the hall.
      const tube=passingTunnel();
      if(distance>0&&left>0){
        tube.visible=true;
        tube.position.z=distance<120 ? distance-124 : left<120 ? 136-left : distance%16;
      }else tube.visible=false;
    }
  }

  function view(p:PassengerPresentation,offset:number,orbit:PassengerOrbit) {
    const st=p.state,inside=p.scene==='metro';
    const x=inside?L.trackX-st.x:st.x,z=inside?L.firstDoorZ-st.z:st.z;
    const yaw=inside?st.yaw+Math.PI:st.yaw;
    const portals=network.metro.stops[st.station].portals;
    const y=offset+(inside?railFloor:stationFloor(st.z,st.x,portals,st.station));
    const car=L.firstCarZ+Math.round((z-L.firstCarZ)/L.carPitch)*L.carPitch;
    return passengerCamera(x,y,z,yaw,orbit,inside?Math.PI:0,(cx,cy,cz)=>{
      if(inside)return Math.abs(cx-L.trackX)<1.17&&Math.abs(cz-car)<L.carLength/2-.20&&cy>y+.18&&cy<y+2.22;
      if(!stationOpen(cx,cz,portals,st.station))return false;
      const floor=offset+stationFloor(cz,cx,portals,st.station);
      const flatEnd=Math.abs(cz-(L.hallStart+L.hallEnd)/2)>L.leninVaultLength/2;
      const headroom=cz<L.hallStart||cz>L.hallEnd?3.39:st.station===0?(flatEnd?5.93:
        2.14+(L.leninCrown-2.14)*Math.sqrt(1-(cx/8.35)**2)-.65):L.krasnyCeiling-.70;
      return cy>floor+.18&&cy<floor+headroom;
    });
  }
  function survey(index:0|1,open:boolean){
    root.visible=true;
    for(const hall of halls.values())hall.visible=false;
    showHall(index,0);
    if(!consist){consist=createMetroTrain([network.metro.direction,network.metro.reverseDirection??'Площадь Маркса']);root.add(consist.group);}
    consist.group.visible=true;consist.group.position.set(0,railFloor,0);consist.doors(open?1:0);consist.direction(index);
    if(tunnel)tunnel.visible=false;
    return railFloor;
  }
  return {root,update,view,survey};
}
