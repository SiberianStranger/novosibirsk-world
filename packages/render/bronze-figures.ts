import * as THREE from 'three'

type P = [number, number, number]
type Section = [y: number, halfWidth: number, halfDepth: number, x?: number, z?: number]
type Station = [point: P, width: number, depth: number]
type Role = 'lenin' | 'worker' | 'soldier' | 'peasant' | 'torch' | 'wheat'
type Pose = { turn: number; stride: number; spread: number; shoulder: number; elbows: [P,P]; wrists: [P,P] }

// Coordinates are fractions of standing height, with +Z forward and +X to the figure's left.
const poses: Record<Role, Pose> = {
  lenin:   { turn: -.16, stride: .073, spread: .077, shoulder: .123, elbows: [[-.152,.628,.016],[.158,.638,-.008]], wrists: [[-.147,.503,.066],[.077,.735,.102]] },
  worker:  { turn: -.16, stride: .093, spread: .087, shoulder: .132, elbows: [[-.171,.628,.037],[.175,.631,-.022]], wrists: [[-.067,.650,.105],[.148,.486,.035]] },
  soldier: { turn: .08, stride: -.072, spread: .077, shoulder: .129, elbows: [[-.164,.636,-.019],[.155,.656,.042]], wrists: [[-.168,.496,-.032],[.085,.739,.107]] },
  peasant: { turn: .30, stride: .053, spread: .092, shoulder: .118, elbows: [[-.144,.604,-.009],[.162,.610,.026]], wrists: [[-.130,.479,.042],[.090,.560,.112]] },
  torch:   { turn: -.22, stride: -.098, spread: .087, shoulder: .119, elbows: [[-.202,.789,.061],[.157,.624,-.026]], wrists: [[-.218,.908,.067],[.180,.511,-.056]] },
  wheat:   { turn: .24, stride: .067, spread: .070, shoulder: .103, elbows: [[-.132,.639,.055],[.143,.606,.040]], wrists: [[-.061,.706,.095],[.018,.610,.097]] },
}

const mix = (a: P, b: P, t: number): P => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t]
const add = (a: P, x: number, y: number, z: number): P => [a[0]+x,a[1]+y,a[2]+z]
const ring = (sides: number, point: (angle: number) => P) =>
  Array.from({length:sides}, (_,i) => point(i*2*Math.PI/sides))

class Bronze {
  constructor(private readonly principal: boolean) {}

  sides(count: number) {
    return this.principal ? count : Math.max(5, Math.round(count * .72))
  }

  positions: number[] = []
  indices: number[] = []
  colors: number[] = []

  vertex(p: P, tone: number) {
    this.positions.push(...p)
    this.colors.push(tone, tone, tone)
    return this.positions.length/3-1
  }

  shell(rows: P[][], tone = 1, closed = true) {
    const n = rows[0].length
    const first = this.positions.length/3
    for (const row of rows) for (const p of row) this.vertex(p,tone)
    for (let j=0;j<rows.length-1;j++) {
      for (let i=0;i<(closed?n:n-1);i++) {
        const a=first+j*n+i, b=first+j*n+(i+1)%n
        this.indices.push(a,a+n,b, b,a+n,b+n)
      }
    }
    if (!closed) return
    for (const [j,top] of [[0,false],[rows.length-1,true]] as const) {
      const row=rows[j]
      const center: P=[0,0,0]
      for (const p of row) for(let d=0;d<3;d++) center[d]+=p[d]/n
      const c=this.vertex(center,tone)
      for(let i=0;i<n;i++) {
        const a=first+j*n+i,b=first+j*n+(i+1)%n
        this.indices.push(c,top?b:a,top?a:b)
      }
    }
  }

  loft(sections: Section[], sides=12, tone=1) {
    this.shell(sections.map(([y,w,d,x=0,z=0])=>ring(this.sides(sides),a=>[x+w*Math.cos(a),y,z+d*Math.sin(a)])),tone)
  }

