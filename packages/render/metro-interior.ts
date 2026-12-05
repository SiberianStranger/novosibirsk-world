import * as T from 'three';
import { metroTrip, stationFloor, stationOpen, type PassengerNetwork, type PassengerPresentation, type PassengerTrip } from '../simulation/passenger';
import { metroCabinPoint, metroCabinRotation, metroDepartureRun, metroLayout as L, metroTrackZ, metroPlatformPhase, type MetroTrackSide } from '../world/metro-layout';
import { dzerzhinskayaId, metroBerthSide, metroFrames, metroStationKind, metroStationY, type MetroStationKind, type MetroTransferId } from '../world/metro-dzerzhinskaya';
import { createMetroStation } from './metro-station';
import { createDzerzhinskyStation } from './metro-dzerzhinskaya';
import { createInterchange } from './metro-concourse';
import { createMetroTrain } from './metro-train';
import { finish, MetroMesh } from './metro-mesh';
import { seatedCameraDepth, type SeatedPose } from '../simulation/seating';
import type { PersonFrame } from '../simulation/people';
import { passengerCamera, type PassengerOrbit } from './passenger-camera';

export function createMetroInterior(network:PassengerNetwork) {
  const root=new T.Group();root.name='Public underground passenger scene';
  const halls=new Map<MetroStationKind,T.Group>();
  const interchanges=new Map<MetroTransferId,T.Group>();
  const trains=new Map<string,ReturnType<typeof createMetroTrain>>();
  let consist:ReturnType<typeof createMetroTrain>|null=null,tunnel:T.Group|null=null;
  let visibleOrigin: 0 | 1 | undefined, visibleRun: number | undefined;
  let lastRidden: {routeId:string;origin:0|1; run:number} | undefined;
  let currentLine=network.metro;
  const railFloor=stationFloor(L.hallStart+.5);
  const connected=network.metroLines?.some(line=>line.id===dzerzhinskayaId)??false;

  function lineTrain(line:PassengerTrip) {
    let train=trains.get(line.id);
    if (!train) {
      train=createMetroTrain([line.direction,line.reverseDirection??'Площадь Маркса']);
      root.add(train.group);
      trains.set(line.id,train);
    }
    return train;
  }
  function getHall(line:PassengerTrip,index:0|1) {
    const kind=metroStationKind(line.id,index);
    let hall=halls.get(kind);
    if(!hall){
      const stop=line.stops[index];
      hall=kind==='sibirskaya'||kind==='garina'?createDzerzhinskyStation(kind,stop.label,stop.portals??[]):
        createMetroStation(index,stop.label,stop.portals,kind==='krasny'&&connected);
      halls.set(kind,hall);
      root.add(hall);
    }
    return hall;
  }
  function showHall(line:PassengerTrip,index:0|1,offset:number,side:MetroTrackSide=1,seconds=0,
    departure?:{track:MetroTrackSide;at:number},y?:number) {
    const hall=getHall(line,index);
    hall.visible=true;
    hall.rotation.y=side===1?0:Math.PI;
    hall.position.set(0,y??metroStationY(metroStationKind(line.id,index)),metroTrackZ(0,side)+offset);
    hall.userData.updateClock(seconds,line.headway,line.dwell,departure);
  }
  function positionInFrame(group:T.Group,source:'krasny'|'sibirskaya',target:'krasny'|'sibirskaya',height:number) {
    const from=metroFrames[source],to=metroFrames[target];
    const [x,z]=to.local(...from.origin);
    group.rotation.y=from.yaw-to.yaw;
    group.position.set(x,height,z);
    group.visible=true;
  }
  function showTransfers(kind:'krasny'|'sibirskaya',z:number,inTransfer?:MetroTransferId) {
    for(const id of ['central','vestibule'] as const){
      // Only build the two corridors when the station pair is entered, and
      // draw each corridor when it can actually be seen from a public mouth.
      const edge=id==='central'?(kind==='krasny'?72:64):(kind==='krasny'?114:14);
      if (!inTransfer && Math.abs(z-edge)>26) continue;
      let mesh=interchanges.get(id);
      if(!mesh){mesh=createInterchange(id);interchanges.set(id,mesh);root.add(mesh);}
      positionInFrame(mesh,'krasny',kind,0);
    }
    if(inTransfer) {
      const other=kind==='krasny'?'sibirskaya':'krasny';
      const hall=getHall(metroTrip(network,other==='krasny'?network.metro.id:dzerzhinskayaId),other==='krasny'?1:0);
      positionInFrame(hall,other,kind,metroStationY(other));
    }
  }
  function passingTunnel(){
    if(tunnel)return tunnel;
    const m=new MetroMesh(), concrete=finish(0x31363a,.19),dark=finish(0x22282c,.16),glow=finish(0xe5d8a6,.74);
    const cable=finish(0x272827,.28,.58,.32);
    for(let i=0;i<10;i++){
      const a=i*Math.PI/10,b=(i+1)*Math.PI/10;
      const at=(q:number,z:number):[number,number,number]=>[L.trackX+Math.cos(q)*1.79,1.26+Math.sin(q)*2.23,z];
      m.quad(dark,at(a,-51),at(b,-51),at(b,144),at(a,144));
      for(let z=-48;z<144;z+=2.4)m.strip(concrete,at(a,z),at(b,z),.105,.115);
    }
    m.box(concrete,L.trackX,-1.42,L.firstCarZ+30,3.62,.14,160);
    for(const side of [-1,1]){
      const x=L.trackX+side*1.76;
      m.box(dark,x,-.12,L.firstCarZ+24,.11,2.76,195);
      for(let z=-48;z<144;z+=2.4)m.box(concrete,x-side*.075,-.13,z,.12,2.78,.14);
      for(let z=-37;z<132;z+=16)m.box(glow,x-side*.13,1.57,z,.08,.14,.81);
      m.box(cable,x-side*.16,.66,45,.071,.049,180);
      m.box(cable,x-side*.16,.54,45,.063,.046,180);
      m.box(concrete,L.trackX+side*.76,-1.10,45,.073,.10,180);
    }
    for(let z=-39;z<132;z+=.86)m.box(dark,L.trackX,-1.29,z,2.18,.12,.19);
    tunnel=m.finish('Window view during travel');tunnel.position.y=railFloor;root.add(tunnel);return tunnel;
  }
  function update(p:PassengerPresentation) {
    root.visible=p.scene==='station'||p.scene==='metro';
    visibleOrigin=visibleRun=undefined;
    if(!root.visible)return;
    for(const hall of halls.values())hall.visible=false;
    for(const mesh of interchanges.values())mesh.visible=false;
    for(const cached of trains.values())cached.group.visible=false;
    const line=metroTrip(network,p.state.routeId);
    currentLine=line;
    const kind=metroStationKind(line.id,p.state.station);
    consist=lineTrain(line);
    const origin=p.state.metroOrigin??p.metroBerthOrigin??p.state.station;
    consist.direction(origin);
    visibleOrigin=origin;
    const { headway,dwell,travelSeconds }=line;
    const clock=p.state.clock;
    visibleRun=metroDepartureRun(clock,headway);
    if (p.scene==='metro') {
      const run=p.state.zone==='arrived' && lastRidden?.origin===origin && lastRidden.routeId===line.id
        ? lastRidden.run : metroDepartureRun(clock,headway,p.state.elapsed);
      visibleRun=run;
      lastRidden={routeId:line.id,origin,run};
    } else if (p.state.station!==origin) {
      visibleRun=lastRidden?.origin===origin&&lastRidden.routeId===line.id ? lastRidden.run : metroDepartureRun(clock,headway,dwell+travelSeconds);
    } else if (!p.doorsOpen && clock%headway>headway-9) visibleRun++;

    if(tunnel)tunnel.visible=false;
    const train=consist.group;
    const track=p.scene==='station'?metroBerthSide(line.id,p.state.station,origin):1;
    train.position.set(0,p.scene==='station'?metroStationY(kind):railFloor,metroTrackZ(0,track));
    train.rotation.y=track===1?0:Math.PI;
    train.visible=true;
    consist.doors(p.doorsOpen?1:0);
    if(p.scene==='station'){
      const departure=p.metroDepartureSeconds===undefined?undefined:{track,at:p.state.clock-p.metroDepartureSeconds};
      showHall(line,p.state.station,0,1,p.state.clock,departure);
      if(connected&&(kind==='krasny'||kind==='sibirskaya'))showTransfers(kind,p.state.z,p.state.metroTransfer);
      const phase=p.state.clock%headway;
      const departureSign=kind==='garina'?-1:1;
      if(p.doorsOpen)train.position.z=metroTrackZ(0,track);
      else if(p.metroDepartureSeconds!==undefined)train.position.z=metroTrackZ(-departureSign*1.6*p.metroDepartureSeconds**2,track);
      else if(phase<dwell+9)train.position.z=metroTrackZ(-departureSign*1.6*(phase-dwell)**2,track);
      else if(phase>headway-9)train.position.z=metroTrackZ(1.6*(headway-phase)**2,track);
      else if(kind==='garina')train.visible=false;
      else{
        // Between outbound services the opposite working enters from the other
        // bore, stands on the far track, then continues beyond this route.
        const opposite=metroPlatformPhase(p.state.clock,headway,-1);
        const entering=opposite>headway-9;
        train.visible=entering||opposite<dwell+9;
        if(train.visible){
          const offset=entering?1.6*(headway-opposite)**2:
            opposite<dwell?0:-departureSign*1.6*(opposite-dwell)**2;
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
      const fromTrack=metroBerthSide(line.id,origin,origin);
      const departure=p.state.elapsed<0?undefined:{track:fromTrack,at:p.state.clock-p.state.elapsed};
      if(distance<120)showHall(line,origin,distance*fromTrack,fromTrack,p.state.clock,departure,railFloor);
      else if(left<120)showHall(line,destination,-left,metroBerthSide(line.id,destination,origin),p.state.clock,undefined,railFloor);
      // The public platform remains visible through the actual windows at dwell.
      // While passing into a tunnel, only add the wall beyond the end of the hall.
      const tube=passingTunnel();
      if(distance>=120&&left>=120){
        tube.visible=true;
        tube.position.z=distance%16*fromTrack;
      }else tube.visible=false;
    }
  }

  function view(p:PassengerPresentation,offset:number,orbit:PassengerOrbit,seat?:SeatedPose) {
    const st=p.state,inside=p.scene==='metro';
    const {x,z}=inside?metroCabinPoint(st.x,st.z,1):st;
    const yaw=inside?st.yaw+metroCabinRotation(1):st.yaw;
    const kind=metroStationKind(st.routeId,st.station);
    const portals=metroTrip(network,st.routeId).stops[st.station].portals;
    const y=offset+(inside?railFloor:stationFloor(st.z,st.x,portals,st.station,kind,st.metroTransfer));
    const car=L.firstCarZ+Math.round((z-L.firstCarZ)/L.carPitch)*L.carPitch;
    const depth = seatedCameraDepth(seat);
    const pivotX = inside ? x - Math.sin(yaw) * .27 * depth : x;
    const shot = passengerCamera(pivotX,y,z,yaw,orbit,inside?Math.PI:0,(cx,cy,cz)=>{
      if(inside)return Math.abs(cx-L.trackX)<1.17&&Math.abs(cz-car)<L.carLength/2-.20&&cy>y+.18&&cy<y+2.22;
      if(!stationOpen(cx,cz,portals,st.station,kind,st.metroTransfer))return false;
      const floor=offset+stationFloor(cz,cx,portals,st.station,kind,st.metroTransfer);
      const flatEnd=Math.abs(cz-(L.hallStart+L.hallEnd)/2)>L.leninVaultLength/2;
      const headroom=st.metroTransfer?2.85:cz<L.hallStart||cz>L.hallEnd?2.96:kind==='garina'?4.05:kind==='sibirskaya'?3.47:st.station===0?(flatEnd?5.93:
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
      const hall = halls.get(metroStationKind(network.metro.id,index));
      if (!hall?.visible) return;
      const floor = stationFloor(person.z,person.x,network.metro.stops[index].portals,index);
      return { position:hall.localToWorld(new T.Vector3(person.x,floor+.006,person.z)), yaw:person.yaw+hall.rotation.y };
    }
    if (space !== 'metro' || currentLine!==network.metro || visibleOrigin !== index || visibleRun!==person.tripRun || !consist?.group.visible) return;
    const {x,z} = metroCabinPoint(person.x,person.z,1);
    return {position:consist.group.localToWorld(new T.Vector3(x,person.y??.006,z)),
      yaw:person.yaw+Math.PI+consist.group.rotation.y};
  }

  function survey(kind:MetroStationKind,open:boolean){
    root.visible=true;
    for(const hall of halls.values())hall.visible=false;
    for(const cached of trains.values())cached.group.visible=false;
    for(const mesh of interchanges.values())mesh.visible=false;
    const line=metroTrip(network,kind==='sibirskaya'||kind==='garina'?dzerzhinskayaId:network.metro.id);
    const index=kind==='lenin'||kind==='sibirskaya'?0:1;
    showHall(line,index,0);
    if(connected&&(kind==='krasny'||kind==='sibirskaya'))showTransfers(kind,63,'central');
    consist=lineTrain(line);
    const y=metroStationY(kind);
    const track=metroBerthSide(line.id,index,index);
    consist.group.visible=true;consist.group.position.set(0,y,metroTrackZ(0,track));consist.group.rotation.y=track===1?0:Math.PI;
    consist.doors(open?1:0);consist.direction(index);
    if(tunnel)tunnel.visible=false;
    return y;
  }
  return {root,update,view,survey,peoplePose};
}
