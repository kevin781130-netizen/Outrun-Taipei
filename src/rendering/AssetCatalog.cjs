'use strict';

// Unified Taipei asset contract (V59). Pure CommonJS: no THREE import so the
// module loads in Node unit tests without a bundler. Models are validated and
// swapped by duck-typing (position/rotation/children/geometry). World
// coordinates: +X right, +Y up, -Z forward. Pivot Y=0. This module never
// touches gameplay physics, 2D physics authority, or Math.random.

const ASSET_NAME_RULES = ['BLD_','RD_','GRD_','SLT_','SGN_','VEH_Player_','VEH_NPC_','LMK_','VEG_'];
const QUALITY_TIERS = ['LOW','STANDARD','ULTRA'];
const QUALITY_TIER_BUDGETS = Object.freeze({
  // V59 asset pack ceilings are based on shipped GLB accessor/primitive counts:
  // the largest model has 4,896 vertices across 40 primitives.
  LOW: Object.freeze({maxVertexCount:1500,maxMeshCount:24}),
  STANDARD: Object.freeze({maxVertexCount:6000,maxMeshCount:48}),
  ULTRA: Object.freeze({maxVertexCount:12000,maxMeshCount:64})
});

function isValidAssetId(id){
  if (typeof id !== 'string') return false;
  if (id.includes('/') || id.includes('\\')) return false;
  return ASSET_NAME_RULES.some((prefix) => id.startsWith(prefix) && id.length > prefix.length);
}

function validateAssetId(id){
  if (!isValidAssetId(id)) throw new TypeError('invalid asset id: ' + String(id));
}

function isObject3DLike(value){
  return !!value && typeof value === 'object' && Array.isArray(value.children);
}

function extractScene(load){
  if (!load || typeof load !== 'object') throw new TypeError('loader result must be an object');
  if (load.scene && isObject3DLike(load.scene)) return load.scene;
  if (isObject3DLike(load)) return load;
  throw new TypeError('loader result must expose a scene (Object3D-like with children)');
}

function verifyAssetModelContract(model){
  if (!isObject3DLike(model)) throw new TypeError('asset model must be Object3D-like (children array)');
  const pos = model.position;
  if (!pos || typeof pos.x !== 'number' || typeof pos.y !== 'number' || typeof pos.z !== 'number'){
    throw new TypeError('asset model requires position');
  }
  if (Math.abs(pos.y) > 1e-6) throw new Error('asset pivot must be at Y=0');
  const rot = model.rotation;
  if (rot && (Math.abs(rot.x) > 1e-9 || Math.abs(rot.y) > 1e-9 || Math.abs(rot.z) > 1e-9)){
    throw new Error('asset model must keep identity rotation (Y-up / -Z forward)');
  }
  return model;
}

function countModelStats(root){
  let vertices = 0;
  let meshes = 0;
  const stack = [root];
  while (stack.length){
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (node.geometry && node.geometry.attributes && node.geometry.attributes.position){
      vertices += node.geometry.attributes.position.count;
      meshes++;
    }
    if (Array.isArray(node.children)) for (const child of node.children) stack.push(child);
  }
  return {vertices, meshes};
}

function checkQualityBudget(stats, qualityTier){
  const budget = QUALITY_TIER_BUDGETS[qualityTier];
  if (!budget) throw new TypeError('unknown qualityTier: ' + String(qualityTier));
  if (stats.vertices > budget.maxVertexCount) throw new Error('vertex budget exceeded for ' + qualityTier + ': ' + stats.vertices + ' > ' + budget.maxVertexCount);
  if (stats.meshes > budget.maxMeshCount) throw new Error('mesh budget exceeded for ' + qualityTier + ': ' + stats.meshes + ' > ' + budget.maxMeshCount);
}

function normalizeManifest(manifest){
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new TypeError('manifest must be an object');
  const out = {};
  for (const id of Object.keys(manifest)){
    validateAssetId(id);
    const entry = manifest[id];
    if (typeof entry === 'string') out[id] = {glb: entry};
    else if (entry && typeof entry === 'object'){
      if (typeof entry.glb === 'string') out[id] = {glb: entry.glb, lod: entry.lod};
      else if (entry.glbs && typeof entry.glbs === 'object') out[id] = {glbs: entry.glbs};
      else throw new TypeError('manifest entry for ' + id + ' must be a path string or {glb:...}/{glbs:{...}}');
    } else throw new TypeError('manifest entry for ' + id + ' must be a path string or {glb:...}');
  }
  return out;
}

function resolveGlbPath(entry, qualityTier){
  if (typeof entry === 'string') return entry;
  if (entry && typeof entry === 'object'){
    if (typeof entry.glb === 'string') return entry.glb;
    if (entry.glbs && typeof entry.glbs[qualityTier] === 'string') return entry.glbs[qualityTier];
  }
  throw new TypeError('no GLB path for qualityTier ' + String(qualityTier));
}

function resolveLoader(loader){
  if (typeof loader === 'function') return loader();
  if (loader && typeof loader.loadAsync === 'function') return loader;
  throw new TypeError('loader must be a GLTFLoader-like object with loadAsync (or a factory returning one)');
}

function createAssetSwapRegistry({loader, manifest, qualityTier}){
  if (!QUALITY_TIERS.includes(qualityTier)) throw new TypeError('qualityTier must be LOW, STANDARD or ULTRA');
  const normalized = normalizeManifest(manifest);
  const loaderInstance = resolveLoader(loader);
  const registry = {
    models: {},
    failures: new Set(),
    set(id, model){
      validateAssetId(id);
      if (!model || typeof model !== 'object') throw new TypeError('model required');
      registry.models[id] = model;
      return model;
    },
    get(id){
      return registry.models[id];
    }
  };
  registry.ready = Promise.resolve(registry);
  const ids = Object.keys(normalized);
  if (!ids.length) return registry;
  const loads = ids.map((id)=>{
    let path;
    try { path = resolveGlbPath(normalized[id], qualityTier); }
    catch (err){
      registry.failures.add(id);
      return Promise.resolve();
    }
    return Promise.resolve()
      .then(()=>loaderInstance.loadAsync(path))
      .then((load)=>{
        const scene = extractScene(load);
        verifyAssetModelContract(scene);
        checkQualityBudget(countModelStats(scene), qualityTier);
        registry.models[id] = scene;
      })
      .catch(()=>{
        registry.failures.add(id);
      });
  });
  registry.ready = Promise.all(loads).then(()=>registry);
  return registry;
}

module.exports = {
  ASSET_NAME_RULES,
  QUALITY_TIERS,
  QUALITY_TIER_BUDGETS,
  isValidAssetId,
  validateAssetId,
  verifyAssetModelContract,
  countModelStats,
  checkQualityBudget,
  createAssetSwapRegistry
};
