export type LoadStage = 'startup' | 'district' | 'transit' | 'assemble' | 'assets' | 'savedSlot' | 'firstFrame';
export type LoadCounter = 'packages' | 'records' | 'textures' | 'models';
export type LoadCounts = Partial<Record<LoadCounter, { loaded: number; total: number }>>;

export function createLoadingMonitor(notify: (stage: LoadStage, counts: LoadCounts) => void, stallMs = 60_000) {
  const controller = new AbortController();
  let timer: number | undefined;
  let stage: LoadStage = 'startup';
  let counts: LoadCounts = {};
  let timedOut = false;
  let closed = false;
  const deadline = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
  });
  void deadline.catch(() => {});

  function update(nextStage: LoadStage, kind?: LoadCounter, loaded = 0, total = 0) {
    if (closed || controller.signal.aborted) return;
    if (nextStage !== stage) counts = {};
    stage = nextStage;
    if (kind && total > 0) counts[kind] = { loaded, total };
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      timedOut = true;
      controller.abort(new Error(`Startup stalled at ${stage}`));
    }, stallMs);
    notify(stage, counts);
  }

  return {
    update,
    signal: controller.signal,
    get timedOut() { return timedOut; },
    wait<T>(operation: Promise<T>) { return Promise.race([operation, deadline]); },
    cancel(reason: Error) { controller.abort(reason); },
    close() { closed = true; clearTimeout(timer); },
  };
}

export function allowLoadingPaint(): Promise<void> {
  return new Promise((resolve) => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(done);
    });
    const fallback = window.setTimeout(done, 200);
    function done() {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
      clearTimeout(fallback);
      resolve();
    }
  });
}
