import * as T from 'three';
import type { Point } from '../world/area';
import type { StationVector } from '../world/station-corridor';

const palette = new Map<number, T.Color>();

/** A single indexed vertex-colour batch for opaque architectural features. */
export class StationMesh {
  private positions: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];
  private uv: number[] = [];

  face(points: readonly StationVector[], color: number, uv?: readonly Point[]) {
    let tint = palette.get(color);
    if (!tint) { tint = new T.Color(color); palette.set(color, tint); }
    const offset = this.positions.length / 3;
    for (const [i, point] of points.entries()) {
      this.positions.push(...point);
      this.colors.push(tint.r, tint.g, tint.b);
      this.uv.push(...(uv?.[i] ?? [point[0] / 2.8, point[2] / 2.8]));
    }
    for (let i = 1; i < points.length - 1; i++) this.indices.push(offset, offset + i, offset + i + 1);
  }

  box(project: FaceProject, u: number, y: number, v: number, w: number, h: number, d: number, color: number) {
    const at = (x: number, a: number, z: number) => project(u + x*w/2, y + a*h/2, v + z*d/2);
    const a = at(-1,-1,-1), b = at(1,-1,-1), c = at(1,1,-1), f = at(-1,1,-1);
    const e = at(-1,-1,1), g = at(1,-1,1), j = at(1,1,1), k = at(-1,1,1);
    for (const face of [[e,g,j,k], [b,a,f,c], [a,e,k,f], [g,b,c,j], [f,k,j,c], [a,b,g,e]]) this.face(face,color);
  }

  finish(name: string, map?: T.Texture) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.positions,3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(this.colors,3));
    geometry.setAttribute('uv', new T.Float32BufferAttribute(this.uv,2));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const mesh = new T.Mesh(geometry, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, map: map ?? null }));
    mesh.name = name;
    mesh.receiveShadow = true;
    return mesh;
  }
}

export type FaceProject = (u: number, y: number, v: number) => StationVector;

export function facadeProject(a: Point, b: Point, outward = 1): FaceProject {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dx = (b[0] - a[0]) / length, dz = (b[1] - a[1]) / length;
  return (u,y,v) => [a[0] + u*dx + v*dz*outward, y, a[1] + u*dz - v*dx*outward];
}

export function wallRect(mesh: StationMesh, project: FaceProject, left: number, bottom: number,
  right: number, top: number, offset: number, color: number) {
  if (right <= left || top <= bottom) return;
  mesh.face([project(left,bottom,offset),project(right,bottom,offset),project(right,top,offset),project(left,top,offset)],color,
    [[left/3,bottom/3],[right/3,bottom/3],[right/3,top/3],[left/3,top/3]]);
}

interface Label { name: string; color: string; family: string; }
interface PlacedLabel { index: number; project: FaceProject; x: number; y: number; width: number; height: number; depth: number; }

/** The atlas contains only drawn glyphs. Mounts and coloured fascia are separate meshes. */
export class StationLettering {
  private labels: Label[] = [];
  private placements: PlacedLabel[] = [];
  place(name: string, color: string, project: FaceProject, x: number, y: number, width: number, height: number,
    depth: number, family = '700 38px Arial') {
    let index = this.labels.findIndex(label => label.name === name && label.color === color && label.family === family);
    if (index < 0) index = this.labels.push({ name, color, family })-1;
    this.placements.push({ index, project, x, y, width, height, depth });
  }

  finish(name: string) {
    const canvas = document.createElement('canvas');
    const columns = 2, rowWidth = 512, rowHeight = 64;
    canvas.width = columns * rowWidth;
    canvas.height = Math.max(64, T.MathUtils.ceilPowerOfTwo(Math.ceil(this.labels.length/columns)*rowHeight));
    const ctx = canvas.getContext('2d')!;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const widths: number[] = [];
    for (const [i, label] of this.labels.entries()) {
      const x = i%columns*rowWidth, y = Math.floor(i/columns)*rowHeight;
      ctx.font = label.family;
      widths.push(Math.min(rowWidth-24,ctx.measureText(label.name).width)+14);
      ctx.fillStyle = label.color;
      ctx.fillText(label.name,x+rowWidth/2,y+rowHeight/2,rowWidth-24);
    }
    const map = new T.CanvasTexture(canvas);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;
    const mesh = new StationMesh();
    for (const { index, project, x, y, width, height, depth } of this.placements) {
      const mid = (index%columns+.5)/columns, half = widths[index]/canvas.width/2;
      const left = mid-half, right = mid+half;
      const top = 1-Math.floor(index/columns)*rowHeight/canvas.height, bottom = top-rowHeight/canvas.height;
      mesh.face([project(x-width/2,y-height/2,depth),project(x+width/2,y-height/2,depth),
        project(x+width/2,y+height/2,depth),project(x-width/2,y+height/2,depth)],0xffffff,
        [[left,bottom],[right,bottom],[right,top],[left,top]]);
    }
    const result = mesh.finish(name,map);
    result.material.alphaTest = .32;
    return result;
  }
}
