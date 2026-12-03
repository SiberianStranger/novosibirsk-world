import type { FrameSample } from './frame-profile';
import type { createSessionJournal } from './session-journal';

const frameLimits = [4, 8, 12, 16, 17, 20, 25, 33, 40, 50, 67, 100, 150, 250, 500, 1000, 2000];
const eventLimit = 512, firstEvents = 48, stateLimit = 480, phaseLimit = 48;
type Fields = Record<string, string | number | boolean | null>;
type EventKind = 'startup' | 'loading' | 'settings' | 'phase' | 'visibility' | 'save' | 'atlas' | 'stream'
  | 'physics' | 'traffic' | 'error' | 'unhandled-rejection' | 'webgl' | 'debug-action';

function distribution() {
  const bins = frameLimits.map(() => 0).concat(0);
  let count = 0, total = 0, minimum = Infinity, maximum = -Infinity;
  return {
    add(value: number) {
      if (!Number.isFinite(value) || value < 0) return;
      count++;
      total += value;
      minimum = Math.min(minimum, value);
      maximum = Math.max(maximum, value);
      let index = 0;
      while (index < frameLimits.length && value > frameLimits[index]) index++;
      bins[index]++;
    },
    report() {
      const quantile = (portion: number) => {
        if (!count) return null;
        const rank = Math.ceil(count * portion);
        let seen = 0;
        for (let i = 0; i < bins.length; i++) {
          seen += bins[i];
          if (seen >= rank) return Math.min(maximum, frameLimits[i] ?? maximum);
        }
        return maximum;
      };
      return { count, total, mean: count ? total / count : null, min: count ? minimum : null,
        max: count ? maximum : null, p50Upper: quantile(.5), p95Upper: quantile(.95), p99Upper: quantile(.99),
        bins: [...bins] };
    },
  };
}

