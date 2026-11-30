import * as T from 'three';
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { metroLayout as L } from '../world/metro-layout';
import { finish, lettering, MetroMesh } from './metro-mesh';

const half=L.carLength/2,radius=L.carWidth/2;
const palette=()=>{
  const glass=new T.MeshPhysicalMaterial({color:0xbed4c9,roughness:.20,metalness:0,transparent:true,
    opacity:.15,depthWrite:false,side:T.DoubleSide});
  glass.name='Transparent saloon glazing';
  return {blue:finish(0x21669b,.15,.48,.23),navy:finish(0x12354f,.13),stripe:finish(0xe7e6d9,.22),
    seal:finish(0x292e32,.10),tyre:finish(0x282c30,.06),metal:finish(0xb9bebc,.16,.43,.41),
    liner:finish(0xe6ddc7,.31),seat:finish(0x9d7860,.19),floor:finish(0x645e57,.17),
    light:finish(0xffedc0,.92),tail:finish(0xcd352c,.49),glass};
};
type Palette=ReturnType<typeof palette>;

function windowOpening(m:MetroMesh,p:Palette,side:number,z:number,width:number){
  const x=side*radius,bottom=.93,top=2.08;
  const pane=width*.57;
  m.box(p.blue,x,.45,z,.085,.90,width);
  m.box(p.blue,x,2.31,z,.085,.46,width);
  m.box(p.stripe,x+side*.05,.85,z,.022,.115,width);
  for(const y of [.23,.45,.62])m.box(p.blue,x+side*.045,y,z,.035,.046,width);
  m.box(p.glass,x,1.51,z,.018,top-bottom,pane-.045);
  const rw=pane/2-.03,rh=(top-bottom)/2,round=.13,cy=(top+bottom)/2;
  for(const sx of [-1,1])for(const sy of [-1,1]){
    const bend=new T.EllipseCurve(0,0,round,round,0,Math.PI/2,false,0).getPoints(6);
    for(let k=1;k<bend.length;k++){
      const prev=bend[k-1],next=bend[k];
      m.strip(p.seal,[x+side*.03,cy+sy*(rh-round+prev.y),z+sx*(rw-round+prev.x)],
        [x+side*.03,cy+sy*(rh-round+next.y),z+sx*(rw-round+next.x)],.050,.055);
    }
  }
  for(const y of [bottom,top])m.box(p.seal,x+side*.03,y,z,.052,.060,pane);
  for(const dz of [-1,1]){
    m.box(p.blue,x,1.51,z+dz*(width+pane)/4,.091,1.17,(width-pane)/2);
    m.box(p.seal,x+side*.028,1.51,z+dz*(pane-.044)/2,.050,top-bottom,.047);
  }
  m.box(p.metal,x+side*.04,1.87,z,.043,.033,pane-.045);
  m.box(p.metal,x+side*.04,1.975,z-.17*pane,.039,.20,.035);
}

function doorLeaf(p:Palette,side:number,hand:number) {
  const d=new MetroMesh(),w=L.clearDoorWidth/2,wx=side*.039;
  d.box(p.blue,0,.50,0,.094,.98,w);
  d.box(p.blue,0,2.12,0,.094,.26,w);
  for(const e of [-1,1])d.box(p.blue,0,1.48,e*(w/2-.062),.094,1.15,.125);
  d.box(p.glass,0,1.49,0,.021,.91,w-.23);
  d.box(p.seal,wx,1.02,0,.033,.052,w-.14);d.box(p.seal,wx,1.96,0,.033,.052,w-.14);
  for(const e of [-1,1])d.box(p.seal,wx,1.49,e*(w/2-.105),.032,.94,.043);
  const outer=hand*(w/2-.028),inner=-hand*(w/2-.038),x=side*.064;
  // The white waist stripe folds down into the paired arrows on the sliding blue leaves.
  d.quad(p.stripe,[x,.91,outer],[x,.75,outer],[x,.13,inner],[x,.38,inner]);
  d.box(p.stripe,x,.15,inner,.021,.071,.16);
  const o=d.finish('Sliding blue door leaf');o.position.x=side*radius;return o;
}

