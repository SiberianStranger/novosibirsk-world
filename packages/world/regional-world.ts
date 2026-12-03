import type { Point, Square, StreetMap } from './area';
import { OblastStream, type OblastCatalog } from './oblast-stream';
import { RegionalTile, TILE_SIZE, type RegionalData } from './regional-tile';

type Bounds = Square['bounds'];
type TileRef = { id: string; ix: number; iz: number; url: string; sha256: string; terrainUrl: string; terrainSha256: string };
export type RegionalManifest = { schemaVersion: number; tileSize: number; crs: string; origin: {easting:number;northing:number};
  bounds: Bounds; referenceHeightM: number; anchors: {id:string;name:string;ru?:string;position:Point;tileId:string}[]; tiles: TileRef[] };
export type RegionDiagnostic = {
  action: 'request' | 'loaded' | 'evicted' | 'retry' | 'failed' | 'cancelled' | 'retry-history-trimmed';
  tile: string;
  bytes?: number;
  reason?: 'timeout' | 'load-error' | 'save-preparation';
};
const keyAt = (x:number,z:number) => 'r'+Math.floor(x/TILE_SIZE)+'_'+Math.floor(z/TILE_SIZE);
const hashPattern = /^[a-f0-9]{64}$/;
const gap = (x:number,z:number,b:Bounds) => Math.hypot(Math.max(b.minX-x,x-b.maxX,0),Math.max(b.minZ-z,z-b.maxZ,0));
type Job = { controller: AbortController; result: Promise<void> };

async function readAsset(url:URL, hash:string, signal:AbortSignal, get:typeof fetch, limit:number) {
  const response=await get(url,{signal});
  if (!response.ok) throw new Error('Regional HTTP '+response.status+' for '+url.pathname);
  const packed=await response.arrayBuffer();
  const digest=await crypto.subtle.digest('SHA-256',packed);
  if (Array.from(new Uint8Array(digest), x=>x.toString(16).padStart(2,'0')).join('')!==hash)
    throw new Error('Regional asset checksum '+url.pathname);
  const header=new Uint8Array(packed,0,Math.min(2,packed.byteLength));
  const inflated=header[0]===31 && header[1]===139 ?
    await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : packed;
  if (inflated.byteLength>limit) throw new Error('Regional asset size '+url.pathname);
  return {bytes:packed.byteLength, payload:inflated};
}

function joinCoverage(primary:RegionalData, exterior:RegionalData) {
  function union<T extends {id:string}>(first:T[],more:T[]):T[] {
    const ids=new Map(first.map(row=>[row.id,row]));
    const result=[...first];
    for (const row of more) {
      const old=ids.get(row.id);
      if (!old) {result.push(row);ids.set(row.id,row);continue;}
      const shape=(feature:T)=> 'rings' in feature ? feature.rings : 'points' in feature ? feature.points :
        'position' in feature ? feature.position : undefined;
      if (JSON.stringify(shape(old))!==JSON.stringify(shape(row))) result.push({...row,id:row.id+'~sector'});
    }
    return result;
  }
  return {...primary,coverage:[...primary.coverage,...exterior.coverage],
    buildings:union(primary.buildings,exterior.buildings),surfaces:union(primary.surfaces,exterior.surfaces),
    roads:union(primary.roads,exterior.roads),paths:union(primary.paths,exterior.paths),
    rail:union(primary.rail,exterior.rail),points:union(primary.points,exterior.points)};
}

