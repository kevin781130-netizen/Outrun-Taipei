# V59 Asset Pipeline Spec（統一資產契約）

第二階段 pipeline：Blender → GLB → Three.js 統一資產。所有 3D 資產必須符合同一契約，
白模（procedural 程式化模型）保留為 fail-safe fallback。

## 1. 命名規則（9 類）

| 規則前綴 | 類別 | 對應白模來源 |
| --- | --- | --- |
| `BLD_` | 大樓 | `Full3DScene.cjs` instanced buildings（L173） |
| `RD_` | 道路 | road ribbon / `RD_` road segments |
| `GRD_` | 地面/地形 | ground ribbons、hills |
| `SLT_` | 路燈 | pole lights（L176、L330-335） |
| `SGN_` | 招牌 | street sign InstancedMesh（L198-204） |
| `VEH_Player_` | 玩家車 | `Vehicle3D.cjs` |
| `VEH_NPC_` | NPC 車 | traffic car groups（L231-246） |
| `LMK_` | 地標 | `TaipeiLandmarks.cjs` ROUTE_MODELS |
| `VEG_` | 其他場景物 | trees、props 等 |

`id` 必須以上述前綴開頭且剩餘部份非空；`validateAssetId` 校驗。

## 2. 座標契約

- 1 unit = 1m（GLB 以 1 Blender unit = 1m 為準）。
- Y-up，前進為 -Z（與現有世界座標一致：+X right, +Y up, -Z forward）。
- Pivot 必須在 Y=0（`verifyAssetModelContract` 驗證；旋轉必須為 identity）。
- LOD 與畫質分級由 `qualityTier` 預算控制（見第 3 節）。

## 3. 畫質分級預算

`createAssetSwapRegistry({loader, manifest, qualityTier})` 的 `qualityTier`
（`LOW` / `STANDARD` / `ULTRA`）決定載入的 GLB 必須通過的預算：

| tier | maxVertexCount | maxMeshCount |
| --- | --- | --- |
| LOW | 500 | 4 |
| STANDARD | 2000 | 8 |
| ULTRA | 8000 | 16 |

GLB 超過預算 → 視為載入失敗（fail-safe，保留白模）。

## 4. AssetSwapRegistry API

`createAssetSwapRegistry({loader, manifest, qualityTier})`：

- `loader`：GLTFLoader-like 物件（或 factory），需有非同步 `loadAsync(path)`。
  正式 runtime 使用 vendored `assets/vendor/three-r149/jsm/loaders/GLTFLoader.js`。
- `manifest`：`{ id: path }` 或 `{ id: {glb: path} }`；亦支援
  `{ id: {glbs: {LOW: path, STANDARD: path, ULTRA: path}}}` 以依 `qualityTier` 選檔。
- 回傳 registry：`.set(id, model)` 安裝白模（fail-safe fallback）、`.get(id)`、
  `.failures`（Set）、`.ready`（Promise）。

行為：

- GLB 載入成功且通過命名/座標契約與預算檢查後，以 GLB scene 取代該 id 的白模。
- GLB 尚未載入、載入失敗、模型契約違規或預算超限：保留既有白模，不崩潰。
- 絕不使用 `Math.random`（不污染 gameplay RNG）；不改動 2D 物理權威。

## 5. LOD

GLB 內嵌 LOD 子 mesh；預算計數載入 scene 的全部 vertices/meshes。

## 6. 5D 台北101 Vertical Slice 替換清單

路線 5D（curves `[0, 2.6, -2.7, 2.8, -2.3, 0]`、`traffic:32`、landmark `101`、
height 19000）：

| id（命名規則） | 現白模位置 | 目標 GLB（規劃） | 備註 |
| --- | --- | --- | --- |
| `BLD_*` | `Full3DScene.cjs` L173 | `assets/glb/BLD_*.glb` | 大樓 |
| `RD_*` | road ribbon | `assets/glb/RD_*.glb` | 道路 |
| `GRD_*` | ground ribbons | `assets/glb/GRD_*.glb` | 地形 |
| `SLT_*` | lights L176 / L330-335 | `assets/glb/SLT_*.glb` | 路燈 |
| `SGN_*` | signs L198-204 | `assets/glb/SGN_*.glb` | 招牌 |
| `VEH_Player_*` / `VEH_NPC_*` | vehicle / traffic cars | `assets/glb/VEH_*.glb` | 車 |
| `LMK_101` | `TaipeiLandmarks.cjs` `101` | `assets/glb/LMK_101.glb` | 台北101（height 19000） |
| `VEG_*` | trees/props | `assets/glb/VEG_*.glb` | 場景物 |

既有 `assets/third_party/quaternius-downtown/` 四個模型（Brick_Plain_1、
Brick_RedWhite_DoubleWindow、Metal_Window、DoorFrame_Trim）可作為 GLB 內容來源。
