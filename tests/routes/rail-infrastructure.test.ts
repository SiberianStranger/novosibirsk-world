import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Matrix4, Mesh, MeshBasicMaterial, Raycaster, Vector3, Frustum, InstancedMesh, PerspectiveCamera } from 'three';
import Rapier from 'rapier-rigid';
import { RailInfrastructure, type RailNetworkData } from '../../packages/world/rail-infrastructure';
import { makeRailInfrastructure } from '../../packages/render/rail-infrastructure';
import { CityPhysicalTerrain } from '../../packages/simulation/city-physical-terrain';
import { initRigidPhysics, RigidWorld } from '../../packages/simulation/rigid-world';
import { RegionalWorld, type RegionalManifest } from '../../packages/world/regional-world';
import { loadStreamedSquare } from '../../packages/world/streamed-square';
import { railEarthwork } from '../../packages/world/rail-earthwork';

const assets = process.env.NSK_RAIL_ASSETS || 'apps/web/public';
const network = JSON.parse(gunzipSync(readFileSync(assets + '/world/rail-058/network.json.gz')).toString()) as RailNetworkData;
const infra = new RailInfrastructure(network, () => NaN);

test('January source ways and platforms survive partitioning', () => {
  assert.equal(network.epoch, '2022-01-31T16:59:59Z');
  assert.equal(infra.ways.size, 3544);
  assert.equal(infra.platforms.size, 252);
  for (const id of [307533895,919173333,919173335,919173336,919173340,919173341,919173342,919174184])
    assert.equal(infra.platforms.has(`way/${id}`),false, 'Underground metro platforms use the metro geometry');
  assert.equal(infra.crossings.size, 734);
  assert.equal([...infra.ways.values()].filter(way => way.electric === 'contact' && way.voltage === 25000).length, 9);
  const total = new Map<number, number>();
  for (const spans of infra.tiles.values()) for (const span of spans) {
    total.set(span.way.id, (total.get(span.way.id) ?? 0) + span.to - span.from);
  }
  for (const way of infra.ways.values()) assert.ok(Math.abs((total.get(way.id) ?? 0) - way.length) < .00001, String(way.id));
});

test('the platform edge, walking support and ramp share the collision triangles', () => {
  const platform = infra.platforms.get('way/1068704339')!;
  assert.equal(platform.stationId, 'node/8907685666');
  assert.equal(platform.geometrySource, 'period-corroborated');
  assert.ok(platform.berths.length > 0);
  const berth = platform.berths[0];
  const door = infra.boardingPlatform(berth.wayId, (berth.from + berth.to) / 2, berth.side);
  assert.equal(door?.platform.id, platform.id);
  assert.ok(Math.abs(infra.platformAt(door!.x, door!.z)!.y - door!.y) < 1e-6);
  assert.equal(infra.platformAt(door!.x, door!.z, door!.y - .05), undefined);
  const { vertices, indices } = infra.platformTriangles(platform);
  assert.ok(vertices.every(Number.isFinite));
  const index = indices.length - 6;
  const rampTriangle = indices.slice(index, index + 3).map(i => vertices.slice(i * 3, i * 3 + 3));
  const [x, y, z] = [0, 1, 2].map(i => rampTriangle.reduce((sum, point) => sum + point[i] / 3, 0));
  assert.ok(Math.abs(infra.platformAt(x, z)!.y - y) < 1e-6);
});

test('the playable city installs the published railway platform and ramp in native terrain', async () => {
  await initRigidPhysics();
  const publicFiles = process.env.NSK_RAIL_ASSETS || 'apps/web/public';
  const worldUrl = new URL('https://rail-test.example/world/');
  const read: typeof fetch = async input => new Response(readFileSync(publicFiles + new URL(String(input)).pathname));
  const district = await loadStreamedSquare(new URL('p2/manifest.json',worldUrl),{fetch:read});
  const map = district.streetMap;
  const manifest = JSON.parse(readFileSync(publicFiles + '/world/region/manifest.json','utf8')) as RegionalManifest;
  const region = new RegionalWorld(manifest,new URL('region/manifest.json',worldUrl),map,read);
  map.regional = region;
  region.update(-9528,5370);
  await region.settled();
  assert.ok(region.covered(-9528,5370,.28));
  const railway = new RailInfrastructure(network,(x,z)=>region.tileAt(x,z)?.terrain(x,z)??NaN);
  map.railway = railway;
  const platform = railway.platforms.get('way/1068704339')!;
  const {vertices,indices} = railway.platformTriangles(platform);
  const world = new RigidWorld();
  const terrain = new CityPhysicalTerrain(world,map,(x,z)=>map.legacyCovered(x,z),region);
  const origin = {x:-9528,y:0,z:5370};
  try {
    terrain.sync(origin,origin,[]);
    world.step();
    for (const offset of [0,indices.length-6]) {
      const corners=indices.slice(offset,offset+3).map(index=>vertices.slice(index*3,index*3+3));
      const [x,y,z]=[0,1,2].map(axis=>corners.reduce((sum,corner)=>sum+corner[axis]/3,0));
      const hit=world.world.castRay(new Rapier.Ray({x:x-origin.x,y:y+.32,z:z-origin.z},{x:0,y:-1,z:0}),.65,true);
      assert.ok(hit && Math.abs(hit.timeOfImpact-.32)<.003,JSON.stringify({x,y,z,actual:hit?.timeOfImpact}));
      assert.ok(Math.abs(map.supportElevation(x,z,y+.04)-y)<.003,JSON.stringify({x,y,z}));
    }
  } finally { terrain.clear(); world.dispose(); }
});

