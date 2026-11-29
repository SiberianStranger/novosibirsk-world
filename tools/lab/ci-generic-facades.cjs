const assert = require('node:assert/strict');
// Shoot the same points on each street-facing wall before/after a small camera translation.
// CDP pixels are compared in memory; reference photographs and frames stay off disk.
module.exports = async function checkGenericFacades(send, evaluate) {
  const [width, height] = await evaluate('[innerWidth,innerHeight]');
  for (const [name, a, b, y0, y1] of [
    ['Krasny 104', [-446.81, -2927.46], [-459.83, -2997.38], .3, 5.8],
    ['Dusi Kovalchuk 394', [282.36, -3952.09], [345.87, -3998.09], .3, 2.82],
  ]) {
    const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz), tx = dx / length, tz = dz / length;
    const nx = tz, nz = -tx, x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
    const xyz = [];
    for (let j = 0; j < 17; j++)
      for (let i = 0; i < 69; i++) {
        const t = (i / 68 - .5) * 15.8;
        xyz.push([x + tx * t, y0 + (y1 - y0) * j / 16, z + tz * t]);
      }
    for (const side of [0, 16]) {
      const samples = [];
      for (const delta of [0, .12]) {
        const eye = [x + nx * 18 + tx * (side + delta), 3.25, z + nz * 18 + tz * (side + delta)];
        const ex = x - eye[0], ez = z - eye[2], yaw = Math.atan2(ex, -ez);
        const pitch = Math.atan2((y0 + y1) / 2 - eye[1], Math.hypot(ex, ez));
        const pose = { x: eye[0], height: eye[1], z: eye[2], heading: (yaw * 180 / Math.PI + 360) % 360, pitch: pitch * 180 / Math.PI, hfov: 62 };
        await evaluate('window.nskSetSurveyPose(' + JSON.stringify(pose) + ')');
        await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
        const f = width / (2 * Math.tan(31 * Math.PI / 180)), cos = Math.cos(pitch), sin = Math.sin(pitch);
        const pixels = xyz.map(([u, v, w]) => {
          const xx = u - eye[0], yy = v - eye[1], zz = w - eye[2], front = xx * Math.sin(yaw) - zz * Math.cos(yaw);
          const inv = f / (front * cos + yy * sin);
          return [width / 2 + inv * (xx * Math.cos(yaw) + zz * Math.sin(yaw)), height / 2 - inv * (yy * cos - front * sin)];
        });
        const xs = pixels.map(p => p[0]), ys = pixels.map(p => p[1]);
        const left = Math.floor(Math.min(...xs)) - 2, top = Math.floor(Math.min(...ys)) - 2;
        const w = Math.ceil(Math.max(...xs)) - left + 3, h = Math.ceil(Math.max(...ys)) - top + 3;
        assert.ok(left >= 0 && top >= 0 && left + w < width && top + h < height, 'Facade sample leaves viewport: ' + name);
        const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { x: left, y: top, width: w, height: h, scale: 1 } });
        const local = pixels.map(([xx, yy]) => [xx - left - .5, yy - top - .5]);
        samples.push(await evaluate(`(async()=>{
          const img=new Image();img.src="data:image/png;base64,${data}";await img.decode();
          const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
          const ctx=c.getContext('2d');ctx.drawImage(img,0,0);const p=ctx.getImageData(0,0,c.width,c.height).data;
          return ${JSON.stringify(local)}.map(([x,y])=>{
            const u=Math.floor(x),v=Math.floor(y),du=x-u,dv=y-v;
            const l=(i,j)=>{const k=4*(j*c.width+i);return (p[k]+2*p[k+1]+p[k+2])/4;};
            return (1-dv)*((1-du)*l(u,v)+du*l(u+1,v))+dv*((1-du)*l(u,v+1)+du*l(u+1,v+1));
          });
        })()`));
      }
      const [old, now] = samples, diff = old.map((v, i) => Math.abs(v - now[i])).sort((a, b) => a - b);
      const mean = diff.reduce((sum, v) => sum + v, 0) / diff.length, p90 = diff[Math.floor(.9 * diff.length)];
      const contrast = Math.max(...old) - Math.min(...old);
      console.log('Rendered facade', name, side ? 'oblique' : 'frontal', { samples: diff.length, contrast, mean, p90 });
      assert.ok(contrast > 12, 'Facade sample must include visible texture');
      assert.ok(mean < 10 && p90 < 23, 'Facade changed under a 12 cm registered camera motion: ' + name);
    }
  }
};
