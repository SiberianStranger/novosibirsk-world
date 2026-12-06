const assert = require('node:assert/strict');

module.exports = async function checkSouthAtlas({begin,pause,save,writeSave,importFile,probe,evaluate,key,mouse,capture,waitFor}) {
  await begin();
  await pause();
  const {rigidWalker,vehicleDeck,...street} = (await save()).snapshot;
  await evaluate(`(() => {
    const canvas = document.getElementById('bigmap'), context = canvas.getContext('2d');
    const fillRect = context.fillRect.bind(context), fillText = context.fillText.bind(context);
    const labels = [];
    context.fillRect = (x,y,w,h) => {
      if (x === 0 && y === 0 && w === canvas.width && h === canvas.height) labels.length = 0;
      return fillRect(x,y,w,h);
    };
    context.fillText = (text,...args) => {
      if (context.fillStyle === '#f0edda') {
        const {e:x,f:y} = context.getTransform();
        labels.push({text,x,y});
      }
      return fillText(text,...args);
    };
    window.nskAtlasPaintedLabels = () => labels;
  })()`);
  for (const [label,x,z,pattern] of [
    ['bolshevistskaya',1600,2675,/Большевистская/i],
    ['berdsk',10450,16222,/Бердское/i],
  ]) {
    await importFile(await writeSave('atlas-'+label,{
      ...street,x,z,velocityX:0,velocityZ:0,jumpElapsed:0,
    }));
    await key('KeyM','m',77);
    await waitFor('open the ordinary atlas over '+label,async()=>{
      const state=await probe();
      return state.overlay==='atlas' && state.atlasFollowPlayer && Math.hypot(state.x-x,state.z-z)<2;
    }, 90000);
    await mouse('bigmap');
    const frame = async previousCenter => {
      const state = await probe();
      if (previousCenter && state.atlasCenter[0] === previousCenter[0]) return false;
      const labels = await evaluate('window.nskAtlasPaintedLabels()');
      const matches = labels.filter(entry=>pattern.test(entry.text));
      assert.ok(matches.length <= 1,JSON.stringify(matches));
      assert.equal(new Set(labels.map(entry=>entry.text)).size, labels.length,JSON.stringify(labels));
      return matches[0] && {entry:matches[0],center:state.atlasCenter,zoom:state.atlasZoom};
    };
    const checkPan = async name => {
      const before=await waitFor('the atlas paints one '+label+' label in '+name,()=>frame(),30000);
      await key('ArrowLeft','ArrowLeft',37);
      const moved=await waitFor('the unique '+label+' label follows its world position',()=>frame(before.center),30000);
      assert.ok(Math.abs(moved.entry.x-before.entry.x-54)<1 && Math.abs(moved.entry.y-before.entry.y)<1,
        JSON.stringify({before,moved}));
      await key('ArrowRight','ArrowRight',39);
      const returned=await waitFor('reverse pan restores the same anchor',()=>frame(moved.center),30000);
      assert.ok(Math.hypot(returned.entry.x-before.entry.x,returned.entry.y-before.entry.y)<1,
        JSON.stringify({before,returned}));
      await capture('south-atlas-'+label+'-'+name);
      return {before,moved,returned};
    };
    const local = await checkPan('local');
    await mouse('bigmap',{wheel:-220});
    await waitFor('zoom in on '+label,async()=>(await probe()).atlasZoom>local.before.zoom);
    const zoomed = await checkPan('zoomed');
    console.log('SOUTH_ATLAS_LABEL '+JSON.stringify({label,local,zoomed}));
    await key('KeyM','m',77);
    await pause();
  }
};
