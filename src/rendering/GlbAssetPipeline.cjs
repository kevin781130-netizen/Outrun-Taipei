'use strict';
// V59 optional GLB progressive-swap pipeline. Pure CommonJS with no THREE import
// so it loads in Node unit tests and inside the offline hybrid bundle.
//
// Contract: GLB models are a progressive enhancement, never a requirement. When
// there is no loader, no manifest, no browser network, an unreachable file, a
// contract violation or a quality-budget violation, every mount keeps its
// existing white-box model untouched. This module never calls Math.random,
// never reads the wall clock and never touches gameplay/physics state.
const {createAssetSwapRegistry,isValidAssetId}=require('./AssetCatalog.cjs');

const ASSET_PACK_DIR='assets/models/taipei-v1';
const MANIFEST_NAME='manifest.json';
const GLB_SUFFIX='.glb';

// Blender pack manifest ({assets:{ID:{glb:{path}}}}) → AssetCatalog manifest
// ({ID:{glb:'assets/models/taipei-v1/ID.glb'}}). Unknown ids are dropped.
function buildTaipeiAssetManifest(pack,options){
 options=options||{};
 const base=(options.basePath||ASSET_PACK_DIR).replace(/[\\/]+$/,'');
 const assets=pack&&pack.assets;
 if(!assets||typeof assets!=='object'||Array.isArray(assets))return null;
 const out={};
 for(const id of Object.keys(assets)){
  if(!isValidAssetId(id))continue;
  const entry=assets[id];
  const raw=entry&&entry.glb&&typeof entry.glb.path==='string'?entry.glb.path:null;
  if(!raw)continue;
  const file=raw.split(/[\\/]/).pop();
  if(!file||!file.toLowerCase().endsWith(GLB_SUFFIX))continue;
  out[id]={glb:base+'/'+file};
 }
 return Object.keys(out).length?out:null;
}

// Fetch the shipped pack manifest. Resolves null (never rejects) when the host
// has no fetch, the file is missing, or the body is not valid JSON.
function loadTaipeiAssetManifest(options){
 options=options||{};
 const path=(options.basePath||ASSET_PACK_DIR)+'/'+MANIFEST_NAME;
 const fetchImpl=options.fetchImpl||(typeof fetch==='function'?fetch:null);
 if(!fetchImpl)return Promise.resolve(null);
 return Promise.resolve()
  .then(()=>fetchImpl(path))
  .then((response)=>{
   if(!response||response.ok===false||typeof response.json!=='function')return null;
   return response.json();
  })
  .then((pack)=>{
   if(!pack)return null;
   try{return buildTaipeiAssetManifest(pack,options);}catch(_){return null;}
  })
  .catch(()=>null);
}

// Resolve a GLTFLoader-like object ({loadAsync(path)}) from a Three.js build.
// Returns null when the host page does not provide one: the caller then keeps
// its white-box models (fail-safe, no partial swap).
function createGlbLoaderFromThree(THREE){
 const Ctor=THREE&&(THREE.GLTFLoader||(THREE.LoaderUtils&&THREE.LoaderUtils.GLTFLoader));
 if(typeof Ctor!=='function')return null;
 try{
  const loader=new Ctor();
  if(!loader||typeof loader.loadAsync!=='function')return null;
  return loader;
 }catch(_){return null;}
}

function disposeObject3D(root){
 if(!root||typeof root.traverse!=='function')return;
 root.traverse((node)=>{
  if(!node)return;
  if(node.geometry&&typeof node.geometry.dispose==='function')node.geometry.dispose();
  const material=node.material;
  if(material){
   const list=Array.isArray(material)?material:[material];
   for(const item of list){
    if(!item)continue;
    if(item.map&&typeof item.map.dispose==='function')item.map.dispose();
    if(typeof item.dispose==='function')item.dispose();
   }
  }
 });
}

// Mount: {id, anchor():Object3D|null, onModel(model), onRestore()}.
// anchor()/onModel() are optional so a mount can be pure bookkeeping.
function createTaipeiAssetSwap(options){
 options=options||{};
 const THREE=options.THREE;
 const qualityTier=options.qualityTier||'STANDARD';
 const mounts=Array.isArray(options.mounts)?options.mounts.slice():[];
 let registry=null,ready=Promise.resolve(null),disposed=false;
 const state=new Map();// id -> 'pending'|'swapped'|'failed'
 for(const mount of mounts)state.set(mount.id,'pending');
 let swapped=0;
 const manifest=(options.manifest&&typeof options.manifest==='object')?options.manifest:null;
 const loader=options.loader||null;
 if(manifest&&loader&&!disposed){
  registry=createAssetSwapRegistry({loader,manifest,qualityTier});
  ready=registry.ready.then(()=>registry).catch(()=>registry);
 }
 function fail(mount){
  state.set(mount.id,'failed');
  if(typeof mount.onRestore==='function')mount.onRestore();
 }
 function apply(mount,model){
  state.set(mount.id,'swapped');
  swapped++;
  if(typeof mount.onModel==='function')mount.onModel(model);
 }
 // Poll the registry once per frame; cheap when nothing has loaded yet.
 function update(){
  if(disposed||!registry)return {swapped,pending:0,failed:0};
  let pending=0,failed=0;
  for(const mount of mounts){
   const phase=state.get(mount.id);
   if(phase==='swapped')continue;
   if(registry.failures&&registry.failures.has(mount.id)){fail(mount);failed++;continue;}
   const model=typeof registry.get==='function'?registry.get(mount.id):null;
   if(!model){pending++;continue;}
   const anchor=typeof mount.anchor==='function'?mount.anchor():mount.anchor;
   // A mount without an anchor handles parenting itself (e.g. the player car,
   // whose root group is replaced when the paint colour changes).
   if(!anchor&&typeof mount.onModel!=='function'){pending++;continue;}
   if(anchor&&typeof anchor.add==='function'){
    if(model.parent&&typeof model.parent.remove==='function')model.parent.remove(model);
    anchor.add(model);
   }
   apply(mount,model);
  }
  return {swapped,pending,failed};
 }
 function dispose(){
  if(disposed)return;disposed=true;
  if(!registry)return;
  for(const mount of mounts){
   if(state.get(mount.id)!=='swapped')continue;
   const model=typeof registry.get==='function'?registry.get(mount.id):null;
   if(model&&model.parent&&typeof model.parent.remove==='function')model.parent.remove(model);
   disposeObject3D(model);
  }
 }
 return {
  registry,ready,update,dispose,
  get active(){return !!registry;},
  get swapped(){return swapped;},
  get status(){
   let pending=0,failed=0;
   for(const mount of mounts){
    const phase=state.get(mount.id);
    if(phase==='pending')pending++;
    else if(phase==='failed')failed++;
   }
   return {active:!!registry,swapped,pending,failed};
  }
 };
}

module.exports={
 ASSET_PACK_DIR,MANIFEST_NAME,
 buildTaipeiAssetManifest,loadTaipeiAssetManifest,createGlbLoaderFromThree,
 createTaipeiAssetSwap
};