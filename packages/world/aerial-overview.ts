export const overviewStep = 512;
export const overviewCells = 64;
export const overviewSize = overviewStep * overviewCells;
export const overviewHeightBytes = (overviewCells + 1) ** 2 * 2;
export const overviewSilhouetteOffset = overviewHeightBytes + overviewCells ** 2 + 2;
export const overviewSilhouetteBytes = 8;
export const overviewSilhouetteLimit = 512;
export const overviewHydroSide = 64;
export const overviewHydroRecord = 1+overviewHydroSide**2/4;
const sha256 = /^[0-9a-f]{64}$/;

export type OverviewPage = { x:number; z:number; buffer:ArrayBuffer; silhouettes:number; hydroTiles:number };
type Reference = { x:number; z:number; hash:string };
type Request = { controller:AbortController; result:Promise<void> };

export function aerialViewRange(height:number) {
  return Math.min(22000,1400+Math.floor(Math.max(0,height-12)*.42)*100);
}

/** Separate visual data. Overview pages never provide collision or navigation. */
export class AerialOverview {
  readonly resident = new Map<string,OverviewPage>();
  readonly metrics = { fetched:0, fetchedBytes:0, peakResidentBytes:0,
    evictions:0, cancellations:0, failures:0, peakResident:0, peakInFlight:0 };
  private index?: Map<string,Reference>;
  private loading?: Promise<void>;
  private indexRequest?: AbortController;
  private focus?: {x:number;z:number;radius:number};
  private positionKey='';
  private nextRetry = 0;
  private jobs = new Map<string,Request>();
  private wanted = new Set<string>();
  private retry = new Map<string,number>();

  constructor(private url:URL,private get:typeof fetch) {}

  private async fetchIndex(signal:AbortSignal) {
    const get=this.get;
    const response=await get(this.url,{signal,cache:'no-cache'});
    if (!response.ok) throw new Error('Aerial overview index HTTP '+response.status);
    const {schemaVersion, step, cells, pages}=await response.json();
    if (schemaVersion!==3 || step!==overviewStep || cells!==overviewCells || !Array.isArray(pages) || pages.length>350)
      throw new Error('Invalid aerial overview index');
    const rows=new Map<string,Reference>();
    for (const [x,z,hash] of pages) {
      const id=`q${x}_${z}`;
      if (!Number.isSafeInteger(x) || !Number.isSafeInteger(z) || !sha256.test(hash) || rows.has(id))
        throw new Error('Invalid aerial overview page');
      rows.set(id,{x,z,hash});
    }
    signal.throwIfAborted();
    this.index=rows;
  }

  private trim() {
    for (const [id,job] of this.jobs) if (!this.wanted.has(id) && !job.controller.signal.aborted) {
      job.controller.abort(); this.metrics.cancellations++;
    }
    for (const id of this.resident.keys()) if (!this.wanted.has(id)) {
      this.resident.delete(id); this.metrics.evictions++;
    }
    for (const id of this.retry.keys()) if (!this.wanted.has(id)) this.retry.delete(id);
  }

  private async load(id:string,ref:Reference,signal:AbortSignal) {
    const get=this.get;
    const response=await get(new URL(`${id}.${ref.hash.slice(0,16)}.bin`,this.url),{signal});
    if (!response.ok) throw new Error('Aerial overview HTTP '+response.status);
    const buffer=await response.arrayBuffer();
    if (buffer.byteLength<overviewSilhouetteOffset) throw new Error('Short aerial overview page');
    const view=new DataView(buffer);
    const silhouettes=view.getUint16(overviewSilhouetteOffset-2,true);
    const hydroOffset=overviewSilhouetteOffset+silhouettes*overviewSilhouetteBytes;
    if (silhouettes>overviewSilhouetteLimit || buffer.byteLength<hydroOffset+2)
      throw new Error('Invalid aerial overview length');
    const hydroTiles=view.getUint16(hydroOffset,true);
    if (hydroTiles>256 || buffer.byteLength!==hydroOffset+2+hydroTiles*overviewHydroRecord)
      throw new Error('Invalid aerial overview hydrology');
    const digest=await crypto.subtle.digest('SHA-256',buffer);
    const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    if (hash!==ref.hash) throw new Error('Aerial overview checksum');
    signal.throwIfAborted();
    this.resident.set(id,{x:ref.x*overviewSize,z:ref.z*overviewSize,buffer,silhouettes,hydroTiles});
    this.retry.delete(id);
    this.metrics.fetched++;
    this.metrics.fetchedBytes+=buffer.byteLength;
    this.metrics.peakResident=Math.max(this.metrics.peakResident,this.resident.size);
    this.metrics.peakResidentBytes=Math.max(this.metrics.peakResidentBytes,
      [...this.resident.values()].reduce((sum,page)=>sum+page.buffer.byteLength,0));
  }

  private pump() {
    for (const id of this.wanted) {
      if (this.jobs.size===2) break;
      if (this.resident.has(id) || this.jobs.has(id) || (this.retry.get(id) ?? 0)>Date.now()) continue;
      const controller=new AbortController();
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]);
      const result=this.load(id,this.index!.get(id)!,signal).catch(()=>{
        if (!controller.signal.aborted) { this.retry.set(id,Date.now()+3000); this.metrics.failures++; }
      }).finally(()=>{ this.jobs.delete(id); this.pump(); });
      this.jobs.set(id,{controller,result});
      this.metrics.peakInFlight=Math.max(this.metrics.peakInFlight,this.jobs.size);
    }
  }

  update(x:number,z:number,radius:number) {
    this.focus={x,z,radius};
    if (!this.index) {
      if (!this.loading && Date.now()>=this.nextRetry) {
        const controller=this.indexRequest=new AbortController();
        const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]);
        this.loading=this.fetchIndex(signal).catch(()=>{
          if (!controller.signal.aborted) {this.metrics.failures++; this.nextRetry=Date.now()+3000;}
        }).finally(()=>{
          this.loading=undefined; this.indexRequest=undefined;
          if (this.focus && this.index) this.update(this.focus.x,this.focus.z,this.focus.radius);
        });
      }
      return;
    }
    const key=`${Math.floor(x/256)},${Math.floor(z/256)},${Math.floor(radius/256)}`;
    if (key===this.positionKey) {if (this.retry.size) this.pump(); return;}
    this.positionKey=key;
    const near:{id:string;gap:number}[]=[];
    for (let px=Math.floor((x-radius)/overviewSize);px<=Math.floor((x+radius)/overviewSize);px++) {
      for (let pz=Math.floor((z-radius)/overviewSize);pz<=Math.floor((z+radius)/overviewSize);pz++) {
        const id=`q${px}_${pz}`;
        if (!this.index.has(id)) continue;
        const dx=Math.max(px*overviewSize-x,x-(px+1)*overviewSize,0);
        const dz=Math.max(pz*overviewSize-z,z-(pz+1)*overviewSize,0);
        const gap=Math.hypot(dx,dz);
        if (gap<=radius) near.push({id,gap});
      }
    }
    const ids=near.sort((a,b)=>a.gap-b.gap).slice(0,9).map(row=>row.id);
    if (ids.length!==this.wanted.size || ids.some(id=>!this.wanted.has(id))) {
      this.wanted=new Set(ids); this.trim();
    }
    this.pump();
  }

  stop() {
    if (!this.focus) return;
    this.focus=undefined;
    this.positionKey='';
    this.indexRequest?.abort();
    this.wanted.clear(); this.trim();
  }

  async settled() {
    await this.loading;
    while (this.jobs.size) await Promise.all([...this.jobs.values()].map(job=>job.result));
  }
}
