/**
 * SkyThunder 2.5D — 外部寫實 3D 模型（.glb / .gltf）多變體隨機載入與快取系統
 * - 支援每個敵軍類型配置多款寫實 .glb 變體（variants 陣列），生成時隨機抽取，豐富各關卡視覺變化。
 * - 支援 lazy: true 延遲背景載入（較大王牌戰機不佔首頁進場頻寬，下載完成即自動加入隨機池）。
 * - 內建 Draco 解碼器、自動包圍盒縮放、朝向校正、高對比調色（tint/emissive）與零洩漏材質共享。
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

const DEFAULT_TARGET_SIZE = {
  scout: 2.25,
  interceptor: 2.85,
  bomber: 4.5,
  carrier: 3.4,
  tank: 2.6,
  turret: 2.1,
};

const DEFAULT_BOSS_SIZE = 10.6;

// 每個 unitType 對應一個已載入的模板陣列（支援多變體隨機抽樣）
const modelPoolCache = new Map();
const bossModelCache = new Map();
let preloadStarted = false;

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
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
  loader.setDRACOLoader(dracoLoader);

  const immediateTasks = [];
  const lazyJobs = [];

  const enqueueEnemyEntry = (unitType, cfg) => {
    if (!cfg || !cfg.file || typeof cfg.file !== 'string' || !cfg.file.trim()) return;
    const url = `assets/models/${cfg.file.trim()}`;
    const run = () =>
      loader
        .loadAsync(url)
        .then((gltf) => {
          const tpl = _normalizeGLTFScene(gltf.scene, DEFAULT_TARGET_SIZE[unitType] || 2.6, cfg);
          if (!modelPoolCache.has(unitType)) modelPoolCache.set(unitType, []);
          modelPoolCache.get(unitType).push(tpl);
          console.info(`[ModelLoader] 已載入寫實 3D 敵軍變體：${unitType} <- ${url}`);
        })
        .catch((err) => console.warn(`[ModelLoader] 載入 ${url} 失敗，略過此變體：`, err));

    if (cfg.lazy) lazyJobs.push(run);
    else immediateTasks.push(run());
  };

  const enemiesCfg = manifest?.enemies;
  if (enemiesCfg && typeof enemiesCfg === 'object') {
    for (const [unitType, cfg] of Object.entries(enemiesCfg)) {
      if (!cfg) continue;
      if (Array.isArray(cfg.variants)) {
        for (const v of cfg.variants) enqueueEnemyEntry(unitType, v);
      } else {
        enqueueEnemyEntry(unitType, cfg);
      }
    }
  }

  const bossesCfg = manifest?.bosses;
  if (bossesCfg && typeof bossesCfg === 'object') {
    for (const [stageKey, cfg] of Object.entries(bossesCfg)) {
      if (!cfg || !cfg.file || typeof cfg.file !== 'string' || !cfg.file.trim()) continue;
      const url = `assets/models/${cfg.file.trim()}`;
      const runBoss = () =>
        loader
          .loadAsync(url)
          .then((gltf) => {
            bossModelCache.set(stageKey, _normalizeGLTFScene(gltf.scene, DEFAULT_BOSS_SIZE, cfg));
            console.info(`[ModelLoader] 已載入寫實 3D Boss 模型：${stageKey} <- ${url}`);
          })
          .catch((err) => console.warn(`[ModelLoader] 載入 Boss ${url} 失敗，改用內建模型：`, err));
      if (cfg.lazy) lazyJobs.push(runBoss);
      else immediateTasks.push(runBoss());
    }
  }

  await Promise.all(immediateTasks);

  // 較大的王牌戰機變體在開頁完成後 2.2 秒才於背景逐一靜默載入，確保首頁進場 0 延遲
  if (lazyJobs.length > 0) {
    window.setTimeout(async () => {
      for (const job of lazyJobs) {
        await job();
      }
    }, 2200);
  }
}

function _normalizeGLTFScene(rawScene, baseTarget, cfg) {
  const wrapper = new THREE.Group();
  const inner = new THREE.Group();
  inner.add(rawScene);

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
      if ('envMapIntensity' in mat) mat.envMapIntensity = 0.65;
      if (cfg.tint && mat.color) {
        mat.color.set(cfg.tint);
      }
      if (cfg.emissive && mat.emissive) {
        mat.emissive.set(cfg.emissive);
        mat.emissiveIntensity = typeof cfg.emissiveIntensity === 'number' ? cfg.emissiveIntensity : 0.28;
      }
      mat.precision = 'mediump';
      mat.needsUpdate = true;
    }
  });

  wrapper.add(inner);
  return wrapper;
}

export function hasCustomEnemyModel(unitType) {
  const pool = modelPoolCache.get(unitType);
  return Boolean(pool && pool.length > 0);
}

export function hasCustomBossModel(stageKey) {
  return bossModelCache.has(stageKey);
}

/**
 * 從該類型的寫實 3D 模型變體池中隨機挑選一款複製上場（共享材質零洩漏）
 */
export function cloneEnemyModel(unitType) {
  const pool = modelPoolCache.get(unitType);
  if (!pool || pool.length === 0) return null;
  const tpl = pool.length === 1 ? pool[0] : pool[Math.floor(Math.random() * pool.length)];
  return tpl.clone(true);
}

export function cloneBossModel(stageKey) {
  const tpl = bossModelCache.get(stageKey);
  return tpl ? tpl.clone(true) : null;
}
