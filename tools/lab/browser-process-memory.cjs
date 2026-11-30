const fs = require('node:fs/promises');
const execFile = require('node:util').promisify(require('node:child_process').execFile);

// Proportional set size counts each shared resident page in proportion to its process mappings.
async function processTreeMemory(browserPid) {
  if (process.platform !== 'linux') return null;
  const parents = new Map();
  const processes = (await fs.readdir('/proc')).filter(name => /^\d+$/.test(name));
  await Promise.all(processes.map(async name => {
    try {
      const stat = await fs.readFile('/proc/' + name + '/stat', 'utf8');
      const tail = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      parents.set(Number(name), Number(tail[1]));
    } catch (error) {
      if (!['ENOENT','ESRCH','EACCES'].includes(error.code)) throw error;
    }
  }));
  const member = pid => {
    for (let p=pid; p && parents.has(p); p=parents.get(p)) if (p===browserPid) return true;
    return false;
  };
  let pssKiB=0, rssKiB=0, count=0;
  for (const pid of parents.keys()) {
    if (!member(pid)) continue;
    try {
      const accounting='/proc/'+pid+'/smaps_rollup';
      let text;
      try {
        text=await fs.readFile(accounting,'utf8');
      } catch(error) {
        if(error.code!=='EACCES' || process.env.GITHUB_ACTIONS!=='true') throw error;
        // A sandboxed renderer may mark itself non-dumpable. Read only kernel accounting
        // for this confirmed Chrome descendant on the disposable hosted Linux runner.
        try { text=(await execFile('sudo',['-n','cat',accounting])).stdout; }
        catch (readError) {
          try { await fs.access('/proc/'+pid); } catch { continue; }
          throw readError;
        }
      }
      const pss=/^Pss:\s+(\d+) kB$/m.exec(text), rss=/^Rss:\s+(\d+) kB$/m.exec(text);
      if (!pss || !rss) throw new Error('Missing Linux memory counters for '+pid);
      pssKiB+=Number(pss[1]);rssKiB+=Number(rss[1]);count++;
    } catch (error) {
      if (!['ENOENT','ESRCH'].includes(error.code)) throw error;
    }
  }
  return count ? {pssKiB,rssKiB,processes:count} : null;
}

function trackProcessTree(browserPid) {
  let peak=0,samples=0,missedSamples=0,inflight,lastError;
  function sample() {
    if (!inflight) inflight=processTreeMemory(browserPid).then(result=>{
      if (result) {peak=Math.max(peak,result.pssKiB);samples++;}
      else if (process.platform === 'linux') missedSamples++;
    }).catch(error=>{lastError=error;}).finally(()=>{inflight=undefined;});
    return inflight;
  }
  const timer=setInterval(sample,1500);
  void sample();
  return {
    async report() {
      await sample();
      if (lastError) throw lastError;
      if (process.platform === 'linux' && samples < 2) throw new Error('Insufficient browser process memory samples');
      return {peakKiB:peak,samples,missedSamples};
    },
    stop() {clearInterval(timer);},
  };
}

module.exports = { trackProcessTree };