function coach(p:Palette,isCab:boolean) {
  const m=new MetroMesh();
  const ads=[
    lettering('Bakery carriage advert','ПЕКАРНЯ «КОЛОС»   •   ЛЕСНАЯ, 12','#f3da9e','#674838'),
    lettering('Cinema carriage advert','КИНО «ЭКРАН»   •   ВЕЧЕРНИЕ СЕАНСЫ','#2c5261','#fff0b8'),
    lettering('Repair carriage advert','МАСТЕРСКАЯ «ТАКТ»   •   ПАРКОВАЯ, 8','#e5e3d3','#93483a')
  ];
  m.box(p.floor,0,-.10,0,L.carWidth-.08,.18,L.carLength-.16);
  m.box(p.liner,0,2.37,0,L.carWidth-.22,.105,L.carLength-.15);
  // The rounded upper shoulders, ribs and ventilators belong to the blue shell.
  for(const side of [-1,1]) {
    const sections=[[radius,2.23],[radius-.035,2.45],[radius-.19,2.59],[radius-.44,2.68],[0,2.70]];
    for(let i=1;i<sections.length;i++){
      const [a,ay]=sections[i-1],[b,by]=sections[i];
      m.quad(p.blue,[side*a,ay,-half],[side*a,ay,half],[side*b,by,half],[side*b,by,-half]);
    }
    for(let z=-8;z<8.5;z+=1.85)m.box(p.navy,side*.85,2.60,z,.24,.12,.59);
    for(let i=0;i<=4;i++){
      const lo=i===0?-half+.12:L.doorOffsets[i-1]+L.clearDoorWidth/2;
      const hi=i===4?half-.12:L.doorOffsets[i]-L.clearDoorWidth/2;
      const span=hi-lo;
      windowOpening(m,p,side,(lo+hi)/2,span);
      if(i>0&&i<4){
        const ad=new T.PlaneGeometry(1.12,.24).rotateY(-side*Math.PI/2);
        m.add(ads[(i+(side>0?1:0))%ads.length],ad,[side*(radius-.065),2.22,(lo+hi)/2]);
      }
      // Through the panes both the seat squabs and the opposite seats remain visible.
      const z=(lo+hi)/2,seatLen=span-.42;
      if(seatLen>.5){
        m.box(p.seat,side*(radius-.34),.50,z,.53,.15,seatLen);
        m.box(p.seat,side*(radius-.12),.79,z,.14,.54,seatLen);
        for(const edge of [-1,1])m.box(p.metal,side*(radius-.32),.27,z+edge*(seatLen*.38),.09,.42,.09);
      }
    }
    for(const door of L.doorOffsets){
      m.box(p.seal,side*radius,2.30,door,.12,.18,L.clearDoorWidth+.08);
      m.box(p.metal,side*radius,.014,door,.27,.032,L.clearDoorWidth);
      for(const edge of [-1,1]){
        const z=door+edge*.81;
        const curve=new T.CatmullRomCurve3([[side*.92,.18,z],[side*.92,.76,z],[side*.81,1.02,z],[side*.78,1.28,z],[side*.78,1.95,z],[side*.72,2.16,z]].map(v=>new T.Vector3(...v)));
        m.add(p.metal,new T.TubeGeometry(curve,16,.022,8,false),[0,0,0]);
      }
    }
    m.box(p.metal,side*.72,2.16,0,.044,.048,L.carLength-1.05);
    for(let i=-4;i<=4;i++)m.box(p.light,side*.48,2.294,i*2.0,.18,.060,1.55);
  }
  for(const z of [-6.25,6.25]) {
    m.box(p.tyre,0,-.66,z,1.84,.37,2.65);
    for(const dz of [-.86,.86])for(const side of [-1,1])
      m.add(p.tyre,new T.CylinderGeometry(.39,.39,.19,12).rotateZ(Math.PI/2),[side*.86,-.70,z+dz]);
  }
  for(const dir of [-1,1]){
    const z=dir*(half-.045);
    if(isCab&&dir===1){
      m.box(p.blue,0,.16,z,L.carWidth,.42,.13);m.add(p.seal,new RoundedBoxGeometry(L.carWidth-.13,2.03,.32,3,.15),[0,1.38,z-.065]);
      const wind=finish(0x455859,.14,.22);
      for(const [x,w] of [[-.94,.44],[0,1.16],[.94,.44]]){
        m.add(wind,new RoundedBoxGeometry(w,1.08,.16,3,.075),[x,1.60,z+.06]);
        m.box(p.metal,x,2.16,z+.090,w+.045,.045,.06);
      }
      for(const side of [-1,1]) {
        m.add(p.tail,new T.CylinderGeometry(.073,.073,.047,12).rotateX(Math.PI/2),[side*1.06,2.27,z+.103]);
        for(const x of [.79,1.04])m.add(p.light,new T.CylinderGeometry(.094,.094,.05,14).rotateX(Math.PI/2),[side*x,.59,z+.115]);
      }
      m.box(p.metal,0,-.33,z+.19,.45,.17,.48);
    }else{
      m.box(p.blue,0,.46,z,L.carWidth,.92,.11);
      m.box(p.blue,0,2.19,z,L.carWidth,.46,.11);
      for(const side of [-1,1])m.box(p.blue,side*.98,1.47,z,.76,1.12,.11);
      m.box(p.glass,0,1.47,z,1.1,1.00,.035);
    }
  }
  return m.finish(isCab?'81-series end car':'81-series intermediate car');
}

