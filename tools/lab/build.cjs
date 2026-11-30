require('./local-admission.cjs')('web-build');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
for (const [script, args] of [
  ['node_modules/typescript/bin/tsc', ['--noEmit']],
  ['node_modules/vite/bin/vite.js', ['build', '--config', process.argv[2] ?? 'vite.config.ts']]
]) {
  const result = spawnSync(process.execPath, [path.resolve(script), ...args], {stdio:'inherit'});
  if (result.error) console.error(result.error.message);
  if (result.status !== 0) process.exit(result.status ?? 1);
}