test('streampack-independent DSM profiles agree exactly at shared mapped nodes', () => {
  const heights = new Map<number, number>();
  for (const way of infra.ways.values()) for (const [i, node] of way.nodes.entries()) {
    const y = infra.sample(way.id, way.points[i].s)?.y;
    if (y === undefined) continue;
    assert.ok(Number.isFinite(y));
    const old = heights.get(node);
    if (old !== undefined) assert.ok(Math.abs(y - old) < .00001, `${way.id}/${node}: ${y} vs ${old}`);
    heights.set(node, y);
  }
  const transsib = infra.ways.get(25770565)!;
  assert.ok(transsib.length > 830);
  assert.ok([...infra.platforms.values()].filter(platform => platform.berths.length).length >= 200);
});

test('overlapping levels and dedicated bridge height stay separate', () => {
  const sample: RailNetworkData = {
    schemaVersion: 1, epoch: network.epoch,
    nodes: { 1: [-10, 0], 2: [10, 0], 3: [0, -10], 4: [0, 10], 5: [-20, 0] },
    ways: [[10, 1520, 'contact', 3000, 'bridge', 1, [1, 2]],
      [20, 1520, 'none', null, 'ground', 0, [3, 4]], [30, 1520, 'none', null, 'ground', 0, [5, 1]]],
    platforms: [], stations: [], switches: [], crossings: [],
  };
  const railway = new RailInfrastructure(sample, () => 2, id => id === 10 ? 9 : undefined);
  assert.equal(railway.sample(10, 10)!.y, 9);
  assert.ok(Math.abs(railway.sample(20, 10)!.y - 2.32) < .00001);
  assert.equal(railway.sample(30, 10)!.y, 9);
  assert.equal(railway.junctions.size, 0);
});

test('terrain earthwork mesh exposes both rail heads and preserves a marked level crossing', () => {
  const railway = new RailInfrastructure({ schemaVersion: 1, epoch: network.epoch,
    nodes: { 1: [3, 12.4], 2: [46, 15.5], 3: [91, 19] },
    ways: [[10, 1520, 'none', null, 'ground', 0, [1, 2, 3]]],
    platforms: [], stations: [], switches: [], crossings: [[2, 'level_crossing', 'yes']],
    profiles: { 10: [0, 0, 9000, 0] },
  }, () => 5);
  const terrain = { nodes: 4, spacing: 32, heights: new Float32Array(16).fill(5), data: { bounds: { minX: 0, minZ: 0 } } };
  const cut = railEarthwork(terrain, railway);
  const { vertices, indices } = cut.triangles(() => false);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.setIndex(Array.from(indices));
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ side: DoubleSide }));
  const probe = (x: number, z: number) => new Raycaster(new Vector3(x, 20, z), new Vector3(0, -1, 0)).intersectObject(mesh)[0]?.point.y;
  assert.ok(cut.affectedCells > 0 && cut.affectedCells < 9);
  assert.equal(cut.groundAt(46, 15.5), 5);
  assert.ok(Math.abs(probe(46, 15.5)! - 5) < 1e-6);
  for (const s of [11, 18, 25, 72, 78]) {
    const p = railway.sample(10, s)!;
    for (const offset of [-.76, .76]) {
      const y = probe(p.x - offset * p.dz, p.z + offset * p.dx);
      assert.ok(y !== undefined && p.y - y > .22, `${s}/${offset}: ${p.y} vs ${y}`);
    }
  }
  assert.equal(probe(46, 65), 5);
  const render = makeRailInfrastructure(railway);
  render.update(18, 7, 14);
  const ties = render.root.getObjectByName('Railway sleepers') as InstancedMesh;
  const transform = new Matrix4();
  ties.getMatrixAt(2, transform);
  const sleeperAxis = new Vector3().setFromMatrixColumn(transform, 0).normalize();
  const track = railway.sample(10, 1.2)!;
  assert.ok(Math.abs(sleeperAxis.dot(new Vector3(track.dx, 0, track.dz))) < 1e-6);
  render.update(18,7,14,1);
  assert.equal(render.root.getObjectByName('Railway sleepers'),ties,
    'a streamed terrain revision does not rebuild the fixed track-only tile');
  render.dispose();
});