  // The changing cross section follows the bend through elbow, wrist, or thumb.
  sweep(stations: Station[], sides=8, tone=1) {
    const guide = new THREE.Vector3(1,.03,.015)
    const rows=stations.map(([p,w,d],i)=>{
      const t=new THREE.Vector3(...stations[Math.min(i+1,stations.length-1)][0])
        .sub(new THREE.Vector3(...stations[Math.max(i-1,0)][0])).normalize()
      const u=guide.clone().addScaledVector(t,-guide.dot(t)).normalize()
      const v=u.clone().cross(t)
      return ring(this.sides(sides),a=>new THREE.Vector3(...p).addScaledVector(u,w*Math.cos(a)).addScaledVector(v,d*Math.sin(a)).toArray())
    })
    this.shell(rows,tone)
  }

  // A raised strip has separate illuminated and shaded faces along its centre crease.
  strip(left: P[], ridge: P[], right: P[], tone=1) {
    this.shell(left.map((p,i)=>[right[i],ridge[i],p]),tone,false)
    this.shell(left.map((p,i)=>[p,ridge[i],right[i]]),tone,false)
  }

  geometry() {
    const g=new THREE.BufferGeometry()
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.positions,3))
    g.setAttribute('color',new THREE.Float32BufferAttribute(this.colors,3))
    g.setIndex(this.indices)
    g.computeVertexNormals()
    return g
  }
}

function trousersAndShoes(b: Bronze, pose: Pose, boots: boolean) {
  for(const s of [-1,1]) {
    const x=s*pose.spread, z=s*pose.stride
    b.loft([[0,.034,.076,x,z+.033],[.010,.038,.080,x,z+.035],[.016,.038,.078,x,z+.035]],12,.73)
    b.loft([[.014,.038,.079,x,z+.035],[.030,.039,.079,x,z+.034],
      [.042,.036,.059,x,z+.021],[.061,.029,.036,x,z],[.076,.028,.029,x,z]],12,.90)
    const kneeX=x*.92, kneeZ=z*.66+.021
    b.loft([[.047,.031,.033,x,z],[.066,.042,.041,x,z],[.082,.040,.042,x,z+.003],
      [.103,.038,.035,x,z-.005],[.162,.045,.044,x*.97,z*.88-.013],
      [.218,.043,.047,kneeX,kneeZ-.009],[.260,.044,.048,kneeX,kneeZ],
      [.285,.046,.044,kneeX,kneeZ-.006],[.34,.051,.061,x*.84,z*.44],
      [.432,.061,.072,s*.059,z*.21],[.512,.063,.064,s*.052,0]],12,.92)
    if(boots) b.loft([[.047,.032,.034,x,z],[.105,.034,.034,x,z-.002],
      [.176,.043,.043,x*.97,z*.87-.009],[.197,.044,.046,x*.96,z*.80-.005]],12,.76)
  }
}

function face(b: Bronze, role: Role) {
  const bald=role==='lenin'
  b.loft([[.794,.044,.042,0,-.004],[.833,.043,.042],[.863,.037,.040,0,.010],[.891,.042,.044]],12)
  // At brow and cheek level the face is broad and planar. The socket recedes between them.
  const levels: [number,number,number,number,number][]=[
    [.849,.025,.046,-.013,.012],[.859,.040,.056,-.031,.009],[.876,.050,.059,-.045,.003],
    [.887,.054,.058,-.050,.000],[.902,.059,.059,-.053,-.002],[.914,.058,.052,-.056,-.006],
    [.928,.057,.064,-.056,.003],[.942,.056,.064,-.054,.001],[.960,.054,.058,-.051,0],
    [.975,.048,.049,-.047,0],[.988,.034,.032,-.030,0],[.994,.015,.010,-.010,0]]
  b.shell(levels.map(([y,w,front,back,cheek])=>ring(b.sides(24),a=>{
    const c=Math.cos(a),s=Math.sin(a)
    const z=s>=0 ? front*Math.pow(s,.54)+cheek*Math.sin(2*a)**2 : -back*s
    return [w*c,y,z+.010]
  })),1.12)
  b.loft([[.891,.010,.009,0,.070],[.898,.017,.012,0,.076],
    [.904,.012,.014,0,.077],[.916,.008,.011,0,.068],[.930,.007,.007,0,.064]],10,1.14)
  for(const s of [-1,1]) {
    b.loft([[.891,.004,.006,s*.054,.004],[.898,.009,.011,s*.055,.001],
      [.914,.009,.012,s*.057,0],[.922,.005,.008,s*.055,-.001]],8,1.06)
    const brow: P[]=[[s*.008,.926,.075],[s*.027,.929,.072],[s*.045,.925,.064]]
    b.sweep(brow.map((p,i)=>[p,i===1?.004:.002,.0035]),6,.92)
    b.sweep([[[s*.011,.915,.065],.002,.002],[[s*.030,.917,.063],.003,.003],[[s*.041,.916,.061],.0015,.002]],6,.81)
  }
  if(bald) {
    for(const s of [-1,1]) b.sweep([[[s*.002,.889,.071],.004,.003],[[s*.012,.887,.070],.005,.004],
      [[s*.024,.881,.065],.002,.002]],7,.80)
    b.loft([[.843,.008,.005,0,.051],[.852,.020,.010,0,.053],[.863,.025,.008,0,.058],
      [.869,.018,.005,0,.064]],10,.86)
  } else if(role==='soldier'||role==='peasant') {
    const visor=role==='soldier'
    b.loft([[.938,.058,.059,0,.009],[.948,.062,.061,0,.009],
      [.955,.069,.068,.002,.010],[visor?.978:.966,visor?.069:.065,.064,.005,.006],[visor?.990:.976,.048,.048,.006,-.001]],14,.85)
    b.loft([[.940,.042,.028,0,.063],[.944,.049,.034,0,.062],
      [.948,.044,.028,0,.061+(visor?.006:0)]],12,.76)
  } else {
    b.loft([[.939,.055,.061,0,.001],[.954,.061,.065,-.003,.002],
      [.979,.053,.054,-.006,.000],[.995,.022,.023,-.011,-.002]],12,.85)
    if(role==='wheat') b.loft([[.865,.018,.015,0,-.055],[.892,.035,.028,0,-.059],
      [.917,.035,.029,0,-.057],[.935,.021,.020,0,-.056]],10,.81)
  }
}

