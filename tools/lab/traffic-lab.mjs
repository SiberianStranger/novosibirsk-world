import { mkdir, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { build, stop } from 'esbuild';

const directory = 'local/qa/traffic';
await mkdir(directory, { recursive: true });
const bundle = directory + '/traffic-' + process.pid + '.mjs';
try {
  await build({ entryPoints: ['tools/lab/traffic-lab.ts'], outfile: bundle, bundle: true,
    platform: 'node', format: 'esm', external: ['rapier-rigid'], logLevel: 'warning' });
  stop();
  const processResult = spawnSync(process.execPath, [bundle, ...process.argv.slice(2)], { stdio: 'inherit' });
  if (processResult.error) throw processResult.error;
  process.exitCode = processResult.status ?? 1;
} finally {
  await rm(bundle, { force: true });
}
