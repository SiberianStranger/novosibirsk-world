const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {parseArgs} = require('node:util');
const assert = require('node:assert/strict');
const {values} = parseArgs({options:{before:{type:'string'},after:{type:'string'},out:{type:'string'},plan:{type:'string'}}});
if (!values.before || !values.after) throw Error('Expected --before and --after built game directories');
const root=path.resolve(__dirname,'../..');
const out=path.resolve(values.out??path.join(root,'local/screenshots/north-comparison'));
const capture=path.join(__dirname,'survey-capture.cjs'),plan=values.plan?path.resolve(values.plan):path.join(__dirname,'northern-survey-poses.json');
for (const variant of ['before','after']) {
  const result=spawnSync(process.execPath,[capture,'--site',path.resolve(values[variant]),'--plan',plan,'--out',path.join(out,variant)],{stdio:'inherit'});
  if(result.error)throw result.error;
  if(result.status!==0)throw Error(variant+' survey failed ('+result.status+')');
}
const read=variant=>JSON.parse(fs.readFileSync(path.join(out,variant,'poses.json'),'utf8')).views;
const before=read('before'),after=read('after');
assert.deepEqual(before.map(v=>v.id),after.map(v=>v.id));
for(let i=0;i<before.length;i++){
  const a=before[i],b=after[i];
  assert.deepEqual(a.pose,b.pose);
  assert.ok(a.render?.camera && b.render?.camera,'Missing grounded survey hook at '+a.id);
  for(let j=0;j<3;j++)assert.ok(Math.abs(a.render.camera[j]-b.render.camera[j])<.025,'Camera drift at '+a.id);
  const image=variant=>fs.readFileSync(path.join(out,variant,a.id+'.png'));
  assert.ok(!image('before').equals(image('after')),'Unchanged rendered image at '+a.id);
}
const panels=before.map((v,i)=>'<h2>'+v.id+'</h2><div><figure><figcaption>Before</figcaption><img src="before/'+v.id+
  '.png"></figure><figure><figcaption>After</figcaption><img src="after/'+after[i].id+'.png"></figure></div>');
fs.writeFileSync(path.join(out,'index.html'),'<meta charset="utf-8"><title>Northern street comparison</title><style>body{font:16px system-ui}div{display:flex}figure{margin:4px;width:50%}img{width:100%}</style>'+panels.join(''));
console.log('Verified '+before.length+' grounded camera pairs in '+out);
