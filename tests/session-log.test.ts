import assert from 'node:assert/strict';
import test from 'node:test';
import { createSessionLog } from '../packages/diagnostics/session-log';
import { createSessionJournal, type JournalStorage } from '../packages/diagnostics/session-journal';
import { advanceWalker, SPRINT_DURATION, type Walker } from '../packages/simulation/walk';

test('whole-session diagnostic distributions and counters survive detail caps', () => {
  let wall = 0;
  const log = createSessionLog({ version: 'test' }, { threads: 4 }, () => wall);
  for (let i = 0; i < 1200; i++) {
    wall += 1000;
    log.frame(wall, i > 0);
    log.tick();
    log.state({ tick: i });
    log.event('stream', { action: i % 2 ? 'loaded' : 'retry', tile: 'r0_0' });
  }
  log.profile({ interval: 16, cpu: 12, phases: { simulation: 3 }, ticks: 2 });
  log.gpu(5);
  log.breakFrames();
  wall += 90_000;
  log.frame(wall, true);
  log.restored();
  const report = log.report({ debug: true });
  assert.equal(report.timing.foregroundFrames.count, 1199);
  assert.equal(report.timing.gameplayFrames.count, 1198);
  assert.equal(report.timing.foregroundFrames.max, 1000);
  assert.equal(report.timing.phases.simulation.mean, 3);
  assert.equal(report.timing.gpu.mean, 5);
  assert.equal(report.events.operations['stream/retry'], 600);
  assert.equal(report.events.total, 1200);
  assert.equal(report.events.retained, 512);
  assert.equal(report.events.entries[0].atMs, 1000);
  assert.equal(report.events.entries.at(-1)?.atMs, 1_200_000);
  assert.ok(report.states.kept <= 480 && report.states.discardedWhenCoarsened > 0);
  assert.equal(report.states.entries[0].data.tick, 0);
  assert.equal(report.current.tick, 1199);
  assert.deepEqual(report.ticks, { total: 1200, restores: 1 });
});

test('unlimited sprint refreshes only while its explicit input is present', () => {
  const player = { cameraYaw: 0, tick: 0, jumpElapsed: 0, sprintRemaining: 0, sprintRecovery: 7 } as Walker;
  const movement = { side: 0, forward: 1, turn: 0, run: true };
  for (let i = 0; i < 1800; i++) advanceWalker(player, { ...movement, unlimitedSprint: true }, 1 / 60);
  assert.equal(player.sprintRemaining, SPRINT_DURATION);
  assert.equal(player.sprintRecovery, 0);
  for (let i = 0; i < 930; i++) advanceWalker(player, movement, 1 / 60);
  assert.equal(player.sprintRemaining, 0);
  assert.ok(player.sprintRecovery > 0);
});

test('journal export retains full chronology across the in-memory cap and a toggle', async () => {
  const chunks: Parameters<JournalStorage['write']>[0][] = [];
  let clock = 0;
  const journal = createSessionJournal('test', {
    async write(chunk) { chunks.push(chunk); },
    async read() { return chunks; },
  });
  const log = createSessionLog({}, {}, () => clock, journal);
  log.event('startup', { action: 'boot' });
  for (let i = 0; i < 1200; i++) {
    clock += 1300;
    log.event('stream', { action: i % 2 ? 'request' : 'loaded', index: i });
    log.state({ tick: i });
    if (i % 100 === 0) { await journal.flush(); }
  }
  log.event('settings', { action: 'debug', enabled: true });
  const report = await log.export({ debug: true });
  assert.equal(report.events.retained, 1202);
  assert.equal(report.events.discarded, 0);
  assert.equal(report.events.entries[0].kind, 'startup');
  assert.equal(report.events.entries.at(-1)?.data.enabled, true);
  assert.equal(report.states.kept, 1200);
  assert.ok(report.journal && report.journal.summaries.length > 10);
  assert.equal(report.journal.failure, null);
});

test('quota failure retains fallback records and makes truncation explicit', async () => {
  const chunks: Parameters<JournalStorage['write']>[0][] = [];
  const journal = createSessionJournal('test', {
    async write(chunk) {
      if (chunks.length) throw new DOMException('full', 'QuotaExceededError');
      chunks.push(chunk);
    },
    async read() { return chunks; },
  });
  const log = createSessionLog({}, {}, () => 0, journal);
  for (let i = 0; i < 600; i++) log.event('stream', { index: i });
  const report = await log.export({ debug: true });
  assert.equal(report.events.total, 600);
  assert.equal(report.events.entries[0].data.index, 0);
  assert.equal(report.events.entries.at(-1)?.data.index, 599);
  assert.equal(report.journal?.failure, 'quota');
  assert.ok(report.events.discarded > 0 && report.journal.lostRows > 0);
});