test('station and bridge vicinity allocate local native Three meshes with bounded instancing', () => {
  const renderer = makeRailInfrastructure(infra);
  for (const [x, z] of [[-1633.18, -719.33], [-67, 2160], [13291.95, 29213.2]]) {
    renderer.update(x, 6, z);
    const counts = renderer.stats();
    assert.ok(counts.tiles > 0 && counts.tiles < 42, JSON.stringify({ x, z, ...counts }));
    let instances = 0, meshes = 0;
    const target = new Vector3();
    renderer.root.updateMatrixWorld(true);
    renderer.root.traverse(mesh => {
      if (!(mesh instanceof Mesh)) return;
      meshes++;
      mesh.getWorldPosition(target);
      assert.ok([target.x, target.y, target.z].every(Number.isFinite));
      if (mesh instanceof InstancedMesh) instances += mesh.count;
    });
    assert.ok(meshes > 0 && meshes < 280, JSON.stringify({ x, z, meshes, instances, ...counts }));
    assert.ok(instances > 0 && instances < 22000, JSON.stringify({ x, z, meshes, instances, ...counts }));
  }
  renderer.dispose();
  assert.deepEqual(renderer.stats(), { tiles: 0, near: 0, gates: 0 });
});

test('Komsomolsky bridge uses both January tracks and a bounded instanced structure', () => {
  const renderer = makeRailInfrastructure(infra);
  assert.equal(infra.ways.get(26703606)?.structure, 'bridge');
  assert.equal(infra.ways.get(100705117)?.structure, 'bridge');
  const bridge = renderer.root.getObjectByName('Komsomolsky railway bridge')!;
  assert.equal(bridge.visible, false);
  renderer.update(4900, 20, 7340);
  assert.equal(bridge.visible, true);
  assert.equal(bridge.children.length, 2);
  assert.ok(bridge.children.every(child => child instanceof InstancedMesh));
  assert.equal((bridge.children[1] as InstancedMesh).count, 36);
  assert.ok((bridge.children[0] as InstancedMesh).count < 1700);
  renderer.update(-1653, 3, -719);
  assert.equal(bridge.visible, false);
  renderer.dispose();
});

test('dense station sleepers retain their placement with individually cullable bounds', () => {
  const renderer = makeRailInfrastructure(infra);
  const camera = new PerspectiveCamera(56, 1024 / 613, .15, 1400);
  const cases = [
    { x: -1457, z: -717, yaw: 243.88 * Math.PI / 180 },
    { x: -1633.18, z: -719.33, yaw: 1.2 },
    { x: 9464.49, z: 6094.63, yaw: -.046 },
  ];
  let oldTotal = 0, culledTotal = 0;
  for (const { x, z, yaw } of cases) {
    camera.position.set(x, 6, z);
    camera.lookAt(x + Math.sin(yaw), 6, z + Math.cos(yaw));
    camera.updateMatrixWorld();
    const f = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    renderer.update(x, 6, z);
    renderer.root.updateMatrixWorld(true);
    const tiles = new Map<InstancedMesh['parent'], InstancedMesh[]>();
    renderer.root.traverse(node => {
      if (node.name !== 'Railway sleepers' || !(node instanceof InstancedMesh)) return;
      const siblings = tiles.get(node.parent) ?? [];
      siblings.push(node);
      tiles.set(node.parent, siblings);
    });
    let original = 0, visible = 0, total = 0;
    for (const groups of tiles.values()) {
      const count = groups.reduce((n, batch) => n + batch.count, 0);
      const prior = new InstancedMesh(groups[0].geometry, groups[0].material, count);
      const matrix = new Matrix4();
      let cursor = 0;
      for (const batch of groups) {
        for (let i = 0; i < batch.count; i++) {
          batch.getMatrixAt(i, matrix);
          prior.setMatrixAt(cursor++, matrix);
        }
        if (f.intersectsObject(batch)) visible += batch.count;
      }
      prior.computeBoundingSphere();
      prior.updateMatrixWorld();
      if (f.intersectsObject(prior)) original += count;
      total += count;
      prior.dispose();
    }
    assert.ok(total > 0);
    assert.ok(visible <= original);
    oldTotal += original;
    culledTotal += visible;
    console.log('Rail sleeper census', { x, z, total, original, visible });
  }
  assert.ok(culledTotal <= oldTotal * .85, JSON.stringify({ oldTotal, culledTotal }));
  renderer.dispose();
});
