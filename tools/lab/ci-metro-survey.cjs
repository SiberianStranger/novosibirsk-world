const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const plan = require('./metro-survey-poses.json');

module.exports = async function checkMetroSurvey(send, evaluate) {
  const hashes = new Set();
  const poses = plan.poses;
  for (const { id, sweep, ...pose } of poses) {
    await evaluate('window.nskSetSurveyPose(' + JSON.stringify(pose) + ')', 60000);
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    const { data } = await send('Page.captureScreenshot', { format: 'png' }, 60000);
    const bytes = Buffer.from(data, 'base64');
    assert.ok(bytes.length > 12000, `Empty metro survey frame ${id}`);
    hashes.add(createHash('sha256').update(bytes).digest('hex'));
    if (process.env.NSK_BROWSER_CAPTURES) {
      await fs.mkdir(process.env.NSK_BROWSER_CAPTURES, { recursive: true });
      await fs.writeFile(path.join(process.env.NSK_BROWSER_CAPTURES, `metro-${id}.png`), bytes);
    }
  }
  assert.equal(hashes.size, poses.length, 'The two halls, murals, side views and coach must have distinct frames');
  console.log(`Captured ${hashes.size} distinct metro hall, coach and street entrance WebGL views`);
};
