import type { PublicTransitNetwork } from '../../../packages/simulation/network-bus-routes';
import type { Point } from '../../../packages/world/area';
import type { AtlasViewport } from './atlas';

type Bounds = { left: number; top: number; right: number; bottom: number };
type RouteChunk = { points: Point[]; bounds: Bounds; partial: boolean };
type BusStop = { position: Point; name: string; refs: string[] };
type ProjectedStop = { point: Point; label: string };
type Frame = { complete: Point[][]; partial: Point[][]; stops: ProjectedStop[] };
type View = Pick<AtlasViewport, 'center' | 'scale' | 'width' | 'height' | 'project' | 'unproject'>;

const CHUNK_SIZE = 32;
const STOP_MARKERS_SCALE = 0.12;
const STOP_LABELS_SCALE = 0.42;
const MAX_LABELS = 18;

function boundsOf(points: Point[]): Bounds {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [x, z] of points) {
    left = Math.min(x, left);
    top = Math.min(z, top);
    right = Math.max(x, right);
    bottom = Math.max(z, bottom);
  }
  return { left, top, right, bottom };
}

function intersects(a: Bounds, b: Bounds) {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}

function contains(bounds: Bounds, [x, z]: Point) {
  return bounds.left <= x && x <= bounds.right && bounds.top <= z && z <= bounds.bottom;
}

function screenPath(lines: Point[][]) {
  const path = new Path2D();
  for (const points of lines) {
    path.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) path.lineTo(...points[i]);
  }
  return path;
}

export class TransitMapLayer {
  private readonly chunks: RouteChunk[] = [];
  private readonly stops: BusStop[];
  private cached?: { x: number; z: number; scale: number; width: number; height: number;
    complete: Path2D; partial: Path2D; stops: ProjectedStop[] };

  constructor(network: PublicTransitNetwork) {
    const routesByStop = new Map<string, Set<string>>();
    for (const route of network.routes) {
      if ((route.mode !== 'bus' && route.mode !== 'minibus') || route.path.length < 2) continue;
      for (let i = 0; i < route.path.length - 1; i += CHUNK_SIZE - 1) {
        const points = route.path.slice(i, i + CHUNK_SIZE);
        this.chunks.push({ points, bounds: boundsOf(points), partial: route.partial });
      }
      for (const id of route.stopIds) {
        let refs = routesByStop.get(id);
        if (!refs) routesByStop.set(id, refs = new Set());
        if (route.ref) refs.add(route.ref);
      }
    }
    this.stops = [];
    for (const stop of network.stops) {
      const refs = routesByStop.get(stop.id);
      const busPlatform = (stop.kind === 'platform' || stop.kind === 'bus_station') &&
        (stop.modes.includes('bus') || stop.modes.includes('minibus'));
      if (!refs && !busPlatform) continue;
      this.stops.push({ position: stop.position, name: stop.name, refs: [...(refs ?? [])].sort() });
    }
  }

  get available() { return this.chunks.length > 0; }

  project(view: View): Frame {
    const { width, height, scale } = view;
    const bounds = boundsOf([view.unproject([-4, -4]), view.unproject([width + 4, height + 4])]);
    const complete: Point[][] = [], partial: Point[][] = [];
    for (const chunk of this.chunks) {
      if (!intersects(chunk.bounds, bounds)) continue;
      const lines = chunk.partial ? partial : complete;
      lines.push(chunk.points.map(view.project));
    }
    const stops: ProjectedStop[] = [];
    if (scale >= STOP_MARKERS_SCALE) {
      for (const stop of this.stops) {
        if (!contains(bounds, stop.position)) continue;
        const refs = stop.refs.slice(0, 3).join(', ');
        const label = scale < STOP_LABELS_SCALE ? '' : [stop.name, refs].filter(Boolean).join(' · ');
        stops.push({ point: view.project(stop.position), label });
      }
    }
    return { complete, partial, stops };
  }

  paint(context: CanvasRenderingContext2D, view: View, avoid: readonly Point[]) {
    const { center: [x, z], scale, width, height } = view;
    let frame = this.cached;
    if (!frame || frame.x !== x || frame.z !== z || frame.scale !== scale ||
      frame.width !== width || frame.height !== height) {
      const projected = this.project(view);
      frame = this.cached = { x, z, scale, width, height, stops: projected.stops,
        complete: screenPath(projected.complete), partial: screenPath(projected.partial) };
    }
    context.save();
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.lineWidth = scale >= STOP_MARKERS_SCALE ? 2.6 : 1.4;
    context.strokeStyle = '#ffbe68';
    context.setLineDash([4, 3]);
    context.globalAlpha = 0.74;
    context.stroke(frame.partial);
    context.setLineDash([]);
    context.globalAlpha = 0.94;
    context.stroke(frame.complete);
    context.globalAlpha = 1;
    context.font = '600 11px sans-serif';
    context.textAlign = 'left';
    context.textBaseline = 'middle';
    context.beginPath();
    for (const { point: [sx, sy] } of frame.stops) {
      context.moveTo(sx + 2.6, sy);
      context.arc(sx, sy, 2.6, 0, Math.PI * 2);
    }
    context.strokeStyle = '#27221b';
    context.lineWidth = 1.8;
    context.stroke();
    context.fillStyle = '#ffe0ab';
    context.fill();
    const occupied: Bounds[] = avoid.map(([sx, sy]) => ({
      left: sx - 13, top: sy - 13, right: sx + 13, bottom: sy + 13,
    }));
    let labels = 0;
    for (const { point: [sx, sy], label } of frame.stops) {
      if (labels >= MAX_LABELS) break;
      if (!label || sx < 6 || sy < 24 || sy > height - 24) continue;
      const area = { left: sx + 3, right: sx + 10 + context.measureText(label).width, top: sy - 8, bottom: sy + 8 };
      if (area.right > width - 7 || occupied.some(box => intersects(area, box))) continue;
      context.lineWidth = 3.5;
      context.strokeText(label, sx + 6, sy);
      context.fillText(label, sx + 6, sy);
      occupied.push(area);
      labels++;
    }
    context.restore();
  }
}
