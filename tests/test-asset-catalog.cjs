'use strict';
const assert = require('node:assert/strict');
const {
  ASSET_NAME_RULES,
  QUALITY_TIERS,
  QUALITY_TIER_BUDGETS,
  isValidAssetId,
  validateAssetId,
  verifyAssetModelContract,
  countModelStats,
  checkQualityBudget,
  createAssetSwapRegistry
} = require('../src/rendering/AssetCatalog.cjs');

function fakeModel(vertexCount){
  const children = vertexCount > 0 ? [{geometry:{attributes:{position:{count:vertexCount}}}}] : [];
  return {position:{x:0,y:0,z:0}, rotation:{x:0,y:0,z:0}, children};
}

function fakeScene(vertexCount){
  return {position:{x:0,y:0,z:0}, rotation:{x:0,y:0,z:0}, children:[fakeModel(vertexCount)]};
}

(async function main(){
  // Naming rules.
  for (const prefix of ASSET_NAME_RULES){
    assert.ok(isValidAssetId(prefix + 'x'), 'valid id: ' + prefix + 'x');
  }
  assert.deepEqual(QUALITY_TIERS, ['LOW','STANDARD','ULTRA']);
  for (const id of ['', 'BLD', 'BLD_', 'Foo_1', 'BLD_1/2', 'VEH_Player_', 123, null, undefined]){
    assert.ok(!isValidAssetId(id), 'invalid id: ' + String(id));
  }
  assert.throws(()=>validateAssetId('bad_id'));
  assert.throws(()=>validateAssetId('BLD_'));

  // Pivot / coordinate contract.
  verifyAssetModelContract(fakeModel(0));
  assert.throws(()=>verifyAssetModelContract({position:{x:0,y:1,z:0}, rotation:{x:0,y:0,z:0}, children:[]}));
  assert.throws(()=>verifyAssetModelContract({position:{x:0,y:0,z:0}, rotation:{x:0.1,y:0,z:0}, children:[]}));
  assert.throws(()=>verifyAssetModelContract(null));

  // Quality tier budgets.
  const stats = countModelStats(fakeScene(120));
  assert.equal(stats.vertices, 120);
  assert.equal(stats.meshes, 1);
  checkQualityBudget(stats, 'LOW');
  assert.throws(()=>checkQualityBudget({vertices:QUALITY_TIER_BUDGETS.LOW.maxVertexCount+1, meshes:1}, 'LOW'));
  assert.throws(()=>checkQualityBudget({vertices:1, meshes:QUALITY_TIER_BUDGETS.LOW.maxMeshCount+1}, 'LOW'));
  assert.throws(()=>checkQualityBudget(stats, 'MID'));
  // V59 shipped GLBs: Taipei 101 is the largest (4,896 vertices), while the
  // yellow taxi is the most fragmented (40 primitives). STANDARD must accept
  // the complete authored pack instead of silently retaining white-box models.
  const v59LargestAsset = {vertices:4896,meshes:40};
  checkQualityBudget(v59LargestAsset, 'STANDARD');
  checkQualityBudget(v59LargestAsset, 'ULTRA');
  assert.throws(()=>checkQualityBudget(v59LargestAsset, 'LOW'));

  // GLB load success swaps the white model.
  const white = fakeScene(10);
  const glbScene = fakeScene(20);
  let loadedPath = null;
  const loader = {loadAsync:(path)=>{ loadedPath = path; return Promise.resolve({scene: glbScene}); }};
  const manifest = {'BLD_101': {glb:'assets/glb/BLD_101.glb'}};
  const registry = createAssetSwapRegistry({loader, manifest, qualityTier:'LOW'});
  registry.set('BLD_101', white);
  assert.strictEqual(registry.get('BLD_101'), white, 'white retained before GLB load');
  await registry.ready;
  assert.strictEqual(registry.get('BLD_101'), glbScene, 'GLB swapped in');
  assert.ok(!registry.failures.has('BLD_101'));
  assert.equal(loadedPath, 'assets/glb/BLD_101.glb');

  // Load failure keeps the white model (fail-safe).
  const badLoader = {loadAsync:()=>Promise.reject(new Error('load failed'))};
  const registry2 = createAssetSwapRegistry({loader: badLoader, manifest, qualityTier:'LOW'});
  registry2.set('BLD_101', white);
  await registry2.ready;
  assert.strictEqual(registry2.get('BLD_101'), white, 'white retained on load failure');
  assert.ok(registry2.failures.has('BLD_101'));

  // Invalid GLB model (pivot not at Y=0) also fails safe.
  const badPivotScene = fakeScene(10);
  badPivotScene.position.y = 1;
  const badPivotLoader = {loadAsync:()=>Promise.resolve({scene: badPivotScene})};
  const registry3 = createAssetSwapRegistry({loader: badPivotLoader, manifest, qualityTier:'LOW'});
  registry3.set('BLD_101', white);
  await registry3.ready;
  assert.strictEqual(registry3.get('BLD_101'), white, 'white retained on invalid pivot');
  assert.ok(registry3.failures.has('BLD_101'));

  // GLB over the quality tier budget fails safe.
  const bigScene = fakeScene(QUALITY_TIER_BUDGETS.LOW.maxVertexCount + 1);
  const bigLoader = {loadAsync:()=>Promise.resolve({scene: bigScene})};
  const registry4 = createAssetSwapRegistry({loader: bigLoader, manifest, qualityTier:'LOW'});
  registry4.set('BLD_101', white);
  await registry4.ready;
  assert.strictEqual(registry4.get('BLD_101'), white, 'white retained on budget violation');
  assert.ok(registry4.failures.has('BLD_101'));

  // Gameplay Math.random must not be polluted.
  const origRandom = Math.random;
  const registry5 = createAssetSwapRegistry({loader, manifest, qualityTier:'LOW'});
  registry5.set('BLD_101', white);
  await registry5.ready;
  assert.strictEqual(Math.random, origRandom, 'Math.random untouched');

  // Tier-specific GLB path selection via glbs map.
  const paths = [];
  const tierLoader = {loadAsync:(path)=>{ paths.push(path); return Promise.resolve({scene: glbScene}); }};
  const tierManifest = {'RD_Main': {glbs:{LOW:'low.glb', STANDARD:'std.glb', ULTRA:'ultra.glb'}}};
  const registry6 = createAssetSwapRegistry({loader: tierLoader, manifest: tierManifest, qualityTier:'STANDARD'});
  await registry6.ready;
  assert.deepEqual(paths, ['std.glb']);

  // Manifest / constructor validation.
  assert.throws(()=>createAssetSwapRegistry({loader, manifest: {'bad_id': {glb:'x'}}, qualityTier:'LOW'}));
  assert.throws(()=>createAssetSwapRegistry({loader, manifest: {'BLD_1': {glb:'x'}}, qualityTier:'MID'}));
  assert.throws(()=>createAssetSwapRegistry({loader: {}, manifest: {'BLD_1': {glb:'x'}}, qualityTier:'LOW'}));
  assert.throws(()=>registry.set('bad', white));
  assert.throws(()=>registry.set('BLD_1', null));

  console.log('test-asset-catalog: all assertions passed');
})().catch((err)=>{
  console.error(err);
  process.exit(1);
});