export function createMetroTrain(directions=['ЗАЕЛЬЦОВСКАЯ','ПЛОЩАДЬ МАРКСА']){
  const group=new T.Group();group.name='Four-car blue 81-series consist';
  const p=palette(),cab=coach(p,true),trailer=coach(p,false);
  const templates=[[-1,-1],[-1,1],[1,-1],[1,1]].map(([side,hand])=>{
    const leaf=doorLeaf(p,side,hand);
    const instances=leaf.children.map(child=>{
      const mesh=child as T.Mesh;
      const copies=new T.InstancedMesh(mesh.geometry,mesh.material,L.carCount*L.doorOffsets.length);
      copies.name='Sliding leaves / '+side+' / '+hand;
      group.add(copies);return copies;
    });
    return {side,hand,instances};
  });
  for(let i=0;i<L.carCount;i++){
    const isCab=i===0||i===L.carCount-1,reverse=i!==L.carCount-1;
    const car=(isCab?cab:trailer).clone(true);car.rotation.y=reverse?Math.PI:0;
    car.position.set(L.trackX,0,L.firstCarZ+i*L.carPitch);
    group.add(car);
  }
  // Draw a single consistent route on the exterior, rather than baking a foreign operator's marks.
  const boards=directions.map((direction,i)=>{
    const dest=lettering('Metro destination '+i,direction.toUpperCase(),'#172128','#e8dcb9',512);
    const head=new T.Mesh(new T.PlaneGeometry(1.19,.24),dest);
    head.rotation.y=Math.PI;head.position.set(L.trackX,2.04,L.firstCarZ-half-.14);
    head.visible=i===0;group.add(head);return head;
  });
  let open=-1;
  const transform=new T.Object3D();
  function doors(value:number){
    value=T.MathUtils.clamp(value,0,1);if(value===open)return;open=value;
    for(const {side,hand,instances} of templates){
      for(let i=0;i<L.carCount;i++){
        const reverse=i!==L.carCount-1, dir=reverse?-1:1;
        transform.rotation.y=reverse?Math.PI:0;
        for(const [k,door] of L.doorOffsets.entries()){
          const shift=side*dir<0?hand*value*(L.clearDoorWidth/2+.04):0;
          transform.position.set(L.trackX+dir*side*radius,0,L.firstCarZ+i*L.carPitch+dir*(door+hand*L.clearDoorWidth/4+shift));
          transform.updateMatrix();
          for(const m of instances)m.setMatrixAt(i*L.doorOffsets.length+k,transform.matrix);
        }
      }
      for(const mesh of instances){mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();}
    }
  }
  doors(0);
  group.traverse(o=>{if(o instanceof T.Mesh){o.castShadow=false;o.receiveShadow=false;}});
  return {group,doors,direction:(index:0|1)=>boards.forEach((b,i)=>{b.visible=i===index;})};
}
