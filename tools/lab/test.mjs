const { build, stop } = await import('esbuild');
import { mkdir, cp } from 'node:fs/promises';
import { run } from 'node:test';
import { tap } from 'node:test/reporters';

const output = 'local/qa/unit';
await mkdir(output, { recursive: true });
await cp('tests/fixtures', output + '/fixtures', { recursive: true });
const entries = ['tests/perf-optimizations.test.ts', 'tests/physics-p0-fixes.test.ts', 'tests/climate-coupling.test.ts', 'tests/night-road-lights.test.ts', 'tests/building-use.test.ts', 'tests/photo-window-lighting.test.ts', 'tests/environment.test.ts', 'tests/routes/aircraft.test.ts', 'tests/save.test.ts', 'tests/session-log.test.ts', 'tests/routes/generic-buildings.test.ts', 'tests/routes/square-furniture.test.ts', 'tests/routes/northern-frontages.test.ts', 'tests/routes/centre-elevations.test.ts', 'tests/routes/academy-parking.test.ts', 'tests/routes/walking.test.ts', 'tests/routes/driving.test.ts',
  'tests/routes/people.test.ts', 'tests/routes/passenger.test.ts', 'tests/routes/metro-geometry.test.ts', 'tests/routes/dzerzhinskaya.test.ts', 'tests/routes/pedestrian-contact.test.ts', 'tests/routes/vehicle-dynamics.test.ts',
  'tests/routes/mature-anatomy.test.ts', 'tests/routes/regional-world.test.ts', 'tests/routes/rigid-world.test.ts', 'tests/routes/car-takeover.test.ts',
  'tests/routes/station-corridor.test.ts', 'tests/routes/vaz-calibration.test.ts', 'tests/routes/tram.test.ts',
  'tests/routes/tram-seat.test.ts', 'tests/routes/ob-bridges.test.ts', 'tests/routes/south-corridor.test.ts', 'tests/routes/waterfront.test.ts',
  'tests/routes/rail-infrastructure.test.ts', 'tests/routes/rail-stock.test.ts', 'tests/routes/rail-service.test.ts',
  'tests/routes/rail-boarding.test.ts', 'tests/routes/rail-native-platform.test.ts'];
const bundles = [];
for (const entry of entries) {
  const bundle = output + '/' + entry.split('/').pop().replace(/\.ts$/, '.mjs');
  await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', external: ['rapier-rigid'] });
  bundles.push(bundle);
}
stop();
const execArgv = process.env.NSK_RESOURCE_JOB ? ['--max-semi-space-size=4'] : [];
run({ files: bundles, concurrency: 1, execArgv })
  .on('test:fail', () => { process.exitCode = 1; })
  .compose(tap)
  .pipe(process.stdout);
