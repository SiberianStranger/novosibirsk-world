import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { loadStreamedSquare } from '../../packages/world/streamed-square';
import { loadRegionalWorld } from '../../packages/world/regional-world';
import { RailInfrastructure } from '../../packages/world/rail-infrastructure';
import { attachCityRailBridge } from '../../packages/world/city-rail-infrastructure';
import { createRegionalRailService } from '../../packages/simulation/regional-rail-service';
import { createRailBoarding, railDoorPath, railWorld } from '../../packages/simulation/rail-boarding';
import { railStock } from '../../packages/world/rail-stock';

const assets = process.env.NSK_RAIL_ASSETS ?? 'apps/web/public';
const output = process.argv[2] ?? 'local/qa/rail-berths.json';
const url = new URL('https://rail-audit.test/world/');
globalThis.fetch = async input => new Response(new Uint8Array(await readFile(
  assets + new URL(input instanceof Request ? input.url : input).pathname)));
const district = await loadStreamedSquare(new URL('p2/manifest.json',url));
const map = district.streetMap;
const region = await loadRegionalWorld(new URL('region/manifest.json',url),map);
map.regional = region;
const input = JSON.parse(gunzipSync(await readFile(assets + '/world/rail-058/network.json.gz')).toString('utf8'));
const infra = attachCityRailBridge(new RailInfrastructure(input,(x,z)=>map.terrainElevation(x,z)));
const service = createRegionalRailService(infra);
const platformOpen = (x: number,z: number,y: number) => map.covered(x,z) && map.walkingOpen(x,z,y+.04,.22);
const localService = createRegionalRailService(infra,{hooks:{platformOpen}});

const visits = new Map<string,{ train: NonNullable<ReturnType<typeof service.frame>>; snapshot: ReturnType<typeof service.snapshot> }>();
for(let tick=0;tick<40_000;tick++) {
  service.tick(.5);
  if(tick%4) continue;
  for(const train of service.frames()) {
    if(train.speed>.03 || !train.stop || !train.cars.some(car=>car.doorSeconds>2)) continue;
    const key=train.id+'/'+train.direction+'/'+train.stop.id;
    if(!visits.has(key)) visits.set(key,{ train, snapshot:service.snapshot() });
  }
}

const rows = [];
for(const [key,{ train, snapshot }] of visits) {
  const stop = train.stop!;
  await region.prepare(train.cars);
  if(!localService.restore(snapshot)) throw new Error('Cannot restore actual visited berth '+key);
  const live = localService.frame(train.id)!;
  const rider = createRailBoarding({ frame:()=>live, frames:()=>[live], holdDoor:()=>true },infra,platformOpen);
  const cars = live.cars.map(car=>({
    id:car.id, nextExit:car.nextExit,
    doors:(railStock[car.model].interior?.doors??[]).map(door=>{
      const release=(car.doors[door.id]??0)>.9;
      const aperture=Math.max(0,door.width/2-.27);
      const offsets=[0,-.13,.13,-aperture,aperture];
      let gap=Infinity, enters=false, exits=false;
      for(const dz of offsets) {
        const z=door.z+dz;
        const path=stop.platformId && railDoorPath(car,door,z,stop.platformId,infra,platformOpen);
        exits ||= Boolean(release && path);
        if (release && path) {
          const foot=railWorld(car,path[0]);
          const board=rider.reach(foot,car.yaw);
          enters ||= board?.car.id === car.id && board.door.id === door.id;
        }
        for(let offset=.16;offset<3.55;offset+=.045) {
          const p=railWorld(car,{x:door.x+door.side*offset,y:door.y,z});
          const deck=infra.platformAt(p.x,p.z);
          if(deck && deck.platform.id===stop.platformId) { gap=Math.min(gap,offset); break; }
        }
      }
      return { id:door.id, gap:Number.isFinite(gap)?Math.round(gap*1000)/1000:null, release, enters, exits };
    }),
  }));
  rows.push({ key, run:train.id, direction:train.direction, stop:stop.name, platform:stop.platformId, cars });
  region.releasePins();
}
const doors=rows.flatMap(row=>row.cars.flatMap(car=>car.doors));
const summary={
  visits:rows.length, cars:rows.reduce((count,row)=>count+row.cars.length,0), doors:doors.length,
  enter:doors.filter(door=>door.enters).length, exit:doors.filter(door=>door.exits).length,
  unsafeRelease:doors.filter(door=>door.release&&!door.exits).length,
  visitsWithEntry:rows.filter(row=>row.cars.some(car=>car.doors.some(door=>door.enters))).length,
  visitsWithExit:rows.filter(row=>row.cars.some(car=>car.doors.some(door=>door.exits))).length,
};
await mkdir(dirname(output), { recursive:true });
await writeFile(output,JSON.stringify({summary, rows},null,2)+'\n','utf8');
console.log(JSON.stringify(summary));
