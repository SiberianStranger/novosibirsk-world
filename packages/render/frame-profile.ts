interface Sample {
  interval: number;
  cpu: number;
  phases: Record<string, number>;
  ticks: number;
  render?: { calls: number; triangles: number; textures: number; geometries: number; tiles: number };
  gpu?: number;
}

let samples: Sample[] | undefined;
let frame: Sample | undefined;
let began = 0;
let lastTimestamp: number | undefined;

export const frameProfile = {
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
    if (!samples || samples.length >= 18000) return;
    began = performance.now();
    frame = { interval: lastTimestamp === undefined ? 0 : timestamp - lastTimestamp, cpu: 0, phases: {}, ticks: 0 };
    lastTimestamp = timestamp;
  },
  end() {
    if (!frame) return;
    frame.cpu = performance.now() - began;
    samples?.push(frame);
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
};

export function createGpuTimer(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  if (!('beginQuery' in gl)) return undefined;
  const extension = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!extension) return undefined;
  const pending: { frame: Sample; query: WebGLQuery }[] = [];
  let active: typeof pending[number] | undefined;
  return {
    begin(sample: Sample) {
      if (gl.getParameter(extension.GPU_DISJOINT_EXT)) {
        for (const { query } of pending) gl.deleteQuery(query);
        pending.length = 0;
        return;
      }
      while (pending.length && gl.getQueryParameter(pending[0].query, gl.QUERY_RESULT_AVAILABLE)) {
        const { frame: measured, query } = pending.shift()!;
        measured.gpu = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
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
