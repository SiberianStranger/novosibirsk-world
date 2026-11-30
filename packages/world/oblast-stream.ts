import type { Square, Point } from './area';
import type { RegionalData } from './regional-tile';

type CatalogPage = [number, number, string, string];
export type OblastCatalog = {
  schemaVersion: number; pageSpan: number; tileSize: number; crs: string; origin: number[];
  pages: CatalogPage[]; bounds: Square['bounds'];
  anchors: {id: string; ru: string; en: string; position: Point; tileId: string}[];
};
type Member = [number, number, number, string];
type Pack = {tiles: Member[]; bytes: number; packSha256: string};
type Page = {name: string; mask: bigint; hash: string};
const sha = /^[a-f0-9]{64}$/;
const maxPackBytes = 16*1024*1024;
const maxMemberBytes = 4*1024*1024;
const slot = (ix: number, iz: number) => (iz & 7)*8 + (ix & 7);

async function verified(data:ArrayBuffer, hash:string) {
  const sum = await crypto.subtle.digest('SHA-256',data);
  if (Array.from(new Uint8Array(sum),b=>b.toString(16).padStart(2,'0')).join('') !== hash)
    throw new Error('Oblast resource checksum');
  return data;
}

function retain<K,V>(cache:Map<K,V>, key:K, value:V, limit:number) {
  cache.delete(key);
  cache.set(key,value);
  if (cache.size > limit) cache.delete(cache.keys().next().value!);
}

