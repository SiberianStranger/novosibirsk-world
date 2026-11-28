// Opt-in for this development machine only. No checks in the shipped game.
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
module.exports = function admit(label) {
  const root = path.resolve(__dirname, '../..');
  if (process.platform !== 'win32' || process.env.NSK_RESOURCE_JOB ||
      !fs.existsSync(path.join(root, 'local/qa/host-policy.json'))) return;
  const guard = path.join(__dirname, 'host_budget.py');
  const result = spawnSync('python', ['-I', '-S', guard, 'run', label, '--', process.execPath, ...process.argv.slice(1)], {stdio:'inherit'});
  if (result.error) console.error(result.error.message);
  process.exit(result.status ?? 1);
};