function jacket(b: Bronze, role: Role, pose: Pose) {
  const woman=role==='wheat', w=pose.shoulder
  b.loft([[.443,w*.90,.079],[.472,w*.92,.080],[.520,w*.88,.080],
    [.586,w*(woman?.64:.80),.072],[.647,w*.85,.084,0,.002],[.705,w*.98,.099,0,.001],
    [.755,w*1.03,.093],[.782,w*1.03,.079],[.803,w*.85,.065],
    [.822,.046,.045,0,.003]],16)
  if (role==='peasant') b.loft([[.398,.106,.085,0,-.002],[.438,.105,.084],
    [.510,.099,.082],[.578,.094,.078]],12,.96)
  if (role==='soldier') {
    const edge: P[]=[[.088,.789,.063],[.063,.743,.086],[.014,.675,.094],[-.049,.598,.072],[-.079,.566,.052]]
    b.strip(edge,edge.map(p=>add(p,-.006,.001,.004)),edge.map(p=>add(p,-.013,0,0)),.78)
  }
  if(woman) b.loft([[.216,.145,.108,.010,-.010],[.248,.142,.108,.007,-.012],[.351,.119,.095],
    [.475,.099,.082],[.549,.087,.073]],16,.94)
  if(role==='soldier'||role==='peasant') b.loft([[.566,w*.86,.077],[.588,w*.83,.077]],16,.76)
  for(const s of [-1,1]) {
    const collar = role==='lenin'
    const edges: P[]=[[s*.031,.824,.037],[s*(collar?.095:.072),.799,.055],[s*.077,.769,.074],
      [s*(collar?.085:.060),.756,.078],[s*.010,collar?.637:.728,collar?.090:.102]]
    const inner: P[]=[[s*.025,.822,.047],[s*.029,.801,.068],[s*.031,.769,.090],
      [s*.027,.750,.096],[s*.009,collar?.636:.727,collar?.090:.102]]
    b.strip(edges,edges.map((p,i)=>add(mix(p,inner[i],.45),0,0,.007)),inner,1.13)
  }
  b.sweep([[[.002,.476,.078],.002,.002],[[.003,.578,.074],.003,.002],
    [[.004,.648,.087],.0025,.002]],6,.80)
  if(role==='lenin') b.loft([[.724,.004,.003,0,.101],[.761,.010,.005,0,.096],
    [.792,.005,.004,0,.079],[.806,.009,.004,0,.066]],8,.69)
}

