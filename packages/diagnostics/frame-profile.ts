import type { InstancedMesh, Mesh, Object3D } from 'three';

export interface FrameSample {
  interval: number;
  cpu: number;
  phases: Record<string, number>;
  ticks: number;
  render?: { calls: number; triangles: number; textures: number; geometries: number; tiles: number };
  gpu?: number;
  sessionSample?: true;
}

let census: Map<string, { calls: number; triangles: number }> | undefined;
let censusRequested = false;

let samples: FrameSample[] | undefined;
let frame: FrameSample | undefined;
let sessionSink: { profile(sample: FrameSample): void; gpu?(milliseconds: number): void } | undefined;
let sessionSampleAt = -Infinity;
let began = 0;
let lastTimestamp: number | undefined;

export const frameProfile = {
  setSessionSink(sink?: typeof sessionSink) {
    sessionSink = sink;
    sessionSampleAt = -Infinity;
  },
  start() {
    frame = undefined;
    lastTimestamp = undefined;
    samples = [];
  },
  finish() {
    const result = samples ?? [];
    frame = samples = undefined;
    return result;
  },
  begin(timestamp: number) {
    const sessionSample = Boolean(sessionSink && timestamp - sessionSampleAt >= 500);
    if (!sessionSample && (!samples || samples.length >= 18000)) return;
    if (sessionSample) sessionSampleAt = timestamp;
    began = performance.now();
    frame = { interval: lastTimestamp === undefined ? 0 : timestamp - lastTimestamp, cpu: 0, phases: {}, ticks: 0 };
    if (sessionSample) frame.sessionSample = true;
    lastTimestamp = timestamp;
  },
  end() {
    if (!frame) return;
    frame.cpu = performance.now() - began;
    if (samples && samples.length < 18000) samples.push(frame);
    if (frame.sessionSample) sessionSink?.profile(frame);
    frame = undefined;
  },
  stamp: () => frame ? performance.now() : undefined,
  record(name: string, start: number | undefined) {
    if (frame && start !== undefined)
      frame.phases[name] = (frame.phases[name] ?? 0) + performance.now() - start;
  },
  tick() {
    if (frame) frame.ticks++;
  },
  current: () => frame,
  requestCensus() {
    census = undefined;
    censusRequested = true;
  },
  readCensus: () => census && [...census].sort((a, b) => b[1].triangles - a[1].triangles),
};

export function observeDrawCalls(scene: Object3D) {
  if (!censusRequested) return;
  censusRequested = false;
  const totals = new Map<string, { calls: number; triangles: number }>();
  const callbacks = new Map<Mesh, Mesh['onBeforeRender']>();
  scene.traverseVisible(node => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    const previous = mesh.onBeforeRender;
    callbacks.set(mesh, previous);
    let name = mesh.geometry.type;
    for (let group: Object3D | null = mesh; group && group !== scene; group = group.parent)
      if (group.name) { name = group.name; break; }
    mesh.onBeforeRender = function (...args) {
      previous.apply(this, args);
      const [, , , geometry, , rawGroup] = args;
      const group = rawGroup && "start" in rawGroup ? rawGroup as unknown as { start: number; count: number } : undefined;
      const end = Math.min(geometry.drawRange.start + geometry.drawRange.count,
        group ? group.start + group.count : geometry.index?.count ?? geometry.attributes.position.count);
      const start = Math.max(geometry.drawRange.start, group?.start ?? 0);
      const instances = (mesh as InstancedMesh).isInstancedMesh ? (mesh as InstancedMesh).count : 1;
      if (instances === 0 || end <= start) return;
      const total = totals.get(name) ?? { calls: 0, triangles: 0 };
      total.calls++;
      total.triangles += Math.floor((end - start) / 3) * instances;
      totals.set(name, total);
    };
  });
  return () => {
    for (const [mesh, callback] of callbacks) mesh.onBeforeRender = callback;
    census = totals;
  };
}

export function createGpuTimer(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  if (!('beginQuery' in gl)) return undefined;
  const extension = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!extension) return undefined;
  const pending: { frame: FrameSample; query: WebGLQuery }[] = [];
  let active: typeof pending[number] | undefined;
  return {
    begin(sample: FrameSample) {
      if (gl.getParameter(extension.GPU_DISJOINT_EXT)) {
        for (const { query } of pending) gl.deleteQuery(query);
        pending.length = 0;
        return;
      }
      while (pending.length && gl.getQueryParameter(pending[0].query, gl.QUERY_RESULT_AVAILABLE)) {
        const { frame: measured, query } = pending.shift()!;
        measured.gpu = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
        if (measured.sessionSample) sessionSink?.gpu?.(measured.gpu);
        gl.deleteQuery(query);
      }
      if (pending.length >= 4) return;
      const query = gl.createQuery();
      if (!query) return;
      active = { frame: sample, query };
      gl.beginQuery(extension.TIME_ELAPSED_EXT, query);
    },
    end() {
      if (!active) return;
      gl.endQuery(extension.TIME_ELAPSED_EXT);
      pending.push(active);
      active = undefined;
    },
  };
}