export function createSessionLog(build: Fields, device: Fields, now = () => performance.now(), journal?: ReturnType<typeof createSessionJournal>) {
  const startedAt = new Date().toISOString(), began = now();
  const time = () => Math.round(now() - began);
  const ticks = { total: 0, restores: 0 };
  const intervals = distribution(), gameplayIntervals = distribution(), frameCpu = distribution(), gpu = distribution();
  const phases = new Map<string, ReturnType<typeof distribution>>();
  let untrackedPhases = 0, renderedSamples = 0, phaseFrames = 0;
  const recentFrameTimes = new Float64Array(60);
  let recentFrameCount = 0, recentFrameIndex = 0, recentFrameTotal = 0, previousFrame: number | undefined;
  let previousPlaying = false;
  const resetFps = () => {
    recentFrameTimes.fill(0);
    recentFrameCount = recentFrameIndex = recentFrameTotal = 0;
  };
  const fps = () => recentFrameTotal > 0 ? 1000 * recentFrameCount / recentFrameTotal : null;
  const events: { sequence: number; atMs: number; kind: EventKind; data: Fields }[] = [];
  const counts: Partial<Record<EventKind, number>> = {};
  const operations = new Map<string, number>();
  let untrackedOperations = 0;
  let eventTotal = 0, eventCursor = firstEvents;
  const states: { sequence: number; atMs: number; data: Fields }[] = [];
  let stateInterval = 1000, lastState = -Infinity, stateDrops = 0;
  let sequence = 0, lastJournalState = -Infinity, lastSummary = -Infinity, lastFlush = 0;
  let renderer: Fields = {};
  let finalState: Fields = {};
  const renderWork = { calls: 0, triangles: 0, textures: 0, geometries: 0, tiles: 0 };
  const log = {
    frame(timestamp: number, playing: boolean) {
      if (playing && !previousPlaying) resetFps();
      if (previousFrame !== undefined && timestamp > previousFrame) {
        const elapsed = timestamp - previousFrame;
        intervals.add(elapsed);
        if (playing && previousPlaying) {
          gameplayIntervals.add(elapsed);
          recentFrameTotal += elapsed - recentFrameTimes[recentFrameIndex];
          recentFrameTimes[recentFrameIndex] = elapsed;
          recentFrameIndex = (recentFrameIndex + 1) % recentFrameTimes.length;
          recentFrameCount = Math.min(recentFrameTimes.length, recentFrameCount + 1);
        }
      }
      previousFrame = timestamp;
      previousPlaying = playing;
    },
    breakFrames() {
      previousFrame = undefined;
      previousPlaying = false;
      resetFps();
    },
    fps,
    tick() { ticks.total++; },
    restored() { ticks.restores++; },
    profile(sample: FrameSample) {
      frameCpu.add(sample.cpu);
      phaseFrames++;
      for (const [name, value] of Object.entries(sample.phases)) {
        let timing = phases.get(name);
        if (!timing && phases.size < phaseLimit) {
          timing = distribution();
          phases.set(name, timing);
        }
        if (timing) timing.add(value);
        else untrackedPhases++;
      }
      if (sample.render) {
        renderedSamples++;
        for (const key of Object.keys(renderWork) as (keyof typeof renderWork)[]) renderWork[key] += sample.render[key];
      }
    },
    gpu: gpu.add,
    setRenderer(fields: Fields) { renderer = fields; },
    event(kind: EventKind, data: Fields = {}) {
      eventTotal++;
      counts[kind] = (counts[kind] ?? 0) + 1;
      if (typeof data.action === 'string') {
        const key = kind + '/' + data.action;
        if (operations.has(key) || operations.size < 96) operations.set(key, (operations.get(key) ?? 0) + 1);
        else untrackedOperations++;
      }
      const entry = { sequence: sequence++, atMs: time(), kind, data };
      journal?.append({ sequence: entry.sequence, atMs: entry.atMs, channel: 'event', value: entry });
      if (events.length < eventLimit) events.push(entry);
      else {
        events[eventCursor] = entry;
        eventCursor++;
        if (eventCursor === eventLimit) eventCursor = firstEvents;
      }
    },
    wantsState: (timestamp: number) => journal
      ? timestamp - began - lastJournalState >= 1000
      : timestamp - began - lastState >= stateInterval,
    state(data: Fields) {
      const atMs = time();
      finalState = data;
      const entry = { sequence: sequence++, atMs, data };
      if (journal && atMs - lastJournalState >= 1000) {
        lastJournalState = atMs;
        journal.append({ sequence: entry.sequence, atMs, channel: 'state', value: entry });
        if (atMs - lastSummary >= 60_000) {
          lastSummary = atMs;
          journal.append({ sequence: sequence++, atMs, channel: 'summary', value: {
            ticks: ticks.total, gameplayFrames: gameplayIntervals.report(), cpu: frameCpu.report(),
            gpu: gpu.report(), phaseFrames, renderWork: { ...renderWork }, events: eventTotal,
          } });
        }
        if (atMs - lastFlush >= 15_000) {
          lastFlush = atMs;
          void journal.flush();
        }
      }
      if (atMs - lastState < stateInterval) return;
      if (states.length >= stateLimit) {
        const original = states.length;
        for (let i = 2; i < original; i += 2) states[i / 2] = states[i];
        states.length = Math.ceil(original / 2);
        stateDrops += original - states.length;
        stateInterval *= 2;
      }
      lastState = atMs;
      states.push(entry);
    },
    report(settings: Fields, current: Fields = finalState) {
      const gameplayFrames = gameplayIntervals.report();
      const framesPerSecond = (interval: number | null) => interval ? 1000 / interval : null;
      return { schemaVersion: 1, startedAt, durationMs: time(), build, device, renderer, settings, current, ticks: { ...ticks },
        timing: { unit: 'ms', histogramUpperBounds: frameLimits, foregroundFrames: intervals.report(),
          gameplayFrames, fps: { recent: fps(), throughput: framesPerSecond(gameplayFrames.mean),
            medianLower: framesPerSecond(gameplayFrames.p50Upper), firstPercentileLower: framesPerSecond(gameplayFrames.p99Upper) },
          cpu: frameCpu.report(), gpu: gpu.report(), phaseFrames, renderedSamples, untrackedPhases,
          phases: Object.fromEntries([...phases].map(([name, timing]) => [name, timing.report()])), renderWork: { ...renderWork } },
        states: { kept: states.length, discardedWhenCoarsened: stateDrops, sampleIntervalMs: stateInterval, entries: [...states] },
        events: { total: eventTotal, retained: events.length, discarded: eventTotal - events.length,
          firstRetainedLimit: firstEvents, counts: { ...counts }, operations: Object.fromEntries(operations),
          untrackedOperations, entries: [...events].sort((a, b) => a.atMs - b.atMs) },
      };
    },
    flush: () => { void journal?.flush(); },
    async export(settings: Fields, current: Fields = finalState) {
      const through = sequence;
      const report = log.report(settings, current);
      const result = await journal?.exportRows();
      if (!result) return report;
      const eventsBySequence = new Map(report.events.entries.map(item => [item.sequence, item]));
      const statesBySequence = new Map(report.states.entries.map(item => [item.sequence, item]));
      const summaries: {atMs: number; data: unknown}[] = [];
      for (const row of result.rows) {
        if (row.sequence >= through) continue;
        if (row.channel === 'event') eventsBySequence.set(row.sequence, row.value as typeof events[number]);
        if (row.channel === 'state') statesBySequence.set(row.sequence, row.value as typeof states[number]);
        if (row.channel === 'summary') summaries.push({ atMs: row.atMs, data: row.value });
      }
      report.events.entries = [...eventsBySequence.values()].sort((a, b) => a.sequence - b.sequence);
      report.events.retained = report.events.entries.length;
      report.events.discarded = report.events.total - report.events.retained;
      report.states.entries = [...statesBySequence.values()].sort((a, b) => a.sequence - b.sequence);
      report.states.kept = report.states.entries.length;
      return { ...report, journal: { ...result.status, summaries } };
    },
  };
  return log;
}