/** An index page has at most 64 offsets. Only the 8x8 occupancy masks are needed at startup. */
export class OblastStream {
  private pages = new Map<string,Page>();
  private indexes = new Map<string,Pack>();
  private inflight = new Map<string,{job:Promise<Pack>;users:number;controller:AbortController}>();
  private wholePacks = new Map<string,ArrayBuffer>();
  readonly metrics = {indexesFetched:0, indexBytes:0, memberBytes:0, rangeResponses:0, fullResponses:0, peakIndexPages:0};
  private readonly get:typeof fetch;
  constructor(readonly catalog:OblastCatalog, private base:URL, get:typeof fetch) {
    // Web IDL fetch accepts a standalone call. Passing the stream as its receiver fails in Chromium.
    this.get=(input,init)=>get(input,init);
    if (catalog.schemaVersion!==1 || catalog.crs!=='EPSG:32644' || catalog.tileSize!==2048 || catalog.pageSpan!==8 ||
        catalog.origin[0]!==622720 || catalog.origin[1]!==6099712) throw new Error('Invalid oblast catalog');
    for (const [px,pz,mask,hash] of catalog.pages) {
      const name='p'+px+'_'+pz;
      if (!Number.isInteger(px) || !Number.isInteger(pz) || this.pages.has(name) ||
          !/^[a-f0-9]{16}$/.test(mask) || !sha.test(hash)) throw new Error('Invalid oblast page '+name);
      this.pages.set(name,{name,hash,mask:BigInt('0x'+mask)});
    }
  }
  private page(ix:number,iz:number) {
    return this.pages.get('p'+Math.floor(ix/8)+'_'+Math.floor(iz/8));
  }
  has(ix:number,iz:number) {
    const page=this.page(ix,iz);
    return page!==undefined && (page.mask & 1n << BigInt(slot(ix,iz)))!==0n;
  }
  private async fetchIndex(page:Page, signal:AbortSignal) {
    const url=new URL('pages/'+page.name+'.'+page.hash.slice(0,16)+'.json',this.base);
    const response=await this.get(url,{signal});
    if (!response.ok) throw new Error('Oblast index HTTP '+response.status);
    const bytes=await response.arrayBuffer();
    if (bytes.byteLength>32768) throw new Error('Oversized oblast index');
    const pack=JSON.parse(new TextDecoder().decode(await verified(bytes,page.hash))) as Pack;
    if (!Array.isArray(pack.tiles) || pack.tiles.length>64 || !sha.test(pack.packSha256) ||
        !Number.isSafeInteger(pack.bytes) || pack.bytes>maxPackBytes) throw new Error('Invalid oblast index');
    let mask=0n, offset=0;
    for (const [i,start,length,hash] of pack.tiles) {
      if (!Number.isInteger(i) || i<0 || i>63 || (mask & 1n<<BigInt(i))!==0n || !sha.test(hash) ||
          start!==offset || !Number.isInteger(length) || length<=0 || length>maxMemberBytes) throw new Error('Invalid oblast range');
      mask|=1n<<BigInt(i); offset+=length;
    }
    if (offset!==pack.bytes || mask!==page.mask) throw new Error('Invalid oblast pack extent');
    signal.throwIfAborted();
    retain(this.indexes,page.name,pack,8);
    this.metrics.indexesFetched++; this.metrics.indexBytes+=bytes.byteLength;
    this.metrics.peakIndexPages=Math.max(this.metrics.peakIndexPages,this.indexes.size);
    return pack;
  }
  private async index(page:Page,signal:AbortSignal) {
    signal.throwIfAborted();
    const cached=this.indexes.get(page.name);
    if (cached) {retain(this.indexes,page.name,cached,8);return cached;}
    let task=this.inflight.get(page.name);
    if (!task || task.controller.signal.aborted) {
      const controller=new AbortController();
      task={controller,users:0,job:this.fetchIndex(page,controller.signal)};
      this.inflight.set(page.name,task);
    }
    task.users++;
    const pending=task;
    let onAbort:()=>void;
    const cancelled=new Promise<never>((_,reject)=>{
      onAbort=()=>reject(signal.reason);
      signal.addEventListener('abort',onAbort,{once:true});
    });
    try { return await Promise.race([pending.job,cancelled]); }
    finally {
      signal.removeEventListener('abort',onAbort!);
      if (--pending.users===0) {
        pending.controller.abort();
        if(this.inflight.get(page.name)===pending)this.inflight.delete(page.name);
      }
    }
  }
  private async member(page:Page, pack:Pack, member:Member, signal:AbortSignal) {
    const [,offset,length,hash]=member;
    const key=pack.packSha256, end=offset+length;
    let full=this.wholePacks.get(key);
    if (full) {retain(this.wholePacks,key,full,2);return verified(full.slice(offset,end),hash);}
    const url=new URL('pages/'+page.name+'.'+key.slice(0,16)+'.bin',this.base);
    const response=await this.get(url,{headers:{Range:'bytes='+offset+'-'+(end-1)},signal});
    if (!response.ok) throw new Error('Oblast tile HTTP '+response.status);
    const bytes=await response.arrayBuffer();
    this.metrics.memberBytes+=bytes.byteLength;
    if (response.status===206) {
      if (response.headers.get('Content-Range')!=='bytes '+offset+'-'+(end-1)+'/'+pack.bytes ||
          bytes.byteLength!==length) throw new Error('Invalid oblast byte range');
      this.metrics.rangeResponses++;
      return verified(bytes,hash);
    }
    if (response.status!==200 || bytes.byteLength!==pack.bytes) throw new Error('Invalid oblast pack response');
    full=await verified(bytes,key);
    signal.throwIfAborted();
    retain(this.wholePacks,key,full,2);
    this.metrics.fullResponses++;
    return verified(full.slice(offset,end),hash);
  }
  async load(ix:number,iz:number,signal:AbortSignal) {
    const page=this.page(ix,iz)!;
    const pack=await this.index(page,signal);
    signal.throwIfAborted();
    const entry=pack.tiles.find(([i])=>i===slot(ix,iz))!;
    const compressed=await this.member(page,pack,entry,signal);
    const bytes=await new Response(new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    signal.throwIfAborted();
    if (bytes.byteLength<2 || bytes.byteLength>maxMemberBytes) throw new Error('Invalid oblast member size');
    const heightBytes=new DataView(bytes).getUint16(0,true);
    if (![0,578,2178,8450].includes(heightBytes) || heightBytes+2>=bytes.byteLength) throw new Error('Invalid oblast height encoding');
    const heights=heightBytes ? new Uint16Array(bytes.slice(2,heightBytes+2)) : undefined;
    const data=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,heightBytes+2))) as RegionalData;
    return {data,heights,decodedBytes:bytes.byteLength,fetchedBytes:compressed.byteLength};
  }
}
