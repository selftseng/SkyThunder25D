/**
 * SkyThunder 2.5D — 外部寫實 3D 模型（.glb / .gltf）載入與快取系統
 * 透過讀取 assets/models/manifest.json 決定要載入哪些敵軍 GLB 模型：
 * - 未設定檔案的單位不發送網路請求（確保 Console 0 個 404 錯誤），自動沿用程序化 PBR 模型。
 * - 已設定的 GLB 模型會自動進行包圍盒正規化縮放、中心對齊、朝向修正與材質獨立複製（避免受傷閃白互相干擾）。
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

// 各敵軍單位在戰場上的標準目標尺寸（世界單位）
const DEFAULT_TARGET_SIZE = {
  scout: 2.25,
  interceptor: 2.85,
  bomber: 4.5,
  carrier: 3.1,
  tank: 2.6,
  turret: 2.1,
};

const DEFAULT_BOSS_SIZE = 10.6;

const modelCache = new Map();
const bossModelCache = new Map();
let preloadStarted = false;

/**
 * 讀取 assets/models/manifest.json 並於背景預載所有已啟用的 .glb 敵軍模型
 */
export async function preloadEnemyModels() {
  if (preloadStarted) return;
  preloadStarted = true;

  let manifest;
  try {
    const res = await fetch('assets/models/manifest.json', { cache: 'no-cache' });
    if (!res.ok) return;
    manifest = await res.json();
  } catch {
    return;
  }

  const loader = new GLTFLoader();
  // 掛載 Draco 幾何壓縮解碼器，完整相容 Sketchfab 與開源 Draco 壓縮 .glb 模型
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
  loader.setDRACOLoader(dracoLoader);
  const tasks = [];

  const enemiesCfg = manifest?.enemies;
  if (enemiesCfg && typeof enemiesCfg === 'object') {
    for (const [unitType, cfg] of Object.entries(enemiesCfg)) {
      if (!cfg || !cfg.file || typeof cfg.file !== 'string' || !cfg.file.trim()) continue;
      const url = `assets/models/${cfg.file.trim()}`;
      tasks.push(
        loader
          .loadAsync(url)
          .then((gltf) => {
            modelCache.set(unitType, _normalizeGLTFScene(gltf.scene, DEFAULT_TARGET_SIZE[unitType] || 2.6, cfg));
            console.info(`[ModelLoader] 已載入寫實 3D 敵軍模型：${unitType} <- ${url}`);
          })
          .catch((err) => console.warn(`[ModelLoader] 載入 ${url} 失敗，改用內建模型：`, err))
      );
    }
  }

  const bossesCfg = manifest?.bosses;
  if (bossesCfg && typeof bossesCfg === 'object') {
    for (const [stageKey, cfg] of Object.entries(bossesCfg)) {
      if (!cfg || !cfg.file || typeof cfg.file !== 'string' || !cfg.file.trim()) continue;
      const url = `assets/models/${cfg.file.trim()}`;
      tasks.push(
        loader
          .loadAsync(url)
          .then((gltf) => {
            bossModelCache.set(stageKey, _normalizeGLTFScene(gltf.scene, DEFAULT_BOSS_SIZE, cfg));
            console.info(`[ModelLoader] 已載入寫實 3D Boss 模型：${stageKey} <- ${url}`);
          })
          .catch((err) => console.warn(`[ModelLoader] 載入 Boss ${url} 失敗，改用內建模型：`, err))
      );
    }
  }

  await Promise.all(tasks);
}

/**
 * 將任意來源（Sketchfab / Blender）的 GLB 模型自動正規化：
 * 1. 計算包圍盒中心並歸零
 * 2. 等比縮放至目標尺寸（再乘上 manifest.json 中的自訂 scale）
 * 3. 套用 rotY / rotX / rotZ 朝向修正（預設敵機面朝 +Z 飛向玩家）
 * 4. 抑制過曝環境反射（envMapIntensity = 0.55）
 */
function _normalizeGLTFScene(rawScene, baseTarget, cfg) {
  const wrapper = new THREE.Group();
  const inner = new THREE.Group();
  inner.add(rawScene);

  // 先套用使用者在 manifest.json 設定的朝向旋轉（度數）
  const deg = Math.PI / 180;
  rawScene.rotation.set(
    (cfg.rotX || 0) * deg,
    (cfg.rotY || 0) * deg,
    (cfg.rotZ || 0) * deg
  );

  rawScene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const userScale = typeof cfg.scale === 'number' && cfg.scale > 0 ? cfg.scale : 1.0;
  const normScale = (baseTarget / maxDim) * userScale;

  rawScene.position.sub(center);
  inner.scale.setScalar(normScale);
  inner.position.y = cfg.offsetY || 0;

  inner.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = false;
    obj.receiveShadow = false;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;
      if ('envMapIntensity' in mat) mat.envMapIntensity = 0.55;
      // 手機端使用 mediump 精度可大幅減少片元著色器耗能且肉眼無差異
      mat.precision = 'mediump';
      mat.needsUpdate = true;
    }
  });

  wrapper.add(inner);
  return wrapper;
}

export function hasCustomEnemyModel(unitType) {
  return modelCache.has(unitType);
}

export function hasCustomBossModel(stageKey) {
  return bossModelCache.has(stageKey);
}

function _cloneWithSharedMaterials(tpl) {
  // 受擊閃白已改採 Mesh 層級切換 HIT_FLASH_MAT，所有執行個體直接共用材質與貼圖，節省大量 GPU VRAM
  return tpl.clone(true);
}

/**
 * 複製一份敵軍 3D 模型（共享幾何與材質，效能極致化）
 */
export function cloneEnemyModel(unitType) {
  const tpl = modelCache.get(unitType);
  return tpl ? _cloneWithSharedMaterials(tpl) : null;
}

/**
 * 複製一份關卡 Boss 3D 模型
 */
export function cloneBossModel(stageKey) {
  const tpl = bossModelCache.get(stageKey);
  return tpl ? _cloneWithSharedMaterials(tpl) : null;
}