export class RegionalWorld {
  readonly resident = new Map<string,RegionalTile>();
  onDiagnostic?: (event: RegionDiagnostic) => void;
  readonly metrics = { peakResident:0, peakInFlight:0, fetched:0, evictions:0, failures:0, fetchedBytes:0, peakDecodedAssetBytes:0, lastFailure:undefined as string|undefined };
  revision=0;
  private refs=new Map<string,TileRef>();
  private jobs=new Map<string,Job>();
  private failed=new Map<string,number>();
  private awaitingRetry=new Set<string>();
  private wanted=new Set<string>();
  private pins=new Set<string>();
  private pinGeneration=0;
  private positionKey='';
  private decoded=new Map<string,number>();
  private atlasCache?: {revision: number; data: Square};
  private legacyBoxes: Bounds[];
  constructor(readonly manifest:RegionalManifest, private url:URL, readonly legacy:StreetMap, private get=fetch, readonly oblast?:OblastStream) {
    if (manifest.schemaVersion!==1 || manifest.tileSize!==TILE_SIZE || manifest.crs!=='EPSG:32644' ||
        manifest.origin?.easting!==622720 || manifest.origin?.northing!==6099712 ||
        !Number.isFinite(manifest.referenceHeightM) || !Array.isArray(manifest.tiles) || !manifest.tiles.length)
      throw new Error('Incompatible regional manifest');
    for (const row of manifest.tiles) {
      if (row.id!=='r'+row.ix+'_'+row.iz || !Number.isSafeInteger(row.ix) || !Number.isSafeInteger(row.iz) ||
          this.refs.has(row.id) || !hashPattern.test(row.sha256) || !hashPattern.test(row.terrainSha256) ||
          ![row.url,row.terrainUrl].every(s=>typeof s==='string' && !s.includes('..') && /^[a-zA-Z0-9_./-]+$/.test(s)))
        throw new Error('Invalid regional tile index');
      this.refs.set(row.id,row);
    }
    const grid=legacy.data.playableCells;
    this.legacyBoxes=(grid?.ids ?? []).map(id=>{
      const [ix,iz]=id.slice(1).split('_').map(Number), size=grid!.size;
      return {minX:ix*size,minZ:iz*size,maxX:(ix+1)*size,maxZ:(iz+1)*size};
    });
  }
  tileAt(x:number,z:number) { return this.resident.get(keyAt(x,z)); }
  localMap(x:number,z:number): Square {
    if (!this.resident.size) return this.legacy.data;
    if (this.atlasCache?.revision === this.revision) return this.atlasCache.data;
    const tiles=[...this.resident.values()].filter(t=>this.wanted.has(t.id) || t===this.tileAt(x,z)).map(t=>t.data);
    if (!tiles.length) return this.legacy.data;
    const bounds=tiles.reduce((b,t)=>({minX:Math.min(b.minX,t.bounds.minX),minZ:Math.min(b.minZ,t.bounds.minZ),
      maxX:Math.max(b.maxX,t.bounds.maxX),maxZ:Math.max(b.maxZ,t.bounds.maxZ)}),{...tiles[0].bounds});
    const legacy=this.legacy.data;
    const overlaps=legacy.bounds.minX<bounds.maxX && legacy.bounds.maxX>bounds.minX &&
      legacy.bounds.minZ<bounds.maxZ && legacy.bounds.maxZ>bounds.minZ;
    const data:Square={...legacy, bounds, playableCells:undefined,
      buildings:[...(overlaps ? legacy.buildings : []),...tiles.flatMap(t=>t.buildings)],
      surfaces:[...(overlaps ? legacy.surfaces : []),...tiles.flatMap(t=>t.surfaces)],
      roads:[...(overlaps ? legacy.roads : []),...tiles.flatMap(t=>t.roads)],
      paths:[...(overlaps ? legacy.paths : []),...tiles.flatMap(t=>t.paths)],
      points:[...(overlaps ? legacy.points : []),...tiles.flatMap(t=>t.points)]};
    this.atlasCache={revision:this.revision,data};
    return data;
  }
  private pointCovered(x:number,z:number) { return this.legacy.legacyCovered(x,z) || Boolean(this.tileAt(x,z)?.covers(x,z)); }
  covered(x:number,z:number,r:number) {
    if (!this.pointCovered(x,z)) return false;
    return r===0 || [[1,0],[-1,0],[0,1],[0,-1],[.707,.707],[-.707,.707],[.707,-.707],[-.707,-.707]]
      .every(([dx,dz])=>this.pointCovered(x+dx*r,z+dz*r));
  }
  open(x:number,z:number,r:number) {
    return this.legacy.legacyCovered(x,z) || Boolean(this.tileAt(x,z)?.open(x,z,r));
  }
  elevation(x:number,z:number) { return this.tileAt(x,z)?.elevation(x,z) ?? 0; }
  ground(x:number,z:number) { return this.tileAt(x,z)?.ground(x,z) ?? 'grass'; }
  private async load(id:string, signal:AbortSignal) {
    const [ix,iz]=id.slice(1).split('_').map(Number);
    const row=this.refs.get(id);
    const [base,extension]=await Promise.all([
      row ? Promise.all([
        readAsset(new URL(row.url,this.url),row.sha256,signal,this.get,4*1024*1024),
        readAsset(new URL(row.terrainUrl,this.url),row.terrainSha256,signal,this.get,65*65*2),
      ]) : undefined,
      this.oblast?.has(ix,iz) ? this.oblast.load(ix,iz,signal) : undefined,
    ]);
    signal.throwIfAborted();
    const original=base && JSON.parse(new TextDecoder().decode(base[0].payload)) as RegionalData;
    const x=ix*TILE_SIZE,z=iz*TILE_SIZE;
    for (const part of [original,extension?.data]) {
      if (part && (part.id!==id || part.schemaVersion!==1 || part.bounds?.minX!==x || part.bounds.minZ!==z ||
          part.bounds.maxX!==x+TILE_SIZE || part.bounds.maxZ!==z+TILE_SIZE || !part.coverage?.length ||
          ![part.roads,part.paths,part.surfaces,part.buildings,part.rail].every(Array.isArray)))
        throw new Error('Invalid regional geometry '+id);
    }
    const data=original && extension ? joinCoverage(original,extension.data) : original ?? extension?.data;
    const values=base ? new Uint16Array(base[1].payload) : extension?.heights;
    if (!data || !values || base && extension?.heights) throw new Error('Missing or duplicated regional terrain '+id);
    const decoded=(base ? base[0].payload.byteLength+base[1].payload.byteLength : 0)+(extension?.decodedBytes ?? 0);
    const fetched=(base ? base[0].bytes+base[1].bytes : 0)+(extension?.fetchedBytes ?? 0);
    const nearby=this.legacyBoxes.filter(b=>b.minX<=x+TILE_SIZE+512 && b.maxX>=x-512 &&
      b.minZ<=z+TILE_SIZE+512 && b.maxZ>=z-512);
    const weight=nearby.length ? (px:number,pz:number)=>{
      let d=512;
      for (const b of nearby) d=Math.min(d,gap(px,pz,b));
      const t=d/512;
      return t*t*(3-2*t);
    } : ()=>1;
    const tile=new RegionalTile(data,values,this.manifest.referenceHeightM,weight);
    this.failed.delete(id);
    for(const other of this.resident.values()){tile.linkFootprintGrid(other);other.linkFootprintGrid(tile);}
    this.resident.set(id,tile);
    this.decoded.set(id,decoded);
    this.metrics.fetched++;
    this.metrics.fetchedBytes+=fetched;
    this.onDiagnostic?.({action:'loaded',tile:id,bytes:fetched});
    this.metrics.peakResident=Math.max(this.metrics.peakResident,this.resident.size);
    this.metrics.peakDecodedAssetBytes=Math.max(this.metrics.peakDecodedAssetBytes,[...this.decoded.values()].reduce((a,b)=>a+b,0));
    this.revision++;
  }
  private trim() {
    for (const [id,job] of this.jobs) if (!this.wanted.has(id) && !this.pins.has(id) && !job.controller.signal.aborted) {
      job.controller.abort();
      this.onDiagnostic?.({action:'cancelled',tile:id});
    }
    for (const id of this.resident.keys()) if (!this.wanted.has(id) && !this.pins.has(id)) {
      this.resident.delete(id); this.decoded.delete(id); this.atlasCache=undefined; this.metrics.evictions++; this.revision++;
      this.onDiagnostic?.({action:'evicted',tile:id});
    }
    for (const id of this.failed.keys()) if (!this.wanted.has(id) && !this.pins.has(id)) this.failed.delete(id);
  }
  private pump() {
    for (const id of [...this.pins,...this.wanted]) {
      if (this.jobs.size>=2) return;
      if (this.resident.has(id) || this.jobs.has(id) || (this.failed.get(id) ?? 0)>Date.now()) continue;
      const retry = this.awaitingRetry.delete(id);
      this.onDiagnostic?.({action:retry ? 'retry' : 'request',tile:id,
        ...(retry && this.pins.has(id) ? {reason:'save-preparation' as const} : {})});
      const controller=new AbortController();
      const requestSignal=AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]);
      const result=this.load(id,requestSignal).catch(error=>{
        if (!controller.signal.aborted) {
          this.failed.set(id,Date.now()+2000); this.metrics.failures++;
          // A failed file import releases its pins before the same tile is requested again.
          this.awaitingRetry.add(id);
          if (this.awaitingRetry.size > 64) {
            const oldest = this.awaitingRetry.values().next().value!;
            this.awaitingRetry.delete(oldest);
            this.onDiagnostic?.({action:'retry-history-trimmed',tile:oldest});
          }
          this.metrics.lastFailure=id+': '+(error instanceof Error ? error.message : String(error));
          this.onDiagnostic?.({action:'failed',tile:id,reason:requestSignal.aborted ? 'timeout' : 'load-error'});
          controller.abort();
        }
      }).finally(()=>{this.jobs.delete(id); this.pump();});
      this.jobs.set(id,{controller,result});
      this.metrics.peakInFlight=Math.max(this.metrics.peakInFlight,this.jobs.size);
    }
  }
  private nearby(x:number,z:number,r:number) {
    const rows:{id:string;d:number}[]=[];
    for (let ix=Math.floor((x-r)/TILE_SIZE);ix<=Math.floor((x+r)/TILE_SIZE);ix++)
      for (let iz=Math.floor((z-r)/TILE_SIZE);iz<=Math.floor((z+r)/TILE_SIZE);iz++) {
        const id='r'+ix+'_'+iz;
        const d=gap(x,z,{minX:ix*TILE_SIZE,maxX:(ix+1)*TILE_SIZE,minZ:iz*TILE_SIZE,maxZ:(iz+1)*TILE_SIZE});
        if (d<=r && (this.refs.has(id) || this.oblast?.has(ix,iz))) rows.push({id,d});
      }
    return rows.sort((a,b)=>a.d-b.d).map(row=>row.id);
  }
  update(x:number,z:number) {
    const key=Math.floor(x/32)+','+Math.floor(z/32);
    if (this.positionKey!==key) {
      this.positionKey=key;
      this.wanted=new Set(this.legacy.legacyCovered(x,z,640) ? [] : this.nearby(x,z,640));
      this.trim();
      this.pump();
    } else if (this.failed.size) this.pump();
  }
  /** Also prepare remote parked vehicles before the existing transactional save validator runs. */
  async prepare(points: readonly {x:number;z:number}[]) {
    const generation=++this.pinGeneration;
    const ids=new Set(points.filter(p=>!this.legacy.legacyCovered(p.x,p.z,4)).flatMap(p=>this.nearby(p.x,p.z,4)));
    this.pins=ids;
    for (const id of ids) this.failed.delete(id);
    this.trim(); this.pump();
    while ([...ids].some(id=>!this.resident.has(id))) {
      if (generation!==this.pinGeneration) throw new Error('Regional save preparation superseded');
      if (!this.jobs.size || [...ids].some(id=>this.failed.has(id) && !this.resident.has(id))) throw new Error('Regional save tile unavailable');
      await Promise.race([...this.jobs.values()].map(job=>job.result));
    }
  }
  async settled() {
    while (this.jobs.size) await Promise.all([...this.jobs.values()].map(job=>job.result));
  }
  releasePins() { this.pinGeneration++; this.pins.clear(); this.trim(); }
}

export async function loadRegionalWorld(url:URL, legacy:StreetMap, signal?:AbortSignal) {
  const catalogUrl=new URL('../oblast/catalog.json',url);
  const read=async (source:URL)=>{
    const response=await fetch(source,{signal,cache:'no-cache'});
    if (!response.ok) throw new Error('Regional manifest HTTP '+response.status);
    return response.json();
  };
  const [manifest,catalog]:[RegionalManifest,OblastCatalog]=await Promise.all([read(url),read(catalogUrl)]);
  const oblast=new OblastStream(catalog,catalogUrl,fetch);
  const anchors=new Set(manifest.anchors.map(a=>a.id));
  const combined={...manifest, bounds:catalog.bounds,anchors:[...manifest.anchors,...catalog.anchors
    .filter(a=>!anchors.has(a.id)).map(a=>({...a,name:a.en}))]};
  return new RegionalWorld(combined,url,legacy,fetch,oblast);
}
