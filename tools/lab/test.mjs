import admit from './local-admission.cjs';
admit('compile-test-fixtures');
const { build } = await import('esbuild');
import { mkdir, cp } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const output = 'local/qa/unit';
await mkdir(output, { recursive: true });
await cp('tests/fixtures', output + '/fixtures', { recursive: true });
for (const entry of ['tests/save.test.ts', 'tests/routes/walking.test.ts', 'tests/routes/driving.test.ts', 'tests/routes/passenger.test.ts']) {
  const name = entry.split('/').pop().replace(/\.ts$/, '.mjs');
  await build({ entryPoints: [entry], outfile: output + '/' + name, bundle: true, platform: 'node', format: 'esm' });
}
const result = spawnSync(process.execPath, ['--test', output + '/save.test.mjs', output + '/walking.test.mjs', output + '/driving.test.mjs', output + '/passenger.test.mjs'], { stdio: 'inherit' });
process.exitCode = result.status ?? 1;
