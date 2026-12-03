import * as T from 'three';
import type { Building } from '../world/area';
import { bankStructuralParts, hipRoofGeometry, type RoofFrame as Frame, type RoofRect as Rect } from '../world/bank-structure';
import { DetailBatch } from './district-batch';

export function addHipRoof(batch: DetailBatch, material: T.Material, building: Building, frame: Frame,
  rect: Rect, eave: number, rise: number) {
  const geometry=hipRoofGeometry(building,frame,rect,eave,rise);
  if(geometry)batch.add(material,geometry,[0,0,0]);
}

export const bankRoofMaterials = {
  burgundy: 0x874652, weathered: 0x985765, silver: 0xa7adab,
};

export function roofBounds(building: Building, frame: Frame, ringIndex = 0): Rect {
  const c = Math.cos(frame.yaw), s = Math.sin(frame.yaw);
  const points = building.rings[ringIndex].map(([x,z]) => {
    const dx = x-frame.cx, dz = z-frame.cz;
    return [dx*c-dz*s, dx*s+dz*c];
  });
  return [Math.min(...points.map(p=>p[0])),Math.max(...points.map(p=>p[0])),
    Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[1]))];
}

export function addBusinessRoof(building: Building, front: Frame, batch: DetailBatch, material: T.Material, height: number) {
  if(building.rings.length<2)return;
  const [u0,u1,v0,v1] = roofBounds(building,front);
  const [a,b,c,d] = roofBounds(building,front,1);
  // Four separate roof runs encircle the mapped open hotel courtyard.
  for(const rect of [[u0,a,v0,v1],[b,u1,v0,v1],[a,b,v0,c],[a,b,d,v1]] as Rect[]) {
    addHipRoof(batch,material,building,front,rect,height+.14,1.26);
  }
}

export function addBankRoofs(b:Building,f:Frame,batch:DetailBatch,wall:T.Material){
  const materials={wall,metal:new T.MeshStandardMaterial({color:bankRoofMaterials.burgundy,roughness:.72}),
    wing:new T.MeshStandardMaterial({color:bankRoofMaterials.weathered,roughness:.75})};
  for(const part of bankStructuralParts(b,f))batch.add(materials[part.surface],part.geometry,part.position,part.yaw);
}