function windblownCoat(b: Bronze) {
  // Open front edges frame the visible suit. The downwind hem rises and spreads at one side.
  const rows: P[][]=[]
  for(const [y,w,d,drift] of [[.263,.223,.147,1],[.303,.215,.145,.90],[.413,.193,.127,.69],
    [.535,.158,.110,.45],[.652,.139,.102,.21],[.755,.140,.091,.06],[.789,.132,.082,.025],[.817,.070,.060,0]]) {
    const row: P[]=[]
    for(let i=0;i<=32;i++) {
      const t=i/32
      const angle=1.04+t*(Math.PI*2-2.08)
      const lateral=Math.sin(angle), forward=Math.cos(angle)
      const fold=(.010+.012*drift)*Math.sin(7*angle+.5*drift)
      const wind=drift*(.42+.58*Math.max(0,-lateral))
      row.push([lateral*(w+fold)-.124*wind,
        y+drift*(.085*Math.max(0,-lateral)+.027*Math.sin(3*angle)+.011*Math.cos(angle)),
        forward*(d+fold)-.112*wind])
    }
    rows.push(row)
  }
  // Backward-angle winding is reversed in this parametrisation.
  b.shell(rows.map(r=>[...r].reverse()),1.04,false)
  b.shell(rows.map(r=>r.map(p=>[p[0]*.974,p[1]+.002,p[2]*.974] as P)),.77,false)
  for(const i of [0,32]) b.sweep(rows.map(r=>[r[i],.004,.005]),6,1.15)
}

function arms(b: Bronze, role: Role, pose: Pose) {
  for(const [i,s] of [-1,1].entries()) {
    const shoulder: P=[s*pose.shoulder*.88,.766,-.001]
    const elbow=pose.elbows[i], wrist=pose.wrists[i]
    const upper=mix(shoulder,elbow,.26), lower=mix(elbow,wrist,.45)
    const cuff=mix(elbow,wrist,.90)
    b.sweep([[add(shoulder,-s*.011,.023,0),.035,.040],[shoulder,.051,.054],[upper,.049,.051],
      [mix(shoulder,elbow,.70),.041,.045],[elbow,.038,.042],[lower,.037,.040],
      [cuff,.030,.032],[wrist,.030,.032]],10)
    const end=mix(elbow,wrist,1.35), knuckles=mix(wrist,end,.68)
    b.sweep([[mix(cuff,wrist,.60),.024,.023],[mix(wrist,end,.32),.026,.022],
      [knuckles,.028,.022],[end,.017,.014]],9,1.13)
    b.sweep([[mix(wrist,end,.26),.014,.012],[add(knuckles,-s*.019,.003,.008),.012,.012],
      [add(end,-s*.011,.010,.010),.007,.007]],7,1.08)
    if(role==='torch'&&i===0) {
      const handle=knuckles
      b.sweep([[add(handle,0,-.061,0),.009,.009],[add(handle,0,.083,0),.014,.014],
        [add(handle,0,.108,0),.026,.025]],9,.91)
      b.sweep([[add(handle,0,.103,0),.020,.020],[add(handle,-.007,.139,0),.030,.024],
        [add(handle,-.014,.162,-.002),.021,.018],[add(handle,-.002,.200,-.005),.002,.002]],9,1.2)
    }
  }
  if(role==='wheat') {
    for(let k=-2;k<=2;k++) {
      const root: P=[.040,.598,.101], tip: P=[-.156+.018*k,.853+.014*k,.120+.006*k]
      b.sweep([[root,.0035,.0035],[tip,.003,.003]],6,.97)
      for(let j=0;j<3;j++) {
        const stem=mix(root,tip,.78+j*.076), side=j%2?1:-1
        b.sweep([[stem,.002,.002],[add(stem,side*.008,.011,0),.008,.005],
          [add(stem,side*.010,.027,0),.001,.001]],6,1.14)
      }
    }
  }
}

export function makeBronzeFigure(role: Role, height: number) {
  const b=new Bronze(role==='lenin'), pose=poses[role]
  trousersAndShoes(b,pose,role==='soldier'||role==='peasant')
  jacket(b,role,pose)
  face(b,role)
  if(role==='lenin') windblownCoat(b)
  arms(b,role,pose)
  const g=b.geometry()
  g.rotateY(-Math.PI/2+pose.turn)
  g.scale(height,height,height)
  return g
}
