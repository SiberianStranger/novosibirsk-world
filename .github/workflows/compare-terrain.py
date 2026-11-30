from pathlib import Path
import subprocess
p=Path('packages/world/regional-tile.ts')
base=p.read_text();anchor='\n  }\n\n  private resolveOverpasses'
for mode in ['base','fade2','fade3','fade4','first','sign','grade','hybrid']:
    snippets={
      'base':'',
      'first':"this.heights[i]=d===1?raw[i]:this.heights[i];",
      'sign':"const delta=raw[i]-raw[i-stride],center=this.heights[i-stride];this.heights[i]=clamp(this.heights[i],center+Math.min(0,delta)-.1,center+Math.max(0,delta)+.1);",
      'grade':"const limit=Math.abs(raw[i]-raw[i-stride])+.1,center=this.heights[i-stride];this.heights[i]=clamp(this.heights[i],center-limit,center+limit);",
      'hybrid':"const limit=Math.abs(raw[i]-raw[i-stride])+.1,center=this.heights[i-stride];if(Math.abs(this.heights[i]-center)>limit){const t=Math.min(1,d/4);this.heights[i]=raw[i]+t*(this.heights[i]-raw[i]);}",
    }
    if mode.startswith('fade'):
      width=int(mode[-1])
      code=f"for(let row=1;row<count-1;row++)for(let col=1;col<count-1;col++){{const d=Math.min(row,col,count-1-row,count-1-col),i=row*count+col,t=Math.min(1,d/{width});this.heights[i]=raw[i]+t*t*(3-2*t)*(this.heights[i]-raw[i]);}}"
    elif mode=='base':code=''
    else:code="for(let v=1;v<count-1;v++)for(const [edge,stride] of [[v*count,1],[v*count+count-1,-1],[v,count],[(count-1)*count+v,-count]])for(let d=1;d<4;d++){const i=edge+d*stride;if(!builtUp[i])continue;"+snippets[mode]+"}"
    p.write_text(base.replace(anchor,'\n'+code+anchor,1))
    subprocess.run(['npx','esbuild','tests/routes/regional-world.test.ts','--bundle','--platform=node','--format=esm','--external:rapier-rigid','--outfile=.terrain-check.mjs'],check=True,stdout=subprocess.DEVNULL)
    out=subprocess.run(['node','--test','--test-name-pattern=north city streets|conditioned urban seam','--test-reporter=spec','.terrain-check.mjs'],capture_output=True,text=True)
    for l in out.stdout.splitlines():
      if 'worstAddedKink' in l or '"grade":' in l:
        print(mode,l[:210],flush=True)
p.write_text(base)
