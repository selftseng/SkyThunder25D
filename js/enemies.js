/**
 * SkyThunder 2.5D — 4 大關卡專屬敵軍、難度倍率系統與 4 大多階段變形 Boss 有限狀態機（FSM）
 * - Stage 1 (city)  ：霓虹都市前線  / IRON STRIDER MK-I（雙足步行坦克）
 * - Stage 2 (desert)：沙漠軍事基地  / SANDSTORM FORTRESS（沙漠重裝履帶移動要塞）
 * - Stage 3 (ocean) ：太平洋航母艦隊 / AEGIS TITAN CVN-09（超巨型雙艦島航空母艦）
 * - Stage 4 (space) ：外太空異星基地 / OMEGA OVERMIND（異星核心母體要塞）
 */

import * as THREE from 'three';
import { WORLD, ENEMY_CFG, STAGES, DIFFICULTY_CFG } from './config.js?v=20270101s';
import { createPBRArmorMaps } from './sprites.js?v=20270101';
import { preloadEnemyModels, hasCustomEnemyModel, cloneEnemyModel, hasCustomBossModel, cloneBossModel } from './modelLoader.js?v=20270101j';

let nextTargetId = 1;

/* ================== 8 大關卡專屬 PBR 軍武材質庫（按需延遲生成，消除開頁卡頓） ================== */

const PBR_SPECS = {
  city_scout: ['#8c2d38', '#e63946', false],
  city_heavy: ['#334155', '#dc2626', true],
  city_ground: ['#4d5d42', '#2c3626', false],

  skyfort_scout: ['#475569', '#38bdf8', false],
  skyfort_heavy: ['#334155', '#0ea5e9', true],
  skyfort_ground: ['#475569', '#94a3b8', true],

  desert_scout: ['#a67c52', '#d97706', false],
  desert_heavy: ['#8c6d46', '#b45309', true],
  desert_ground: ['#9c8259', '#5c4b32', false],

  maglev_scout: ['#27272a', '#22f3ff', false],
  maglev_heavy: ['#1e1b4b', '#ff2ec4', true],
  maglev_ground: ['#312e81', '#22f3ff', true],

  ocean_scout: ['#3b526b', '#38bdf8', false],
  ocean_heavy: ['#2c3e52', '#f59e0b', true],
  ocean_ground: ['#334155', '#94a3b8', true],

  volcano_scout: ['#451a03', '#f97316', false],
  volcano_heavy: ['#292524', '#ea580c', true],
  volcano_ground: ['#44403c', '#f59e0b', true],

  glacier_scout: ['#94a3b8', '#38bdf8', false],
  glacier_heavy: ['#64748b', '#0ea5e9', true],
  glacier_ground: ['#cbd5e1', '#0284c7', false],

  blackhole_scout: ['#2a1b4e', '#22d3ee', false],
  blackhole_heavy: ['#1e1538', '#c026d3', true],
  blackhole_ground: ['#312e81', '#a855f7', true],

  carrier: ['#3f6212', '#facc15', true],
  bossRed: ['#881d25', '#f59e0b', true],
};

const pbrSets = {};
function getPBRSet(key) {
  const k = PBR_SPECS[key] ? key : 'city_heavy';
  if (!pbrSets[k]) {
    const [base, accent, stripe] = PBR_SPECS[k];
    pbrSets[k] = createPBRArmorMaps(base, accent, stripe);
  }
  return pbrSets[k];
}

const PBR_MAT_CACHE = new Map();
function makePBRMat(key, roughness = 0.62, metalness = 0.32) {
  const cacheKey = `${key}_${roughness}_${metalness}`;
  if (PBR_MAT_CACHE.has(cacheKey)) return PBR_MAT_CACHE.get(cacheKey);
  const m = getPBRSet(key);
  const mat = new THREE.MeshStandardMaterial({
    map: m.map,
    bumpMap: m.bumpMap,
    bumpScale: 0.03,
    roughnessMap: m.roughnessMap,
    roughness,
    metalness,
    envMapIntensity: 0.45, // 抑制環境反射過曝，徹底避免機翼與裝甲泛白
  });
  PBR_MAT_CACHE.set(cacheKey, mat);
  return mat;
}

const GLASS_MAT_CACHE = new Map();
function makeGlassMat(tintHex, emissiveHex) {
  const cacheKey = `${tintHex}_${emissiveHex}`;
  if (GLASS_MAT_CACHE.has(cacheKey)) return GLASS_MAT_CACHE.get(cacheKey);
  // 改用輕量高反光 StandardMaterial 並快取共用，手機端幀數大幅提升
  const mat = new THREE.MeshStandardMaterial({
    color: tintHex,
    emissive: emissiveHex,
    emissiveIntensity: 0.38,
    roughness: 0.12,
    metalness: 0.65,
    envMapIntensity: 0.7,
  });
  GLASS_MAT_CACHE.set(cacheKey, mat);
  return mat;
}

function createExtrudedShape(points, depth = 0.1, bevel = 0.025) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], i) => {
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, depth * 0.5, 0);
  return geo;
}

function createNoseCone(radius = 0.3, length = 0.9) {
  const pts = [
    new THREE.Vector2(0, length),
    new THREE.Vector2(radius * 0.4, length * 0.68),
    new THREE.Vector2(radius * 0.8, length * 0.32),
    new THREE.Vector2(radius, 0),
  ];
  const geo = new THREE.LatheGeometry(pts, 12);
  geo.rotateX(Math.PI / 2);
  return geo;
}

// 共用幾何體快取（所有敵機與地面單位複用同一份 Geometry，杜絕波次生成時的卡頓與 GPU 記憶體洩漏）
const GEO_CACHE = new Map();
function getCachedGeo(key, builder) {
  if (!GEO_CACHE.has(key)) {
    GEO_CACHE.set(key, builder());
  }
  return GEO_CACHE.get(key);
}

// 全域共用極輕量受擊閃光材質（切換 Mesh.material 而非修改共用材質屬性，零記憶體洩漏且零白化 Bug）
const HIT_FLASH_MAT = new THREE.MeshBasicMaterial({ color: 0xffb366 });

/**
 * 高效能零洩漏受擊閃光：暫時切換為共享 HIT_FLASH_MAT，結束後還原原材質，
 * 所有同款敵機與 GLB 模型皆可 100% 共享材質，極大化手機 60 FPS 流暢度。
 */
function setGroupFlash(root, isFlashing) {
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    if (isFlashing) {
      if (obj.material !== HIT_FLASH_MAT) {
        obj.userData._origMat = obj.material;
        obj.material = HIT_FLASH_MAT;
      }
    } else if (obj.userData._origMat) {
      obj.material = obj.userData._origMat;
      obj.userData._origMat = null;
    }
  });
}

// 全域共用敵軍共用基礎材質（徹底消除每隻敵機生成時重複建立材質造成的 GPU 卡頓）
const SHARED_GUN_METAL = new THREE.MeshStandardMaterial({ color: 0x263244, roughness: 0.45, metalness: 0.72, envMapIntensity: 0.5 });
const SHARED_TRACK_MAT = new THREE.MeshStandardMaterial({ color: 0x181b20, roughness: 0.92, metalness: 0.18, envMapIntensity: 0.25 });
const SHARED_DARK_ARMOR = new THREE.MeshStandardMaterial({ color: 0x2d3748, roughness: 0.75, metalness: 0.35, envMapIntensity: 0.4 });
const SHARED_CONCRETE_MAT = new THREE.MeshStandardMaterial({ color: 0x3a414c, roughness: 0.92, metalness: 0.1, envMapIntensity: 0.3 });
const SHARED_RING_GOLD = new THREE.MeshStandardMaterial({ color: 0xca8a04, roughness: 0.6, metalness: 0.35, envMapIntensity: 0.45 });
const SHARED_ERA_MAT = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.65, metalness: 0.45, envMapIntensity: 0.45 });

/* ================== 關卡專屬敵軍單位 ================== */

class EnemyUnit {
  constructor(scene, type, x, z, stageKey, diffCfg, opts = {}) {
    this.id = nextTargetId++;
    this.scene = scene;
    this.type = type;
    this.stageKey = stageKey; // 'city' | 'desert' | 'ocean' | 'space'
    this.diff = diffCfg;
    this.x = x;
    this.z = z;
    this.opts = opts;

    const cfg = ENEMY_CFG[type.toUpperCase()];
    const stageIdx = Math.max(0, STAGES.findIndex((s) => s.key === stageKey));
    const stageMult = 1.0 + stageIdx * 0.08;
    this.hp = Math.round(cfg.hp * diffCfg.enemyHpMult * stageMult);
    this.maxHp = this.hp;
    this.radius = cfg.radius;
    this.score = Math.round(cfg.score * diffCfg.scoreMult);
    this.isGround = cfg.isGround;
    this.y = this.isGround ? WORLD.GROUND_Y + 0.32 : WORLD.AIR_Y;
    this.isBossPart = false;
    this.alive = true;

    this.age = 0;
    this.fireTimer = (opts.initialFireDelay ?? (0.8 + Math.random() * 0.9)) * diffCfg.fireRateMult;
    this.flashTimer = 0;
    this.flashCooldown = 0;
    this.drop = opts.drop || null;
    this.vx = opts.vx || 0;
    this.vz = opts.vz || (this.isGround ? WORLD.SCROLL_SPEED : cfg.speed);

    this.radarDish = null;
    this.turretHead = null;
    this.rotorBlade = null;
    this.mesh = this._buildMesh();
    this.mesh.position.set(this.x, this.y, this.z);
    this.scene.add(this.mesh);
  }

  _buildMesh() {
    // 若 assets/models/manifest.json 已設定對應寫實 .glb 3D 模型，優先自動載入使用
    if (hasCustomEnemyModel(this.type)) {
      const customMesh = cloneEnemyModel(this.type);
      if (customMesh) return customMesh;
    }

    const g = new THREE.Group();
    const gunMetal = SHARED_GUN_METAL;
    const trackMat = SHARED_TRACK_MAT;
    const isSpace = this.stageKey === 'blackhole';

    if (this.type === 'scout') {
      const bodyMat = makePBRMat(`${this.stageKey}_scout`, 0.6, 0.32);
      if (isSpace) {
        const core = new THREE.Mesh(
          getCachedGeo('space_scout_core', () => createExtrudedShape([[0, 1.25], [0.32, 0.45], [0.38, -0.85], [-0.38, -0.85], [-0.32, 0.45]], 0.22, 0.04)),
          bodyMat
        );
        const forkL = new THREE.Mesh(
          getCachedGeo('space_scout_fork', () => createExtrudedShape([[-0.3, 0.3], [-1.15, 0.95], [-1.25, 0.55], [-0.95, -0.75], [-0.35, -0.55]], 0.07, 0.02)),
          bodyMat
        );
        const forkR = forkL.clone();
        forkR.scale.x = -1;
        const glowStrip = new THREE.Mesh(getCachedGeo('space_glow', () => new THREE.BoxGeometry(0.16, 0.06, 1.35)), new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
        glowStrip.position.set(0, 0.14, -0.05);
        g.add(core, forkL, forkR, glowStrip);
      } else {
        const fuselage = new THREE.Mesh(
          getCachedGeo('scout_fuselage', () => createExtrudedShape([[0, 1.2], [0.24, 0.45], [0.28, -0.85], [0.16, -1.05], [-0.16, -1.05], [-0.28, -0.85], [-0.24, 0.45]], 0.22, 0.04)),
          bodyMat
        );
        const nose = new THREE.Mesh(getCachedGeo('scout_nose', () => createNoseCone(0.2, 0.78)), gunMetal);
        nose.position.set(0, 0, 1.15);
        const wing = new THREE.Mesh(
          getCachedGeo('scout_wing', () => createExtrudedShape([[-0.22, 0.38], [-1.18, -0.25], [-1.1, -0.48], [-0.24, -0.35], [0.24, -0.35], [1.1, -0.48], [1.18, -0.25], [0.22, 0.38]], 0.055, 0.015)),
          bodyMat
        );
        const hTail = new THREE.Mesh(
          getCachedGeo('scout_htail', () => createExtrudedShape([[-0.2, -0.58], [-0.62, -0.88], [-0.55, -1.02], [-0.18, -0.92], [0.18, -0.92], [0.55, -1.02], [0.62, -0.88], [0.2, -0.58]], 0.045, 0.012)),
          bodyMat
        );
        const vFin = new THREE.Mesh(getCachedGeo('scout_vfin', () => new THREE.BoxGeometry(0.05, 0.46, 0.55)), bodyMat);
        vFin.position.set(0, 0.26, -0.78);
        const canopy = new THREE.Mesh(getCachedGeo('scout_canopy', () => new THREE.SphereGeometry(0.15, 8, 8)), makeGlassMat(0x1f0a0f, 0xff5533));
        canopy.scale.set(0.85, 0.7, 2.2);
        canopy.position.set(0, 0.16, 0.45);
        const flame = new THREE.Mesh(
          getCachedGeo('scout_flame', () => new THREE.ConeGeometry(0.1, 0.5, 6)),
          new THREE.MeshBasicMaterial({ color: 0xff8833, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending })
        );
        flame.rotation.x = -Math.PI / 2;
        flame.position.set(0, 0, -1.28);
        g.add(fuselage, nose, wing, hTail, vFin, canopy, flame);
      }
      if (this.stageKey === 'jungle') {
        // 第 5 關熱帶叢林：加裝高速旋轉主旋翼（武裝攻擊直升機風格）
        const rotor = new THREE.Group();
        rotor.position.set(0, 0.36, 0.1);
        const r1 = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.04, 0.14), gunMetal);
        const r2 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 2.3), gunMetal);
        rotor.add(r1, r2);
        g.add(rotor);
        this.rotorBlade = rotor;
      } else if (this.stageKey === 'maglev') {
        // 第 4 關賽博磁浮：機翼加裝發光青藍霓虹光條
        const neon = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.04, 0.09), new THREE.MeshBasicMaterial({ color: 0x22f3ff }));
        neon.position.set(0, 0.09, -0.2);
        g.add(neon);
      } else if (this.stageKey === 'volcano') {
        // 第 6 關火山熔岩：機背加裝發光高溫橘紅散熱鰭片
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.12, 1.15), new THREE.MeshBasicMaterial({ color: 0xff6b2b }));
        vent.position.set(0, 0.16, -0.1);
        g.add(vent);
      } else if (this.stageKey === 'glacier') {
        // 第 7 關極地冰川：機翼加裝冰藍冷卻條
        const ice = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.04, 0.1), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
        ice.position.set(0, 0.09, -0.15);
        g.add(ice);
      }
      g.scale.setScalar(0.82);
    } else if (this.type === 'interceptor') {
      const hullMat = makePBRMat(`${this.stageKey}_heavy`, 0.38, 0.68);
      const missileMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.3 });
      // 參考真實 Su-27 / Su-35 Flanker（側衛）：雙發寬距引擎＋大型邊條翼＋獨立平尾＋雙垂尾＋翼下飛彈
      const fuselage = new THREE.Mesh(
        createExtrudedShape([[0, 1.48], [0.32, 0.65], [0.5, 0.05], [0.52, -1.05], [-0.52, -1.05], [-0.5, 0.05], [-0.32, 0.65]], 0.28, 0.045),
        hullMat
      );
      fuselage.castShadow = true;
      const nose = new THREE.Mesh(createNoseCone(0.24, 0.92), gunMetal);
      nose.position.set(0, 0, 1.42);
      const wing = new THREE.Mesh(
        createExtrudedShape(
          [[-0.4, 0.35], [-1.62, -0.38], [-1.52, -0.66], [-0.42, -0.45], [0.42, -0.45], [1.52, -0.66], [1.62, -0.38], [0.4, 0.35]],
          0.065,
          0.018
        ),
        hullMat
      );
      wing.castShadow = true;
      const hTail = new THREE.Mesh(
        createExtrudedShape(
          [[-0.42, -0.68], [-1.02, -1.02], [-0.94, -1.2], [-0.42, -1.05], [0.42, -1.05], [0.94, -1.2], [1.02, -1.02], [0.42, -0.68]],
          0.05,
          0.012
        ),
        hullMat
      );
      const vFinGeo = new THREE.BoxGeometry(0.06, 0.56, 0.66);
      const finL = new THREE.Mesh(vFinGeo, hullMat);
      finL.position.set(-0.44, 0.3, -0.78);
      finL.rotation.z = -0.18;
      const finR = new THREE.Mesh(vFinGeo, hullMat);
      finR.position.set(0.44, 0.3, -0.78);
      finR.rotation.z = 0.18;
      const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), makeGlassMat(0x2e1a05, isSpace ? 0xc026d3 : 0xffaa00));
      canopy.scale.set(0.88, 0.72, 2.35);
      canopy.position.set(0, 0.2, 0.58);
      // 翼下掛載飛彈 + 雙金屬尾噴嘴
      for (const nx of [-0.95, 0.95]) {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.72, 6), missileMat);
        m.rotation.x = Math.PI / 2;
        m.position.set(nx, -0.1, -0.2);
        g.add(m);
      }
      for (const ex of [-0.28, 0.28]) {
        const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.35, 10), gunMetal);
        noz.rotation.x = Math.PI / 2;
        noz.position.set(ex, -0.02, -1.16);
        g.add(noz);
      }
      g.add(fuselage, nose, wing, hTail, finL, finR, canopy);
      g.scale.setScalar(0.86);
    } else if (this.type === 'bomber') {
      // 參考真實 B-1B Lancer 超音速可變翼戰略轟炸機：極修長針狀機首＋四具並聯式引擎短艙＋十字尾翼
      const mat = makePBRMat(`${this.stageKey}_heavy`, 0.4, 0.68);
      const fuselage = new THREE.Mesh(
        createExtrudedShape([[0, 2.25], [0.48, 1.15], [0.62, -1.65], [0.28, -2.1], [-0.28, -2.1], [-0.62, -1.65], [-0.48, 1.15]], 0.46, 0.06),
        mat
      );
      fuselage.castShadow = true;
      const nose = new THREE.Mesh(createNoseCone(0.36, 1.25), gunMetal);
      nose.position.set(0, 0, 2.15);
      const wing = new THREE.Mesh(
        createExtrudedShape(
          [[-0.5, 0.65], [-2.85, -0.68], [-2.68, -1.12], [-0.55, -0.62], [0.55, -0.62], [2.68, -1.12], [2.85, -0.68], [0.5, 0.65]],
          0.14,
          0.025
        ),
        mat
      );
      wing.castShadow = true;
      const tailPlane = new THREE.Mesh(
        createExtrudedShape(
          [[-0.25, -1.45], [-1.25, -1.95], [-1.15, -2.18], [-0.22, -1.92], [0.22, -1.92], [1.15, -2.18], [1.25, -1.95], [0.25, -1.45]],
          0.08,
          0.015
        ),
        mat
      );
      tailPlane.position.y = 0.52;
      const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.92, 0.95), mat);
      vFin.position.set(0, 0.58, -1.72);
      const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), makeGlassMat(0x1f0a0a, isSpace ? 0xc026d3 : 0xff2244));
      cockpit.scale.set(1.05, 0.62, 1.85);
      cockpit.position.set(0, 0.3, 1.15);
      for (const px of [-1.28, -0.92, 0.92, 1.28]) {
        const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 1.35, 10), gunMetal);
        pod.rotation.x = Math.PI / 2;
        pod.position.set(px, -0.18, -0.58);
        g.add(pod);
      }
      g.add(fuselage, nose, wing, tailPlane, vFin, cockpit);
      g.scale.setScalar(0.88);
    } else if (this.type === 'carrier') {
      const mat = makePBRMat('carrier', 0.48, 0.52);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.52, 2.4, 12), mat);
      body.rotation.x = Math.PI / 2;
      body.castShadow = true;
      const nose = new THREE.Mesh(createNoseCone(0.48, 0.72), mat);
      nose.position.set(0, 0, 1.2);
      const wing = new THREE.Mesh(
        createExtrudedShape(
          [[-0.45, 0.35], [-1.85, 0.15], [-1.8, -0.45], [-0.45, -0.45], [0.45, -0.45], [1.8, -0.45], [1.85, 0.15], [0.45, 0.35]],
          0.12,
          0.02
        ),
        mat
      );
      wing.position.y = 0.22;
      this.radarDish = new THREE.Group();
      this.radarDish.position.set(0, 0.65, -0.2);
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.14, 16), gunMetal);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.16, 0.18), new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
      this.radarDish.add(dish, stripe);
      g.add(body, nose, wing, this.radarDish);
    } else if (this.type === 'tank') {
      // 超高精細寫實現代主力戰車（M1A2 / 豹2A7 規格，全幾何共用快取零卡頓＋ERA反應裝甲＋360°瞄準砲塔）
      const mat = makePBRMat(`${this.stageKey}_ground`, 0.72, 0.32);
      const darkArmor = SHARED_DARK_ARMOR;

      // 低矮楔形主車體 + 側裙板 + 車尾散熱格柵 + 前置 ERA 反應裝甲
      const hull = new THREE.Mesh(
        getCachedGeo('tank_hull', () => createExtrudedShape([[-0.82, 1.28], [-0.95, 0.92], [-0.95, -1.24], [0.95, -1.24], [0.95, 0.92], [0.82, 1.28]], 0.48, 0.05)),
        mat
      );
      const rearGrille = new THREE.Mesh(getCachedGeo('tank_grille', () => new THREE.BoxGeometry(1.24, 0.09, 0.62)), darkArmor);
      rearGrille.position.set(0, 0.28, -0.82);

      const frontEra = new THREE.Mesh(getCachedGeo('tank_era', () => new THREE.BoxGeometry(1.42, 0.14, 0.36)), SHARED_ERA_MAT);
      frontEra.position.set(0, 0.22, 1.02);
      frontEra.rotation.x = 0.38;

      const trackGeo = getCachedGeo('tank_track', () => new THREE.BoxGeometry(0.4, 0.46, 2.52));
      const trackL = new THREE.Mesh(trackGeo, trackMat);
      trackL.position.set(-0.92, -0.02, 0);
      const trackR = new THREE.Mesh(trackGeo, trackMat);
      trackR.position.set(0.92, -0.02, 0);

      const skirtGeo = getCachedGeo('tank_skirt', () => new THREE.BoxGeometry(0.1, 0.28, 2.42));
      const skirtL = new THREE.Mesh(skirtGeo, mat);
      skirtL.position.set(-1.12, 0.06, 0);
      const skirtR = new THREE.Mesh(skirtGeo, mat);
      skirtR.position.set(1.12, 0.06, 0);

      const wheelGeo = getCachedGeo('tank_wheel', () => {
        const wg = new THREE.CylinderGeometry(0.17, 0.17, 0.14, 8);
        wg.rotateZ(Math.PI / 2);
        return wg;
      });
      for (let w = -2; w <= 2; w++) {
        const wl = new THREE.Mesh(wheelGeo, darkArmor);
        wl.position.set(-1.02, -0.15, w * 0.48);
        const wr = new THREE.Mesh(wheelGeo, darkArmor);
        wr.position.set(1.02, -0.15, w * 0.48);
        g.add(wl, wr);
      }

      // 360° 旋轉斜角複合裝甲砲塔 + 尾艙彈藥架 + 車長周視儀 + 副機槍 + 抽煙器長身管滑膛砲
      this.turretHead = new THREE.Group();
      this.turretHead.position.y = 0.46;
      const turretBody = new THREE.Mesh(
        getCachedGeo('tank_turret', () => createExtrudedShape([[-0.48, 0.78], [-0.7, -0.05], [-0.58, -0.88], [0.58, -0.88], [0.7, -0.05], [0.48, 0.78]], 0.38, 0.045)),
        mat
      );
      const bustleRack = new THREE.Mesh(getCachedGeo('tank_bustle', () => new THREE.BoxGeometry(0.95, 0.22, 0.32)), darkArmor);
      bustleRack.position.set(0, 0.18, -0.94);
      const hatch = new THREE.Mesh(getCachedGeo('tank_hatch', () => new THREE.CylinderGeometry(0.21, 0.23, 0.11, 10)), darkArmor);
      hatch.position.set(-0.24, 0.25, -0.15);
      const optic = new THREE.Mesh(getCachedGeo('tank_optic', () => new THREE.BoxGeometry(0.22, 0.18, 0.24)), makeGlassMat(0x0c2438, 0x38bdf8));
      optic.position.set(0.26, 0.27, 0.18);
      const mg = new THREE.Mesh(getCachedGeo('tank_mg', () => {
        const m = new THREE.CylinderGeometry(0.028, 0.032, 0.75, 6);
        m.rotateX(Math.PI / 2);
        return m;
      }), gunMetal);
      mg.position.set(-0.26, 0.34, 0.35);

      const barrel = new THREE.Mesh(getCachedGeo('tank_barrel', () => {
        const b = new THREE.CylinderGeometry(0.072, 0.095, 2.08, 8);
        b.rotateX(Math.PI / 2);
        return b;
      }), gunMetal);
      barrel.position.set(0, 0.07, 1.32);
      const evacuator = new THREE.Mesh(getCachedGeo('tank_evac', () => {
        const e = new THREE.CylinderGeometry(0.118, 0.118, 0.38, 8);
        e.rotateX(Math.PI / 2);
        return e;
      }), darkArmor);
      evacuator.position.set(0, 0.07, 1.2);
      const muzzle = new THREE.Mesh(getCachedGeo('tank_muzzle', () => {
        const mz = new THREE.CylinderGeometry(0.11, 0.11, 0.22, 8);
        mz.rotateX(Math.PI / 2);
        return mz;
      }), gunMetal);
      muzzle.position.set(0, 0.07, 2.34);

      this.turretHead.add(turretBody, bustleRack, hatch, optic, mg, barrel, evacuator, muzzle);
      g.add(hull, rearGrille, frontEra, trackL, trackR, skirtL, skirtR, this.turretHead);
      // 貼合高空 2.5D 透視比例，讓戰車精巧行駛於單一車道內
      g.scale.setScalar(0.78);
    } else if (this.type === 'turret') {
      // 高精細消光強化防空碉堡砲台（牢牢釘死地面絕不滑動 + 旋轉雷達天線 + 雙聯裝散熱套筒高射砲）
      const mat = makePBRMat(`${this.stageKey}_ground`, 0.8, 0.28);
      const base = new THREE.Mesh(getCachedGeo('turret_base', () => new THREE.CylinderGeometry(1.12, 1.42, 0.52, 8)), SHARED_CONCRETE_MAT);
      const ring = new THREE.Mesh(
        getCachedGeo('turret_ring', () => {
          const r = new THREE.TorusGeometry(1.06, 0.08, 6, 16);
          r.rotateX(Math.PI / 2);
          return r;
        }),
        SHARED_RING_GOLD
      );
      ring.position.y = 0.28;

      this.turretHead = new THREE.Group();
      this.turretHead.position.y = 0.48;
      const dome = new THREE.Mesh(
        createExtrudedShape([[-0.48, 0.62], [-0.62, -0.58], [0.62, -0.58], [0.48, 0.62]], 0.44, 0.04),
        mat
      );
      dome.castShadow = true;

      // 獨立旋轉追蹤雷達天線
      this.radarDish = new THREE.Group();
      this.radarDish.position.set(0, 0.42, -0.32);
      const radarBar = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.22, 0.1), gunMetal);
      this.radarDish.add(radarBar);

      for (const bx of [-0.32, 0.32]) {
        const jacket = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.65, 8), mat);
        jacket.rotation.x = Math.PI / 2;
        jacket.position.set(bx, 0.05, 0.65);
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 1.55, 8), isSpace ? new THREE.MeshBasicMaterial({ color: 0xc084fc }) : gunMetal);
        b.rotation.x = Math.PI / 2;
        b.position.set(bx, 0.05, 1.1);
        this.turretHead.add(jacket, b);
      }
      this.turretHead.add(dome, this.radarDish);
      g.add(base, ring, this.turretHead);
    }

    if (!this.isGround) {
      const sGeo = new THREE.CircleGeometry(this.radius * 0.92, 12);
      sGeo.rotateX(-Math.PI / 2);
      const shadow = new THREE.Mesh(
        sGeo,
        new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: isSpace ? 0.18 : 0.28, depthWrite: false })
      );
      shadow.position.set(0.45, -WORLD.AIR_Y + 0.05, 0.55);
      g.add(shadow);
    }

    return g;
  }

  takeDamage(dmg) {
    if (!this.alive) return false;
    this.hp -= dmg;
    // 受擊微閃加入冷卻保護，避免連續命中導致模型慘白白化
    if (this.flashCooldown <= 0) {
      this.flashTimer = 0.045;
      this.flashCooldown = 0.15;
      setGroupFlash(this.mesh, true);
    }
    if (this.hp <= 0) {
      this.alive = false;
      return true;
    }
    return false;
  }

  update(dt, players, weaponSystem) {
    if (!this.alive) return;
    this.age += dt;

    if (this.flashCooldown > 0) this.flashCooldown -= dt;
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) setGroupFlash(this.mesh, false);
    }
    if (this.radarDish) this.radarDish.rotation.y += dt * 4.5;
    if (this.rotorBlade) this.rotorBlade.rotation.y += dt * 22;

    const targetPlayer = this._nearestPlayer(players);

    if (this.type === 'scout') {
      this.x += (this.vx + Math.sin(this.age * 3.5) * 2.2) * dt;
      this.z += this.vz * dt;
    } else if (this.type === 'interceptor') {
      if (this.z < -6.5) this.z += this.vz * dt;
      else if (this.age < 5.2) this.x += Math.sin(this.age * 2.1 + (this.opts.phase || 0)) * 4.2 * dt;
      else this.z += this.vz * 1.3 * dt;
    } else if (this.type === 'bomber') {
      if (this.z < -9.5) this.z += this.vz * dt;
      else if (this.age < 8.5) this.x += Math.sin(this.age * 1.2) * 2.6 * dt;
      else this.z += this.vz * 0.9 * dt;
    } else if (this.type === 'carrier') {
      this.z += this.vz * dt;
      this.x += Math.sin(this.age * 2.4) * 2.0 * dt;
    } else if (this.type === 'turret') {
      // 固定防空碉堡：嚴格 100% 鎖死與地面捲動同步，絕不滑動！
      this.z += WORLD.SCROLL_SPEED * dt;
      if (this.turretHead && targetPlayer) {
        this.turretHead.rotation.y = Math.atan2(targetPlayer.x - this.x, targetPlayer.z - this.z);
      }
    } else if (this.type === 'tank') {
      // 主戰坦克：沿地面緩慢向前行駛（略快於地面捲動）
      this.z += (WORLD.SCROLL_SPEED + 1.35) * dt;
      if (this.turretHead && targetPlayer) {
        this.turretHead.rotation.y = Math.atan2(targetPlayer.x - this.x, targetPlayer.z - this.z);
      }
    }

    this.mesh.position.set(this.x, this.y, this.z);

    this.fireTimer -= dt;
    if (this.fireTimer <= 0 && targetPlayer && this.z > WORLD.MIN_Z + 1.5 && this.z < WORLD.MAX_Z - 4.5) {
      const dx = targetPlayer.x - this.x;
      const dz = targetPlayer.z - this.z;
      const baseAng = Math.atan2(dx, dz);
      const bSpd = this.diff.bulletSpeedMult;
      const extra = this.diff.extraBullets;
      const bCol =
        this.stageKey === 'blackhole' ? 0xc026d3 :
        this.stageKey === 'glacier' || this.stageKey === 'skyfort' ? 0x38bdf8 :
        this.stageKey === 'maglev' ? 0x22f3ff :
        this.stageKey === 'volcano' ? 0xff6b2b :
        this.stageKey === 'jungle' ? 0x84cc16 : 0xff4b6e;

      if (this.type === 'scout') {
        this.fireTimer = 1.65 * this.diff.fireRateMult;
        weaponSystem.spawnEnemyBullet(this.x, this.z, Math.sin(baseAng) * 10.2 * bSpd, Math.cos(baseAng) * 10.2 * bSpd, bCol, 0.32);
      } else if (this.type === 'interceptor') {
        this.fireTimer = 1.45 * this.diff.fireRateMult;
        const spreads = extra > 0 ? [-0.36, -0.18, 0, 0.18, 0.36] : [-0.26, 0, 0.26];
        for (const spread of spreads) {
          const a = baseAng + spread;
          weaponSystem.spawnEnemyBullet(this.x, this.z, Math.sin(a) * 9.5 * bSpd, Math.cos(a) * 9.5 * bSpd, 0xffaa33, 0.34);
        }
      } else if (this.type === 'bomber') {
        this.fireTimer = 1.25 * this.diff.fireRateMult;
        const count = 8 + extra * 2;
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2 + this.age * 0.7;
          weaponSystem.spawnEnemyBullet(this.x, this.z, Math.sin(a) * 7.8 * bSpd, Math.cos(a) * 7.8 * bSpd, 0xff33cc, 0.38);
        }
      } else if (this.type === 'tank' || this.type === 'turret') {
        this.fireTimer = 1.75 * this.diff.fireRateMult;
        weaponSystem.spawnEnemyBullet(this.x, this.z, Math.sin(baseAng) * 8.8 * bSpd, Math.cos(baseAng) * 8.8 * bSpd, 0xff6633, 0.34);
      }
    }

    if (this.z > WORLD.MAX_Z + 5) {
      this.alive = false;
      this.dispose();
    }
  }

  _nearestPlayer(players) {
    let best = null;
    let minD = Infinity;
    for (const p of players) {
      if (!p.alive) continue;
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if (d < minD) {
        minD = d;
        best = p;
      }
    }
    return best;
  }

  dispose() {
    if (this.mesh.parent) this.scene.remove(this.mesh);
    // 釋放此單位獨立建立的材質，避免長時間通關累積記憶體導致掉幀
    const mats = new Set();
    this.mesh.traverse((obj) => {
      if (obj.isMesh && obj.material) mats.add(obj.material);
    });
    for (const m of mats) m.dispose();
  }
}

/* ================== 4 大關卡多階段變形 Boss 狀態機（FSM） ================== */

export const BOSS_STATES = {
  INTRO: 'INTRO',
  PHASE1_ASSAULT: 'PHASE1_ASSAULT',
  TRANSFORMING: 'TRANSFORMING',
  PHASE2_OVERDRIVE: 'PHASE2_OVERDRIVE',
  DYING: 'DYING',
  DEAD: 'DEAD',
};

class StageBoss {
  constructor(scene, stageCfg, diffCfg, fx, audio, weaponSystem) {
    this.scene = scene;
    this.stageCfg = stageCfg;
    this.stageKey = stageCfg.key; // 'city' | 'desert' | 'ocean' | 'space'
    this.diff = diffCfg;
    this.fx = fx;
    this.audio = audio;
    this.weaponSystem = weaponSystem;

    this.x = 0;
    this.z = WORLD.MIN_Z - 7.5;
    this.targetZ = -7.4; // 停駐於 Boss 血條正下方，完整展現 Boss 巨型機體不被 HUD 遮擋
    this.alive = true;
    this.age = 0;
    this.state = BOSS_STATES.INTRO;
    this.stateTimer = 0;
    this.phase = 1;
    this.walkCycle = 0;
    this.lastStepSign = 1;

    this.leftFireTimer = 1.2;
    this.rightFireTimer = 1.5;
    this.coreFireTimer = 1.8;
    this.smokeTimer = 0;
    this.dyingBurstTimer = 0;
    this.spiralAngle = 0;

    this.root = new THREE.Group();
    this._buildStageBossModel();
    this.root.position.set(this.x, WORLD.GROUND_Y, this.z);
    this.scene.add(this.root);

    const hpMult = stageCfg.bossHpMult * diffCfg.enemyHpMult;
    const scoreMult = diffCfg.scoreMult;
    const lx = this.sidePartOffsetX ?? 3.4;
    const lz = this.sidePartOffsetZ ?? 0.5;
    this.parts = {
      left: this._makePart('leftTurret', -lx, lz, Math.round(ENEMY_CFG.BOSS.leftTurretHp * hpMult), ENEMY_CFG.BOSS.turretRadius, Math.round(ENEMY_CFG.BOSS.turretScore * scoreMult), this.leftTurretGroup),
      right: this._makePart('rightTurret', lx, lz, Math.round(ENEMY_CFG.BOSS.rightTurretHp * hpMult), ENEMY_CFG.BOSS.turretRadius, Math.round(ENEMY_CFG.BOSS.turretScore * scoreMult), this.rightTurretGroup),
      core: this._makePart('core', 0, 0, Math.round(ENEMY_CFG.BOSS.coreHp * hpMult), ENEMY_CFG.BOSS.coreRadius, Math.round(ENEMY_CFG.BOSS.coreScore * scoreMult), this.coreGroup),
    };
  }

  _makePart(partName, offsetX, offsetZ, hp, radius, score, meshGroup) {
    const boss = this;
    return {
      id: nextTargetId++,
      isBossPart: true,
      partName,
      isGround: false,
      offsetX,
      offsetZ,
      x: this.x + offsetX,
      z: this.z + offsetZ,
      y: WORLD.AIR_Y,
      hp,
      maxHp: hp,
      radius,
      score,
      alive: true,
      flashTimer: 0,
      flashCooldown: 0,
      mesh: meshGroup,
      takeDamage(dmg) {
        if (!this.alive || boss.state === BOSS_STATES.INTRO || boss.state === BOSS_STATES.TRANSFORMING || boss.state === BOSS_STATES.DYING || boss.state === BOSS_STATES.DEAD) {
          return false;
        }
        if (partName === 'core' && boss.state === BOSS_STATES.PHASE1_ASSAULT) {
          this.hp = Math.max(this.maxHp * 0.85, this.hp - dmg * 0.05);
          boss.fx.spawnSpark(this.x, WORLD.AIR_Y + 0.6, this.z + 1.0, 0x38bdf8);
          return false;
        }
        this.hp -= dmg;
        if (this.flashCooldown <= 0) {
          this.flashTimer = 0.045;
          this.flashCooldown = 0.16;
          setGroupFlash(meshGroup, true);
        }

        if (this.hp <= 0) {
          this.hp = 0;
          this.alive = false;
          boss._onPartDestroyed(partName);
          return true;
        }
        return false;
      },
    };
  }

  _buildStageBossModel() {
    const darkMetal = SHARED_GUN_METAL;
    const pistonMat = SHARED_ERA_MAT;
    const armorMat = makePBRMat(`${this.stageKey}_heavy`, 0.4, 0.68);
    const accentMat =
      this.stageKey === 'blackhole' ? makePBRMat('blackhole_ground', 0.28, 0.78) :
      this.stageKey === 'desert' ? makePBRMat('desert_scout', 0.48, 0.52) :
      this.stageKey === 'skyfort' ? makePBRMat('skyfort_scout', 0.35, 0.72) :
      this.stageKey === 'maglev' ? makePBRMat('maglev_ground', 0.3, 0.8) :
      this.stageKey === 'ocean' ? makePBRMat('ocean_scout', 0.44, 0.58) :
      this.stageKey === 'volcano' ? makePBRMat('volcano_scout', 0.42, 0.65) :
      this.stageKey === 'glacier' ? makePBRMat('glacier_ground', 0.24, 0.74) :
      makePBRMat('bossRed', 0.38, 0.62);

    this.chassis = new THREE.Group();
    this.chassis.position.y = 2.05;
    this.root.add(this.chassis);

    this.legL = null;
    this.legR = null;
    this.crabLegs = [];
    this.bossSpinners = [];
    this.floatingParts = [];

    // 預設左右副部位偏移與核心配色（各關卡各自覆寫以拉開體型與風格差異）
    this.sidePartOffsetX = 3.4;
    this.sidePartOffsetZ = 0.5;
    let coreBaseColor = 0x38bdf8;
    let coreEmissiveColor = 0x0ea5e9;
    let ringColor = 0x7dd3fc;

    const customBossGLB = hasCustomBossModel(this.stageKey) ? cloneBossModel(this.stageKey) : null;
    if (customBossGLB) {
      // 若 manifest.json 有配置該關卡的 Sketchfab 寫實 Boss GLB 模型，優先使用作為主艦體
      this.sidePartOffsetX = 3.6;
      this.sidePartOffsetZ = 0.6;
      this.chassis.add(customBossGLB);
    } else if (this.stageKey === 'city') {
      // Stage 1：雙足步行坦克 IRON STRIDER MK-I（軍灰＋警示紅重甲＋雙液壓巨腿）
      this.sidePartOffsetX = 3.35;
      this.sidePartOffsetZ = 0.55;
      const buildLeg = () => {
        const leg = new THREE.Group();
        const thigh = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.4, 1.6), armorMat);
        thigh.position.set(0, 1.25, -0.15);
        const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 1.35, 8), pistonMat);
        piston.position.set(0, 1.1, 0.68);
        piston.rotation.x = 0.28;
        const foot = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.46, 2.7), darkMetal);
        foot.position.set(0, 0.24, 0.35);
        leg.add(thigh, piston, foot);
        return leg;
      };
      this.legL = buildLeg();
      this.legL.position.set(-2.45, 0, 0);
      this.legR = buildLeg();
      this.legR.position.set(2.45, 0, 0);
      this.root.add(this.legL, this.legR);

      const hull = new THREE.Mesh(
        createExtrudedShape([[-2.2, 2.25], [-2.95, 0.8], [-2.8, -1.85], [-1.8, -2.35], [1.8, -2.35], [2.8, -1.85], [2.95, 0.8], [2.2, 2.25]], 1.25, 0.14),
        armorMat
      );
      const deck = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.58, 3.2), accentMat);
      deck.position.set(0, 0.85, -0.15);
      this.chassis.add(hull, deck);
    } else if (this.stageKey === 'skyfort') {
      // Stage 2：萬米高空超巨型飛翼母艦 VALKYRIE ARK（12 單位超大翼展＋雙發光反重力渦輪艙）
      this.sidePartOffsetX = 4.35;
      this.sidePartOffsetZ = -0.15;
      coreBaseColor = 0x7dd3fc;
      coreEmissiveColor = 0x0284c7;
      ringColor = 0x38bdf8;
      const wingHull = new THREE.Mesh(
        createExtrudedShape([[0, 2.8], [6.2, -0.2], [5.4, -2.6], [2.2, -1.8], [0, -2.5], [-2.2, -1.8], [-5.4, -2.6], [-6.2, -0.2]], 0.95, 0.12),
        armorMat
      );
      const flightDeck = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.32, 4.8), accentMat);
      flightDeck.position.set(0, 0.65, -0.3);
      const deckStripe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 4.2), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      deckStripe.position.set(0, 0.84, -0.2);
      this.chassis.add(wingHull, flightDeck, deckStripe);
    } else if (this.stageKey === 'desert') {
      // Stage 3：高寫實沙漠重裝四履帶陸上巡洋戰艦 SANDSTORM FORTRESS（去積木化：斜角裝甲履帶總成＋負重輪＋V型破障盾＋多層斜切艦橋）
      this.sidePartOffsetX = 3.75;
      this.sidePartOffsetZ = 0.45;
      coreBaseColor = 0xf59e0b;
      coreEmissiveColor = 0xd97706;
      ringColor = 0xfde047;

      // 4 組帶前後斜角與立體負重輪的重型履帶裝甲模組（取代方塊長盒）
      const trackHullGeo = createExtrudedShape([[-0.48, 2.85], [-0.52, -2.85], [0.52, -2.85], [0.48, 2.85]], 0.92, 0.12);
      const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.18, 10);
      wheelGeo.rotateZ(Math.PI / 2);
      for (const tx of [-3.35, -1.95, 1.95, 3.35]) {
        const trackPod = new THREE.Group();
        trackPod.position.set(tx, 0.46, 0);
        const tread = new THREE.Mesh(trackHullGeo, SHARED_TRACK_MAT);
        const skirt = new THREE.Mesh(
          createExtrudedShape([[-0.56, 2.55], [-0.58, -2.55], [0.58, -2.55], [0.56, 2.55]], 0.22, 0.04),
          armorMat
        );
        skirt.position.y = 0.36;
        trackPod.add(tread, skirt);
        // 外側履帶加裝 5 顆立體負重輪增強機械寫實感
        if (Math.abs(tx) > 2.5) {
          const sideSign = Math.sign(tx);
          for (let w = -2; w <= 2; w++) {
            const wh = new THREE.Mesh(wheelGeo, pistonMat);
            wh.position.set(sideSign * 0.54, -0.14, w * 1.08);
            trackPod.add(wh);
          }
        }
        this.root.add(trackPod);
      }

      // 多層斜切複合裝甲主艦體＋背部引擎散熱百葉窗＋雙排重型排氣管
      const fortressHull = new THREE.Mesh(
        createExtrudedShape([[-2.65, 2.95], [-3.75, 1.35], [-3.65, -2.55], [-2.5, -3.15], [2.5, -3.15], [3.65, -2.55], [3.75, 1.35], [2.65, 2.95]], 1.32, 0.16),
        armorMat
      );
      const upperGlacis = new THREE.Mesh(
        createExtrudedShape([[-2.1, 2.35], [-2.85, 0.7], [-2.65, -2.35], [2.65, -2.35], [2.85, 0.7], [2.1, 2.35]], 0.45, 0.08),
        accentMat
      );
      upperGlacis.position.y = 0.78;

      // V 型重型前推土破障裝甲盾＋金屬加強斜肋
      const ramL = new THREE.Mesh(
        createExtrudedShape([[-3.3, 0.35], [-0.05, 0.95], [-0.05, 0.15], [-3.1, -0.35]], 0.58, 0.06),
        darkMetal
      );
      ramL.position.set(0, -0.05, 2.85);
      const ramR = ramL.clone();
      ramR.scale.x = -1;
      for (const rx of [-2.2, -1.1, 1.1, 2.2]) {
        const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.75, 5), pistonMat);
        tooth.rotation.x = Math.PI / 2;
        tooth.position.set(rx, -0.05, 3.45);
        this.chassis.add(tooth);
      }

      // 寫實斜角裝甲指揮艦橋（含防彈玻璃觀測縫＋旋轉相控陣雷達＋通訊天線＋雙排氣煙囪）
      const bridge = new THREE.Mesh(
        createExtrudedShape([[-1.75, 1.05], [-2.15, -0.2], [-1.95, -1.25], [1.95, -1.25], [2.15, -0.2], [1.75, 1.05]], 0.78, 0.09),
        accentMat
      );
      bridge.position.set(0, 1.2, -1.35);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.2, 0.16), makeGlassMat(0x0c1a2e, 0xf59e0b));
      visor.position.set(0, 1.38, -0.32);

      const radarMount = new THREE.Group();
      radarMount.position.set(0, 1.92, -1.55);
      const radarPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 0.45, 8), darkMetal);
      const radarArray = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.28, 0.18), pistonMat);
      radarArray.position.y = 0.26;
      radarMount.add(radarPedestal, radarArray);
      this.bossSpinners.push(radarMount);

      for (const ex of [-2.25, 2.25]) {
        const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.95, 8), darkMetal);
        exhaust.position.set(ex, 1.15, -2.55);
        exhaust.rotation.x = -0.28;
        const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 2.1, 5), pistonMat);
        antenna.position.set(ex * 0.85, 2.2, -2.1);
        this.chassis.add(exhaust, antenna);
      }

      this.chassis.add(fortressHull, upperGlacis, ramL, ramR, bridge, visor, radarMount);
    } else if (this.stageKey === 'maglev') {
      // Stage 4：高寫實賽博龐克超重型磁浮裝甲砲車 HYPERION EXPRESS（流線楔形車首＋防彈駕駛艙＋6組超導磁浮線圈＋雙向量噴嘴）
      this.sidePartOffsetX = 3.75;
      this.sidePartOffsetZ = 0.7;
      coreBaseColor = 0x22f3ff;
      coreEmissiveColor = 0x06b6d4;
      ringColor = 0xff2ec4;

      const cyanGlowMat = new THREE.MeshBasicMaterial({ color: 0x22f3ff });
      const magentaGlowMat = new THREE.MeshBasicMaterial({ color: 0xff2ec4 });

      // 流線多段斜角裝甲主車體（車頭尖銳破風＋車身內收腰線＋車尾寬幅引擎室）
      const mainChassis = new THREE.Mesh(
        createExtrudedShape([[0, 4.75], [1.45, 3.3], [2.25, 1.4], [2.05, -0.4], [2.45, -2.6], [1.85, -4.1], [-1.85, -4.1], [-2.45, -2.6], [-2.05, -0.4], [-2.25, 1.4], [-1.45, 3.3]], 1.18, 0.14),
        armorMat
      );
      // 上層楔形裝甲背脊＋斜角碳纖定風翼
      const upperDeck = new THREE.Mesh(
        createExtrudedShape([[0, 3.6], [1.1, 1.8], [1.55, -2.8], [-1.55, -2.8], [-1.1, 1.8]], 0.48, 0.08),
        accentMat
      );
      upperDeck.position.y = 0.68;

      // 流線防彈玻璃駕駛艙罩（車首前方）
      const cockpit = new THREE.Mesh(
        createExtrudedShape([[0, 1.4], [0.82, 0.2], [0.68, -0.8], [-0.68, -0.8], [-0.82, 0.2]], 0.34, 0.06),
        makeGlassMat(0x061a2e, 0x22f3ff)
      );
      cockpit.position.set(0, 0.85, 2.35);

      // 兩側 6 組懸浮超導磁浮線圈莢艙＋底部磁浮導軌能量光條
      for (const side of [-1, 1]) {
        const railGlow = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 6.8), cyanGlowMat);
        railGlow.position.set(side * 2.35, -0.18, -0.2);
        const winglet = new THREE.Mesh(
          createExtrudedShape([[0, 1.4], [side * 1.15, -0.3], [side * 0.95, -1.6], [0, -1.2]], 0.14, 0.03),
          darkMetal
        );
        winglet.position.set(side * 2.0, 0.45, -2.4);
        this.chassis.add(railGlow, winglet);

        for (const mz of [1.8, -0.2, -2.2]) {
          const coilHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.52, 8), darkMetal);
          coilHousing.position.set(side * 2.25, -0.25, mz);
          const coilRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.07, 6, 14), magentaGlowMat);
          coilRing.rotation.x = Math.PI / 2;
          coilRing.position.set(side * 2.25, -0.45, mz);
          this.chassis.add(coilHousing, coilRing);
        }
      }

      // 車尾雙聯裝矩形向量加速噴嘴＋洋紅離子尾焰
      for (const tx of [-0.95, 0.95]) {
        const thruster = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.55, 0.85), darkMetal);
        thruster.position.set(tx, 0.25, -4.15);
        const flame = new THREE.Mesh(new THREE.ConeGeometry(0.36, 1.45, 8), magentaGlowMat);
        flame.rotation.x = -Math.PI / 2;
        flame.position.set(tx, 0.25, -5.05);
        this.chassis.add(thruster, flame);
      }

      // 車首磁能導流刀鋒
      const noseBlade = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.3, 4), pistonMat);
      noseBlade.rotation.x = Math.PI / 2;
      noseBlade.rotation.z = Math.PI / 4;
      noseBlade.position.set(0, 0.05, 5.15);

      this.chassis.add(mainChassis, upperDeck, cockpit, noseBlade);
    } else if (this.stageKey === 'ocean') {
      // Stage 5：超高寫實核動力雙艦島超級航空母艦 AEGIS TITAN CVN-09（尖首水線艦體＋外飄斜角飛行甲板＋階梯神盾艦島＋升降機＋尾流）
      this.sidePartOffsetX = 4.05;
      this.sidePartOffsetZ = 0.65;
      coreBaseColor = 0x38bdf8;
      coreEmissiveColor = 0x0284c7;
      ringColor = 0xfacc15;
      this.chassis.position.y = 1.45;

      const yellowMarkMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
      const whiteMarkMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
      const wakeMat = new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.42 });

      // 下層流線尖首破浪船體＋艦尾雙螺旋槳白沫尾流
      const lowerHull = new THREE.Mesh(
        createExtrudedShape([[0, 5.1], [2.1, 3.6], [2.9, 1.2], [2.8, -3.9], [1.9, -4.6], [-1.9, -4.6], [-2.8, -3.9], [-2.9, 1.2], [-2.1, 3.6]], 0.95, 0.14),
        darkMetal
      );
      lowerHull.position.y = -0.35;
      for (const wx of [-1.25, 1.25]) {
        const wake = new THREE.Mesh(new THREE.ConeGeometry(0.65, 2.8, 6), wakeMat);
        wake.rotation.x = -Math.PI / 2;
        wake.position.set(wx, -0.55, -5.6);
        this.chassis.add(wake);
      }

      // 上層寬幅外飄斜角飛行甲板＋兩側戰機升降機平台
      const flightDeck = new THREE.Mesh(
        createExtrudedShape([[-2.35, 4.75], [-3.95, 2.1], [-4.15, -1.6], [-3.55, -4.35], [3.55, -4.35], [3.95, -1.4], [3.75, 2.2], [2.35, 4.75]], 0.42, 0.06),
        armorMat
      );
      flightDeck.position.y = 0.42;

      for (const [ex, ez] of [[-4.15, 0.6], [4.15, -0.6]]) {
        const elev = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.16, 1.85), accentMat);
        elev.position.set(ex, 0.44, ez);
        this.chassis.add(elev);
      }

      // 電磁彈射軌槽、黃白雙色斜角降落跑道標線與阻攔索
      const catapultC = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 8.2), yellowMarkMat);
      catapultC.position.set(0.35, 0.67, 0.15);
      const angledRunway = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, 6.8), whiteMarkMat);
      angledRunway.position.set(-1.35, 0.67, -0.2);
      angledRunway.rotation.y = 0.19;
      const deckBorderL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 6.2), yellowMarkMat);
      deckBorderL.position.set(-2.55, 0.67, -0.5);
      deckBorderL.rotation.y = 0.19;
      for (const az of [-2.4, -2.9, -3.4]) {
        const wire = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.04, 0.06), pistonMat);
        wire.position.set(-1.6, 0.67, az);
        this.chassis.add(wire);
      }

      // 雙側寫實階梯式神盾相控陣艦島（取代大方塊：斜切主艦橋＋環景防彈玻璃＋匿蹤錐形桅杆＋旋轉雷達＋航空紅燈）
      const redLightMat = new THREE.MeshBasicMaterial({ color: 0xff2a44 });
      for (const ix of [-2.95, 2.95]) {
        const islandGroup = new THREE.Group();
        islandGroup.position.set(ix, 0.65, -2.05);
        const baseTier = new THREE.Mesh(
          createExtrudedShape([[-0.52, 1.45], [-0.66, 0.4], [-0.62, -1.35], [0.62, -1.35], [0.66, 0.4], [0.52, 1.45]], 0.95, 0.06),
          accentMat
        );
        const upperTier = new THREE.Mesh(
          createExtrudedShape([[-0.42, 0.85], [-0.5, -0.85], [0.5, -0.85], [0.42, 0.85]], 0.68, 0.05),
          accentMat
        );
        upperTier.position.set(0, 0.82, -0.1);
        const bridgeGlass = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.2, 1.35), makeGlassMat(0x061b2e, 0x38bdf8));
        bridgeGlass.position.set(0, 1.05, 0.15);
        // 匿蹤錐形整合主桅杆＋旋轉空管雷達條
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.34, 1.35, 6), darkMetal);
        mast.position.set(0, 1.85, -0.25);
        const radarBar = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.14, 0.24), pistonMat);
        radarBar.position.set(0, 2.62, -0.25);
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 6), redLightMat);
        beacon.position.set(0, 2.78, -0.25);
        this.bossSpinners.push(radarBar);
        islandGroup.add(baseTier, upperTier, bridgeGlass, mast, radarBar, beacon);
        this.chassis.add(islandGroup);
      }

      this.chassis.add(lowerHull, flightDeck, catapultC, angledRunway, deckBorderL);
    } else if (this.stageKey === 'volcano') {
      // Stage 6：超高寫實火山熔岩重工業鑽探機甲 VULCAN DRILLER（雙層鑄鋼斜角主體＋熔岩格柵散熱口＋高爐冷卻塔＋液壓支腿）
      this.sidePartOffsetX = 3.55;
      this.sidePartOffsetZ = 1.45;
      coreBaseColor = 0xff6b2b;
      coreEmissiveColor = 0xea580c;
      ringColor = 0xfbbf24;

      const lavaGlowMat = new THREE.MeshBasicMaterial({ color: 0xff5a1f });
      const emberGlowMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });

      // 主體雙層斜角鑄鋼裝甲殼＋前置耐高溫熔岩防濺護板
      const lowerBody = new THREE.Mesh(
        createExtrudedShape([[-2.35, 2.55], [-3.45, 0.55], [-3.15, -2.35], [-1.95, -2.95], [1.95, -2.95], [3.15, -2.35], [3.45, 0.55], [2.35, 2.55]], 1.28, 0.16),
        armorMat
      );
      const upperCowl = new THREE.Mesh(
        createExtrudedShape([[-1.85, 1.85], [-2.55, 0.15], [-2.15, -2.1], [2.15, -2.1], [2.55, 0.15], [1.85, 1.85]], 0.56, 0.1),
        accentMat
      );
      upperCowl.position.y = 0.78;

      // 艦首嵌入式熔岩高爐格柵（帶 5 根耐高溫鋼條遮罩，去除方塊感）
      const furnaceCore = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.34, 0.25), lavaGlowMat);
      furnaceCore.position.set(0, 0.42, 2.48);
      for (let gx = -1.2; gx <= 1.2; gx += 0.6) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.44, 0.34), darkMetal);
        rib.position.set(gx, 0.42, 2.52);
        this.chassis.add(rib);
      }

      // 兩側 4 支重工業液壓穩定裝甲支腿＋高壓熔岩冷卻管線
      for (const side of [-1, 1]) {
        for (const lz of [-1.85, -0.35]) {
          const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 1.85, 8), darkMetal);
          strut.position.set(side * 3.1, -0.55, lz);
          strut.rotation.z = side * 0.42;
          const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.4, 8), pistonMat);
          piston.position.set(side * 2.85, -0.35, lz + 0.22);
          piston.rotation.z = side * 0.42;
          this.chassis.add(strut, piston);
        }
        // 高壓冷卻導管（連接高爐排氣塔與核心）
        const pipe = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.12, 6, 12, Math.PI * 0.75), darkMetal);
        pipe.position.set(side * 1.65, 0.92, -0.75);
        pipe.rotation.y = side * 0.5;
        this.chassis.add(pipe);
      }

      // 背部雙高爐熔岩散熱煙囪塔（錐形鋼構＋頂部發光熔岩渦流口＋外圍散熱環）
      for (const sx of [-1.75, 1.75]) {
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.72, 1.65, 10), darkMetal);
        tower.position.set(sx, 1.25, -1.85);
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.09, 6, 14), accentMat);
        collar.rotation.x = Math.PI / 2;
        collar.position.set(sx, 1.72, -1.85);
        const ember = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.12, 10), emberGlowMat);
        ember.position.set(sx, 2.08, -1.85);
        this.chassis.add(tower, collar, ember);
      }

      this.chassis.add(lowerBody, upperCowl, furnaceCore);
    } else if (this.stageKey === 'glacier') {
      // Stage 7：超高寫實極地八足重裝冰原要塞 FROSTBITE CRAB（雙層流線穹頂甲殼＋液態氮雙儲槽＋8支多關節液壓機械蟹足）
      this.sidePartOffsetX = 4.1;
      this.sidePartOffsetZ = 1.35;
      coreBaseColor = 0xbae6fd;
      coreEmissiveColor = 0x0284c7;
      ringColor = 0x38bdf8;

      const cryoGlowMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
      const iceWhiteMat = new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.35, metalness: 0.55, envMapIntensity: 0.45 });

      // 流線重裝穹頂蟹甲主殼（取代單調圓柱：斜切六邊複合裝甲底盤＋流線背甲穹頂＋背部雙液態氮冷凍儲槽）
      const lowerCarapace = new THREE.Mesh(
        createExtrudedShape([[-2.3, 2.35], [-3.45, 0.75], [-3.25, -1.65], [-1.95, -2.55], [1.95, -2.55], [3.25, -1.65], [3.45, 0.75], [2.3, 2.35]], 1.05, 0.16),
        armorMat
      );
      const domeCarapace = new THREE.Mesh(new THREE.SphereGeometry(2.75, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.48), iceWhiteMat);
      domeCarapace.scale.set(1.12, 0.52, 0.96);
      domeCarapace.position.y = 0.48;

      const cryoRing = new THREE.Mesh(new THREE.TorusGeometry(2.85, 0.11, 8, 24), cryoGlowMat);
      cryoRing.rotation.x = Math.PI / 2;
      cryoRing.position.y = 0.65;

      // 背部雙液態氮冷凍壓力圓筒儲槽＋冷卻管線＋感測器陣列
      for (const tx of [-1.45, 1.45]) {
        const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 1.45, 6, 12), iceWhiteMat);
        tank.rotation.x = Math.PI / 2;
        tank.position.set(tx, 1.15, -1.65);
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.06, 6, 14), cryoGlowMat);
        band.position.set(tx, 1.15, -1.65);
        this.chassis.add(tank, band);
      }

      // 8 支真實多關節液壓機械蟹足（肩球關節＋斜切大腿裝甲＋膝球關節＋金屬液壓桿＋銳利冰爪腳尖）
      for (const side of [-1, 1]) {
        for (let l = 0; l < 4; l++) {
          const legGroup = new THREE.Group();
          legGroup.position.set(side * 2.95, -0.1, -1.65 + l * 1.12);
          const hipJoint = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), darkMetal);
          const femur = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 1.65, 8), accentMat);
          femur.rotation.z = side * -1.22;
          femur.position.set(side * 0.8, 0.22, 0);
          const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), pistonMat);
          kneeJoint.position.set(side * 1.55, 0.44, 0);
          const tibia = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.85, 6), darkMetal);
          tibia.rotation.z = side * -0.45;
          tibia.position.set(side * 2.15, -0.35, 0);
          const cryoTip = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.55, 6), cryoGlowMat);
          cryoTip.rotation.z = side * -0.45;
          cryoTip.position.set(side * 2.55, -1.18, 0);
          legGroup.add(hipJoint, femur, kneeJoint, tibia, cryoTip);
          this.chassis.add(legGroup);
          this.crabLegs.push({ group: legGroup, side, idx: l });
        }
      }
      this.chassis.add(lowerCarapace, domeCarapace, cryoRing);
    } else {
      // Stage 8（最終關）：史詩級黑洞終極異星母體 ECLIPSE OMEGA（雙層彎月前掠無畏艦＋三層交錯反向旋轉黑洞吸積盤＋尾翼重力推進器）
      this.sidePartOffsetX = 4.45;
      this.sidePartOffsetZ = 0.45;
      coreBaseColor = 0xd946ef;
      coreEmissiveColor = 0x9333ea;
      ringColor = 0xf0abfc;
      this.chassis.position.y = 2.35;

      const magentaGlowMat = new THREE.MeshBasicMaterial({ color: 0xc026d3, transparent: true, opacity: 0.92 });
      const cyanGlowMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.88 });
      const amberGlowMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.85 });

      // 流線雙層彎月前掠異星無畏艦艦體（去除粗棍感）
      const dreadnoughtHull = new THREE.Mesh(
        createExtrudedShape([[0, 4.45], [1.65, 2.55], [2.95, 1.45], [5.45, -0.65], [4.65, -2.45], [2.65, -3.55], [0, -2.35], [-2.65, -3.55], [-4.65, -2.45], [-5.45, -0.65], [-2.95, 1.45], [-1.65, 2.55]], 1.12, 0.16),
        armorMat
      );
      const dorsalCrown = new THREE.Mesh(
        createExtrudedShape([[0, 3.1], [1.55, 0.9], [2.45, -1.65], [0, -2.55], [-2.45, -1.65], [-1.55, 0.9]], 0.62, 0.1),
        accentMat
      );
      dorsalCrown.position.y = 0.68;

      // 兩側弧形前掠護翼刀鋒＋尾翼 4 座重力推進器噴口
      for (const side of [-1, 1]) {
        const crescentBlade = new THREE.Mesh(
          createExtrudedShape([[0, 2.45], [side * 2.25, 0.85], [side * 3.15, -1.85], [side * 1.95, -0.65], [0, 0.55]], 0.34, 0.06),
          darkMetal
        );
        crescentBlade.position.set(side * 2.4, 0.35, 0.3);
        const edgeGlow = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.07, 6, 18, Math.PI * 0.55), cyanGlowMat);
        edgeGlow.rotation.x = Math.PI / 2;
        edgeGlow.rotation.z = side > 0 ? -0.45 : Math.PI - 1.25;
        edgeGlow.position.set(side * 2.1, 0.55, -0.3);
        this.chassis.add(crescentBlade, edgeGlow);

        for (const tx of [1.25, 2.45]) {
          const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.44, 1.15, 10), darkMetal);
          eng.rotation.x = Math.PI / 2;
          eng.position.set(side * tx, 0.15, -3.25);
          const glow = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.3, 8), cyanGlowMat);
          glow.rotation.x = -Math.PI / 2;
          glow.position.set(side * tx, 0.15, -4.35);
          this.chassis.add(eng, glow);
        }
      }

      // 三層交錯反向旋轉黑洞吸積盤光環（洋紅外環＋青藍傾斜中環＋金白事件視界內環）
      const accretionRing = new THREE.Mesh(new THREE.TorusGeometry(5.1, 0.15, 8, 40), magentaGlowMat);
      accretionRing.rotation.x = Math.PI / 2;
      accretionRing.position.y = 0.32;
      const innerRing = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.09, 8, 32), cyanGlowMat);
      innerRing.rotation.x = Math.PI / 2.25;
      innerRing.rotation.y = 0.25;
      innerRing.position.y = 0.72;
      const photonRing = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.07, 8, 28), amberGlowMat);
      photonRing.rotation.x = Math.PI / 2;
      photonRing.position.y = 0.92;
      this.bossSpinners.push(accretionRing, innerRing, photonRing);

      this.chassis.add(dreadnoughtHull, dorsalCrown, accretionRing, innerRing, photonRing);
    }

    // 主核心反應爐（防爆門＋依關卡差異化的核心幾何體＋雙層能量環）
    this.coreGroup = new THREE.Group();
    this.coreGroup.position.set(0, 1.25, 0.25);
    this.coreMat = new THREE.MeshStandardMaterial({
      color: coreBaseColor,
      emissive: coreEmissiveColor,
      emissiveIntensity: 0.95,
      roughness: 0.15,
      metalness: 0.4,
    });
    this.coreElevator = new THREE.Group();

    let coreGeo;
    if (this.stageKey === 'blackhole') {
      // 黑洞奇點：漆黑事件視界核＋亮紫光暈外環
      const blackHoleSphere = new THREE.Mesh(
        new THREE.SphereGeometry(0.92, 16, 14),
        new THREE.MeshBasicMaterial({ color: 0x05020a })
      );
      const halo = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.14, 10, 28), this.coreMat);
      halo.rotation.x = Math.PI / 2;
      this.coreElevator.add(blackHoleSphere, halo);
    } else if (this.stageKey === 'glacier') {
      coreGeo = new THREE.OctahedronGeometry(1.22, 0);
      this.coreElevator.add(new THREE.Mesh(coreGeo, this.coreMat));
    } else if (this.stageKey === 'maglev') {
      coreGeo = new THREE.BoxGeometry(1.2, 0.95, 2.3);
      this.coreElevator.add(new THREE.Mesh(coreGeo, this.coreMat));
    } else if (this.stageKey === 'volcano') {
      coreGeo = new THREE.DodecahedronGeometry(1.2, 0);
      this.coreElevator.add(new THREE.Mesh(coreGeo, this.coreMat));
    } else {
      coreGeo = new THREE.IcosahedronGeometry(1.12, 1);
      this.coreElevator.add(new THREE.Mesh(coreGeo, this.coreMat));
    }

    this.coreRing = new THREE.Mesh(new THREE.TorusGeometry(1.36, 0.1, 8, 24), new THREE.MeshBasicMaterial({ color: ringColor }));
    this.coreRing.rotation.x = Math.PI / 2;
    this.coreRing2 = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.08, 8, 24), new THREE.MeshBasicMaterial({ color: 0xff55aa }));
    this.coreRing2.visible = false;
    this.coreElevator.add(this.coreRing, this.coreRing2);

    this.coreShieldL = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.5, 2.4), darkMetal);
    this.coreShieldL.position.set(-0.65, 0.65, 0);
    this.coreShieldR = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.5, 2.4), darkMetal);
    this.coreShieldR.position.set(0.65, 0.65, 0);
    this.coreGroup.add(this.coreElevator, this.coreShieldL, this.coreShieldR);
    this.chassis.add(this.coreGroup);

    // 階段 2 變形伸出的隱藏副雷射砲
    this.hiddenCannons = new THREE.Group();
    for (const cx of [-1.55, 1.55]) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 2.1, 8), darkMetal);
      c.rotation.x = Math.PI / 2;
      c.position.set(cx, 0.5, 1.15);
      this.hiddenCannons.add(c);
    }
    this.hiddenCannons.position.z = -1.2;
    this.hiddenCannons.visible = false;
    this.chassis.add(this.hiddenCannons);

    // 左右損毀焦黑殘骸（對齊各關卡專屬位置）
    const charredMat = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.95, metalness: 0.3 });
    this.leftHusk = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.05, 0.45, 8), charredMat);
    this.leftHusk.position.set(-this.sidePartOffsetX, 0.25, this.sidePartOffsetZ);
    this.leftHusk.visible = false;
    this.rightHusk = this.leftHusk.clone();
    this.rightHusk.position.x = this.sidePartOffsetX;
    this.chassis.add(this.leftHusk, this.rightHusk);

    // 左右專屬可破壞副部位（依 8 關主題獨立建造：砲塔／反重力渦輪／飛彈塔／浮空軌道砲／旋翼艙／電漿鑽頭／冷凍巨螯／重力稜柱）
    this.leftTurretGroup = this._buildStageSidePart(-1, accentMat, darkMetal, pistonMat);
    this.leftTurretGroup.position.set(-this.sidePartOffsetX, 0.5, this.sidePartOffsetZ);
    this.rightTurretGroup = this._buildStageSidePart(1, accentMat, darkMetal, pistonMat);
    this.rightTurretGroup.position.set(this.sidePartOffsetX, 0.5, this.sidePartOffsetZ);
    this.chassis.add(this.leftTurretGroup, this.rightTurretGroup);
  }

  /**
   * 依 8 關卡打造完全不同外型的左右可破壞副部位
   */
  _buildStageSidePart(side, accentMat, darkMat, pistonMat) {
    const g = new THREE.Group();

    if (this.stageKey === 'skyfort') {
      // S2 空中要塞：巨型發光反重力渦輪引擎莢艙
      const casing = new THREE.Mesh(new THREE.CylinderGeometry(1.28, 1.38, 0.72, 16), accentMat);
      const glowRing = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.14, 8, 22), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      glowRing.rotation.x = Math.PI / 2;
      glowRing.position.y = 0.42;
      const turbine = new THREE.Group();
      turbine.position.y = 0.32;
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.1, 0.28), pistonMat);
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 2.05), pistonMat);
      turbine.add(b1, b2);
      this.bossSpinners.push(turbine);
      g.add(casing, glowRing, turbine);
      return g;
    }

    if (this.stageKey === 'desert') {
      // S3 沙漠堡壘：斜角重型雙聯裝 155mm 榴彈砲塔（帶抽煙器、制退器）＋側掛六聯裝蜂巢飛彈發射管
      const turretRing = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.18, 0.32, 12), darkMat);
      turretRing.position.y = -0.3;
      const turretArmor = new THREE.Mesh(
        createExtrudedShape([[-0.76, 1.18], [-1.06, 0.1], [-0.9, -1.25], [0.9, -1.25], [1.06, 0.1], [0.76, 1.18]], 0.86, 0.1),
        accentMat
      );
      const optic = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.22, 0.32), makeGlassMat(0x0c1a2e, 0xf59e0b));
      optic.position.set(side * -0.35, 0.56, 0.45);
      for (const bx of [-0.3, 0.3]) {
        const jacket = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 0.95, 8), accentMat);
        jacket.rotation.x = Math.PI / 2;
        jacket.position.set(bx, 0.12, 1.15);
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 3.05, 8), darkMat);
        barrel.rotation.x = Math.PI / 2;
        barrel.position.set(bx, 0.12, 2.05);
        const evac = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.45, 8), pistonMat);
        evac.rotation.x = Math.PI / 2;
        evac.position.set(bx, 0.12, 1.85);
        const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.15, 0.28, 8), darkMat);
        muzzle.rotation.x = Math.PI / 2;
        muzzle.position.set(bx, 0.12, 3.55);
        g.add(jacket, barrel, evac, muzzle);
      }
      // 側掛六聯裝圓筒飛彈發射巢
      const podFrame = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.58, 1.15), darkMat);
      podFrame.position.set(side * 0.92, 0.38, -0.1);
      for (let my = -0.12; my <= 0.12; my += 0.24) {
        for (let mx = -0.2; mx <= 0.2; mx += 0.2) {
          const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 1.24, 6), pistonMat);
          tube.rotation.x = Math.PI / 2;
          tube.position.set(side * 0.92 + mx, 0.38 + my, -0.05);
          g.add(tube);
        }
      }
      g.add(turretRing, turretArmor, optic, podFrame);
      return g;
    }

    if (this.stageKey === 'maglev') {
      // S4 磁浮砲車：分離懸浮式匿蹤雙軌電磁砲翼（帶 3 道發光超導加速環與側翼擾流板）
      const pod = new THREE.Mesh(
        createExtrudedShape([[0, 2.15], [0.85, 0.9], [0.98, -1.55], [0.45, -1.95], [-0.45, -1.95], [-0.98, -1.55], [-0.85, 0.9]], 0.72, 0.09),
        accentMat
      );
      const fin = new THREE.Mesh(
        createExtrudedShape([[0, 0.8], [side * 0.95, -0.4], [side * 0.75, -1.3], [0, -1.1]], 0.12, 0.025),
        darkMat
      );
      fin.position.set(side * 0.75, 0.1, -0.2);
      const railL = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 3.5, 8), pistonMat);
      railL.rotation.x = Math.PI / 2;
      railL.position.set(-0.32, 0.12, 1.55);
      const railR = railL.clone();
      railR.position.x = 0.32;
      const plasmaCore = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.2, 8), new THREE.MeshBasicMaterial({ color: 0x22f3ff }));
      plasmaCore.rotation.x = Math.PI / 2;
      plasmaCore.position.set(0, 0.12, 1.55);
      // 3 道電磁加速線圈環套在砲管上
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xff2ec4 });
      for (const rz of [0.85, 1.75, 2.65]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.055, 6, 14), ringMat);
        ring.position.set(0, 0.12, rz);
        g.add(ring);
      }
      g.add(pod, fin, railL, railR, plasmaCore);
      this.floatingParts.push({ group: g, baseY: 0.55, phase: side > 0 ? 0 : Math.PI });
      return g;
    }

    if (this.stageKey === 'ocean') {
      // S5 海上航母：匿蹤多面三聯裝大型海軍艦砲塔＋獨立白色圓頂方陣近防快砲（CIWS）
      const barbette = new THREE.Mesh(new THREE.CylinderGeometry(1.08, 1.24, 0.42, 14), darkMat);
      barbette.position.y = -0.22;
      const stealthHood = new THREE.Mesh(
        createExtrudedShape([[-0.72, 1.15], [-1.05, 0.1], [-0.88, -1.18], [0.88, -1.18], [1.05, 0.1], [0.72, 1.15]], 0.78, 0.12),
        accentMat
      );
      for (const bx of [-0.42, 0, 0.42]) {
        const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.78, 8), darkMat);
        sleeve.rotation.x = Math.PI / 2;
        sleeve.position.set(bx, 0.14, 1.15);
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.125, 2.85, 8), pistonMat);
        barrel.rotation.x = Math.PI / 2;
        barrel.position.set(bx, 0.14, 2.15);
        g.add(sleeve, barrel);
      }
      // 獨立白色圓頂方陣近防砲（CIWS Phalanx）＋火控雷達
      const ciwsBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.35, 10), darkMat);
      ciwsBase.position.set(side * 0.55, 0.58, -0.52);
      const ciwsDome = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.34, 6, 10), pistonMat);
      ciwsDome.position.set(side * 0.55, 0.92, -0.52);
      const fireControl = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.18, 0.22), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      fireControl.position.set(side * -0.32, 0.56, -0.45);
      g.add(barbette, stealthHood, ciwsBase, ciwsDome, fireControl);
      return g;
    }

    if (this.stageKey === 'volcano') {
      // S6 火山鑽探機甲：重工業斜角裝甲肩罩＋雙液壓推桿＋多段螺旋合金高溫電漿巨鑽
      const shoulderArmor = new THREE.Mesh(
        createExtrudedShape([[-0.72, 0.95], [-0.95, 0.1], [-0.82, -1.05], [0.82, -1.05], [0.95, 0.1], [0.72, 0.95]], 0.95, 0.12),
        accentMat
      );
      const bearing = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.92, 0.45, 12), darkMat);
      bearing.rotation.x = Math.PI / 2;
      bearing.position.set(0, 0, 0.85);
      for (const px of [-0.52, 0.52]) {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.1, 8), pistonMat);
        rod.rotation.x = Math.PI / 2;
        rod.position.set(px, 0.35, 0.72);
        g.add(rod);
      }

      const drillGroup = new THREE.Group();
      drillGroup.position.set(0, 0, 2.05);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.82, 2.85, 8), pistonMat);
      cone.rotation.x = Math.PI / 2;
      // 3 片交錯重型合金切削鑽刃＋雙道熾熱電漿加熱環
      for (let b = 0; b < 3; b++) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.25, 2.05), darkMat);
        fin.rotation.z = (b * Math.PI) / 3;
        fin.position.z = -0.25;
        drillGroup.add(fin);
      }
      const magmaRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.1, 6, 14), new THREE.MeshBasicMaterial({ color: 0xff5a1f }));
      magmaRing1.position.z = -0.95;
      const magmaRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.08, 6, 14), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
      magmaRing2.position.z = 0.05;
      drillGroup.add(cone, magmaRing1, magmaRing2);
      this.bossSpinners.push(drillGroup);
      g.add(shoulderArmor, bearing, drillGroup);
      return g;
    }

    if (this.stageKey === 'glacier') {
      // S7 極地冰川巨蟹：球形液壓肩關節＋重裝弧形雙顎巨螯＋高壓液態氮冷凍砲管
      const shoulderBall = new THREE.Mesh(new THREE.SphereGeometry(0.68, 12, 10), darkMat);
      const forearm = new THREE.Mesh(
        createExtrudedShape([[-0.52, 0.95], [-0.72, 0.1], [-0.58, -0.85], [0.58, -0.85], [0.72, 0.1], [0.52, 0.95]], 0.72, 0.1),
        accentMat
      );
      forearm.position.set(0, 0, 0.55);
      const pincerOut = new THREE.Mesh(
        createExtrudedShape([[0, 2.75], [0.68, 1.15], [0.52, -0.3], [-0.15, -0.3], [-0.08, 1.25]], 0.58, 0.08),
        pistonMat
      );
      pincerOut.position.set(side * 0.48, 0.05, 1.25);
      const pincerIn = new THREE.Mesh(
        createExtrudedShape([[0, 2.2], [0.28, 0.8], [0.22, -0.3], [-0.42, -0.3], [-0.22, 1.05]], 0.52, 0.08),
        pistonMat
      );
      pincerIn.position.set(side * -0.44, 0.05, 1.15);
      const cryoNozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 1.15, 10), darkMat);
      cryoNozzle.rotation.x = Math.PI / 2;
      cryoNozzle.position.set(0, 0.15, 1.45);
      const cryoCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      cryoCore.position.set(0, 0.18, 2.05);
      g.add(shoulderBall, forearm, pincerOut, pincerIn, cryoNozzle, cryoCore);
      return g;
    }

    if (this.stageKey === 'blackhole') {
      // S8 黑洞終極母體：雙層反向旋轉異星重力護盾稜柱塔＋雙陀螺儀能量環＋金屬力場導爪
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(1.08, 0),
        new THREE.MeshStandardMaterial({ color: 0xd946ef, emissive: 0x9333ea, emissiveIntensity: 1.25, roughness: 0.12, metalness: 0.65 })
      );
      crystal.scale.set(0.78, 1.52, 0.78);
      const orbitRing1 = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.085, 8, 24), new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
      orbitRing1.rotation.x = Math.PI / 2.3;
      const orbitRing2 = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.07, 8, 20), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
      orbitRing2.rotation.y = Math.PI / 2.4;
      for (let c = 0; c < 3; c++) {
        const ang = (c * Math.PI * 2) / 3;
        const pylon = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.65, 5), darkMat);
        pylon.position.set(Math.cos(ang) * 1.15, 0, Math.sin(ang) * 1.15);
        pylon.rotation.z = -Math.cos(ang) * 0.25;
        g.add(pylon);
      }
      this.bossSpinners.push(crystal, orbitRing1, orbitRing2);
      g.add(crystal, orbitRing1, orbitRing2);
      this.floatingParts.push({ group: g, baseY: 0.85, phase: side > 0 ? 0 : Math.PI });
      return g;
    }

    // S1 都市雙足步行坦克：經典斜角重型雙聯裝火神砲塔
    const housing = new THREE.Mesh(
      createExtrudedShape([[-0.72, 1.15], [-1.02, 0.15], [-0.88, -1.15], [0.88, -1.15], [1.02, 0.15], [0.72, 1.15]], 0.95, 0.1),
      accentMat
    );
    const sensor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.36), new THREE.MeshBasicMaterial({ color: 0xff2244 }));
    sensor.position.set(0, 0.62, 0.55);

    for (const bx of [-0.36, 0.36]) {
      const jacket = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.9, 8), accentMat);
      jacket.rotation.x = Math.PI / 2;
      jacket.position.set(bx, 0.05, 1.1);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 2.35, 8), darkMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(bx, 0.05, 1.75);
      const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.26, 8), darkMat);
      muzzle.rotation.x = Math.PI / 2;
      muzzle.position.set(bx, 0.05, 2.88);
      g.add(jacket, barrel, muzzle);
    }
    g.add(housing, sensor);
    return g;
  }

  _onPartDestroyed(partName) {
    const part = partName === 'leftTurret' ? this.parts.left : partName === 'rightTurret' ? this.parts.right : this.parts.core;
    this.fx.spawnExplosion(part.x, WORLD.AIR_Y + 0.5, part.z, 0xff6622, 2.8, 30);
    this.fx.addShake(1.05);
    this.audio.playExplosion('boss');

    if (partName === 'leftTurret') {
      this.leftTurretGroup.visible = false;
      this.leftHusk.visible = true;
    } else if (partName === 'rightTurret') {
      this.rightTurretGroup.visible = false;
      this.rightHusk.visible = true;
    }

    if (!this.parts.left.alive && !this.parts.right.alive && this.state === BOSS_STATES.PHASE1_ASSAULT) {
      this.state = BOSS_STATES.TRANSFORMING;
      this.stateTimer = 2.0;
      this.phase = 2;
      this.hiddenCannons.visible = true;
      this.coreRing2.visible = true;
      this.coreMat.color.setHex(0xff3355);
      this.coreMat.emissive.setHex(0xff1144);
      this.coreMat.emissiveIntensity = 2.1;
      this.coreRing.material.color.setHex(0xff55aa);
      this.weaponSystem.clearEnemyBulletsInRadius(0, 0, 45);
      this.audio.playWarning();
      this.fx.addShake(0.95);
    }

    if (partName === 'core') {
      this.state = BOSS_STATES.DYING;
      this.stateTimer = 2.1;
      this.dyingBurstTimer = 0;
      this.parts.left.alive = false;
      this.parts.right.alive = false;
      this.weaponSystem.clearEnemyBulletsInRadius(0, 0, 50);
      this.fx.addShake(1.35);
      this.audio.playExplosion('boss');
    }
  }

  getStatusLabel() {
    switch (this.state) {
      case BOSS_STATES.INTRO:
        return `警戒：${this.stageCfg.bossName} 進場中`;
      case BOSS_STATES.PHASE1_ASSAULT:
        return '階段 1：核心閉鎖！優先摧毀左右武裝';
      case BOSS_STATES.TRANSFORMING:
        return '⚠ 機械變形中：核心防爆門展開！';
      case BOSS_STATES.PHASE2_OVERDRIVE:
        return '階段 2：過載核心暴露！全力集火';
      case BOSS_STATES.DYING:
        return '⚡ 裝甲崩解！反應爐連鎖引爆中';
      default:
        return '目標已摧毀';
    }
  }

  getTotalHpRatio() {
    const cur = this.parts.left.hp + this.parts.right.hp + this.parts.core.hp;
    const max = this.parts.left.maxHp + this.parts.right.maxHp + this.parts.core.maxHp;
    return Math.max(0, cur / max);
  }

  getTargetList() {
    if (!this.alive || this.state === BOSS_STATES.DYING || this.state === BOSS_STATES.DEAD) return [];
    const list = [];
    if (this.parts.left.alive) list.push(this.parts.left);
    if (this.parts.right.alive) list.push(this.parts.right);
    if (this.parts.core.alive) list.push(this.parts.core);
    return list;
  }

  update(dt, players, weaponSystem) {
    if (!this.alive) return;
    this.age += dt;

    this.smokeTimer -= dt;
    if (this.smokeTimer <= 0 && this.fx.spawnSmoke) {
      this.smokeTimer = 0.14;
      if (!this.parts.left.alive) {
        this.fx.spawnSmoke(this.parts.left.x, WORLD.AIR_Y + 0.5, this.parts.left.z, 0x334155, 0.9);
        if (Math.random() < 0.35) this.fx.spawnSpark(this.parts.left.x, WORLD.AIR_Y + 0.5, this.parts.left.z, 0xffaa33);
      }
      if (!this.parts.right.alive) {
        this.fx.spawnSmoke(this.parts.right.x, WORLD.AIR_Y + 0.5, this.parts.right.z, 0x334155, 0.9);
        if (Math.random() < 0.35) this.fx.spawnSpark(this.parts.right.x, WORLD.AIR_Y + 0.5, this.parts.right.z, 0xffaa33);
      }
    }

    for (const part of [this.parts.left, this.parts.right, this.parts.core]) {
      part.x = this.x + part.offsetX;
      part.z = this.z + part.offsetZ;
      if (part.flashCooldown > 0) part.flashCooldown -= dt;
      if (part.flashTimer > 0) {
        part.flashTimer -= dt;
        if (part.flashTimer <= 0) setGroupFlash(part.mesh, false);
      }
    }

    if (this.state === BOSS_STATES.INTRO) {
      this.z += 4.2 * dt;
      this._animateMotion(dt, 3.6, true);
      if (this.z >= this.targetZ) {
        this.z = this.targetZ;
        this.state = BOSS_STATES.PHASE1_ASSAULT;
      }
    } else if (this.state === BOSS_STATES.PHASE1_ASSAULT) {
      this._updateBossMovement(dt, 1);
      this._animateMotion(dt, 3.6, false);
      this._updatePhase1Fire(dt, players, weaponSystem);
    } else if (this.state === BOSS_STATES.TRANSFORMING) {
      this.stateTimer -= dt;
      const prog = Math.min(1, 1 - this.stateTimer / 2.0);
      this.coreShieldL.position.x = -0.65 - prog * 1.15;
      this.coreShieldL.rotation.z = prog * 0.65;
      this.coreShieldR.position.x = 0.65 + prog * 1.15;
      this.coreShieldR.rotation.z = -prog * 0.65;
      this.coreElevator.position.y = prog * 0.85;
      this.hiddenCannons.position.z = -1.2 + prog * 1.45;
      this.coreRing.rotation.z += dt * 7;
      this.coreRing2.rotation.x += dt * 5;
      this.coreRing2.rotation.y += dt * 4;
      if (this.stateTimer <= 0) {
        this.state = BOSS_STATES.PHASE2_OVERDRIVE;
        this.coreFireTimer = 0.5;
      }
    } else if (this.state === BOSS_STATES.PHASE2_OVERDRIVE) {
      this._updateBossMovement(dt, 2);
      this._animateMotion(dt, 5.4, false);
      this.coreRing.rotation.z += dt * 8.5;
      this.coreRing2.rotation.x += dt * 6;
      this.coreRing2.rotation.y += dt * 5;
      this._updatePhase2Fire(dt, players, weaponSystem);
    } else if (this.state === BOSS_STATES.DYING) {
      this.stateTimer -= dt;
      this.dyingBurstTimer -= dt;
      this.root.rotation.z = Math.sin(this.age * 16) * 0.08 + (1 - this.stateTimer / 2.1) * 0.22;
      this.chassis.position.y = Math.max(1.0, this.chassis.position.y - dt * 0.45);
      if (this.dyingBurstTimer <= 0) {
        this.dyingBurstTimer = 0.18;
        const rx = this.x + (Math.random() - 0.5) * 6.5;
        const rz = this.z + (Math.random() - 0.5) * 4.5;
        this.fx.spawnExplosion(rx, WORLD.AIR_Y + 0.5, rz, Math.random() < 0.45 ? 0xd044ff : 0xff6622, 2.2, 16);
        this.fx.addShake(0.85);
        this.audio.playExplosion('large');
      }
      if (this.stateTimer <= 0) {
        this.state = BOSS_STATES.DEAD;
        this.alive = false;
        this.fx.spawnExplosion(this.x, WORLD.AIR_Y + 1.0, this.z, 0xffaa22, 4.8, 65);
        this.fx.addShake(1.8);
        this.audio.playExplosion('boss');
        this.dispose();
      }
    }

    this.root.position.set(this.x, WORLD.GROUND_Y, this.z);
  }

  /**
   * 依 8 關卡 Boss 特性差異化機動路徑（橫移、8字盤旋、切軌急停、鑽頭前衝、螃蟹步）
   */
  _updateBossMovement(dt, phase) {
    const mult = phase === 2 ? 1.4 : 1.0;
    const t = this.age * mult;
    switch (this.stageKey) {
      case 'skyfort':
        this.x = Math.sin(t * 0.48) * 5.2;
        this.z = this.targetZ + Math.sin(t * 0.9) * 1.1;
        break;
      case 'desert':
        this.x = Math.sin(t * 0.52) * 4.6;
        this.z = this.targetZ + Math.max(0, Math.sin(t * 0.7)) * 1.8;
        break;
      case 'maglev': {
        // 高速切軌橫移（分段駐停開火）
        const wave = Math.sin(t * 0.95);
        this.x = Math.sign(wave) * Math.pow(Math.abs(wave), 0.45) * 5.8;
        this.z = this.targetZ;
        break;
      }
      case 'ocean':
        // 超級航空母艦：穩重巨艦橫向巡航壓迫
        this.x = Math.sin(t * 0.44) * 4.4;
        this.z = this.targetZ + Math.sin(t * 0.6) * 0.9;
        break;
      case 'volcano': {
        // 火山鑽探機甲：週期性前衝鑽擊壓迫再後撤
        this.x = Math.sin(t * 0.62) * 4.5;
        const lunge = Math.max(0, Math.sin(t * 0.85 - 0.8));
        this.z = this.targetZ + Math.pow(lunge, 3) * 4.2;
        break;
      }
      case 'glacier':
        // 極地巨蟹：急停急走橫向螃蟹步
        this.x = Math.sin(t * 1.05) * 5.1;
        this.z = this.targetZ + Math.cos(t * 2.1) * 0.9;
        break;
      case 'blackhole':
        // 黑洞母體：莊嚴大範圍重力漂移
        this.x = Math.sin(t * 0.58) * 4.9;
        this.z = this.targetZ + Math.cos(t * 0.65) * 1.5;
        break;
      default:
        // Stage 1 雙足步行坦克
        this.x = Math.sin(t * 0.65) * 4.8;
        this.z = this.targetZ;
        break;
    }
  }

  _animateMotion(dt, speed, footstepShake) {
    this.walkCycle += dt * speed;
    const s = Math.sin(this.walkCycle);
    for (let i = 0; i < this.bossSpinners.length; i++) {
      const sp = this.bossSpinners[i];
      if (this.stageKey === 'volcano') sp.rotation.z += dt * 13;
      else if (this.stageKey === 'blackhole') sp.rotation.z += dt * (i % 2 === 0 ? 2.8 : -4.2);
      else if (this.stageKey === 'desert') sp.rotation.y += dt * 3.5;
      else sp.rotation.y += dt * 16; // 空中要塞渦輪／叢林雙旋翼高速旋轉
    }
    for (const fp of this.floatingParts) {
      fp.group.position.y = fp.baseY + Math.sin(this.age * 3.2 + fp.phase) * 0.35;
    }
    for (const cl of this.crabLegs) {
      cl.group.rotation.y = Math.sin(this.walkCycle * 1.8 + cl.idx * 1.2) * 0.25 * cl.side;
    }
    if (this.legL && this.legR) {
      this.legL.position.z = s * 0.9;
      this.legR.position.z = -s * 0.9;
      this.chassis.position.y = (this.phase === 2 ? 2.3 : 2.05) + Math.abs(Math.cos(this.walkCycle)) * 0.24;
      if (footstepShake && Math.sign(s) !== this.lastStepSign && Math.abs(s) > 0.2) {
        this.lastStepSign = Math.sign(s);
        this.fx.addShake(0.22);
      }
    } else if (this.stageKey === 'blackhole' || this.stageKey === 'skyfort') {
      this.chassis.position.y = 2.25 + Math.sin(this.walkCycle * 0.7) * 0.32;
    }
  }

  /**
   * 8 關卡專屬 Phase 1 攻擊彈幕（各自具有獨特彈種、節奏與顏色）
   */
  _updatePhase1Fire(dt, players, weaponSystem) {
    const target = players.find((p) => p.alive) || players[0];
    const bSpd = this.diff.bulletSpeedMult;
    const extra = this.diff.extraBullets;
    const sk = this.stageKey;

    if (this.parts.left.alive) {
      this.leftFireTimer -= dt;
      if (this.leftFireTimer <= 0) {
        const lx = this.parts.left.x;
        const lz = this.parts.left.z + 1.2;
        const base = target ? Math.atan2(target.x - lx, target.z - lz) : 0;
        if (sk === 'skyfort') {
          this.leftFireTimer = 1.75 * this.diff.fireRateMult;
          const cnt = 8 + extra;
          for (let i = 0; i < cnt; i++) {
            const a = (i / cnt) * Math.PI * 2 + this.age;
            weaponSystem.spawnEnemyBullet(lx, lz, Math.sin(a) * 7.6 * bSpd, Math.cos(a) * 7.6 * bSpd, 0x38bdf8, 0.34);
          }
        } else if (sk === 'maglev') {
          // 磁浮軌道砲：高速 3 連直線青藍光束列
          this.leftFireTimer = 1.15 * this.diff.fireRateMult;
          for (let k = 0; k < 3; k++) {
            weaponSystem.spawnEnemyBullet(lx, lz + k * 0.65, 0, (12.5 + k * 0.9) * bSpd, 0x22f3ff, 0.32);
          }
        } else if (sk === 'volcano') {
          // 火山鑽頭：高溫熔岩散射錐
          this.leftFireTimer = 1.45 * this.diff.fireRateMult;
          for (let i = -2; i <= 2; i++) {
            const a = i * 0.24 + Math.sin(this.age * 2) * 0.12;
            weaponSystem.spawnEnemyBullet(lx, lz + 0.6, Math.sin(a) * 9.5 * bSpd, Math.cos(a) * 9.5 * bSpd, 0xff6b2b, 0.38);
          }
        } else if (sk === 'glacier') {
          // 極地巨螯：十字雪花冰晶擴散彈
          this.leftFireTimer = 1.55 * this.diff.fireRateMult;
          const offset = (Math.floor(this.age) % 2) * (Math.PI / 4);
          for (let i = 0; i < 4; i++) {
            const a = offset + (i * Math.PI) / 2;
            weaponSystem.spawnEnemyBullet(lx, lz, Math.sin(a) * 8.4 * bSpd, Math.cos(a) * 8.4 * bSpd, 0xbae6fd, 0.36);
          }
        } else if (sk === 'blackhole') {
          // 黑洞重力稜柱：紫色弧形引力漩渦
          this.leftFireTimer = 1.3 * this.diff.fireRateMult;
          for (let i = -2; i <= 2; i++) {
            const a = base + i * 0.28 + Math.sin(this.age * 2.5) * 0.2;
            weaponSystem.spawnEnemyBullet(lx, lz, Math.sin(a) * 8.8 * bSpd, Math.cos(a) * 8.8 * bSpd, 0xd946ef, 0.36);
          }
        } else {
          // city / desert / ocean
          this.leftFireTimer = (sk === 'ocean' ? 1.3 : 1.6) * this.diff.fireRateMult;
          const half = 2 + Math.floor(extra / 2);
          const color = sk === 'desert' ? 0xf59e0b : sk === 'ocean' ? 0x38bdf8 : 0xff4455;
          for (let i = -half; i <= half; i++) {
            const a = base + i * (sk === 'ocean' ? 0.17 : 0.21);
            weaponSystem.spawnEnemyBullet(lx, lz, Math.sin(a) * 8.8 * bSpd, Math.cos(a) * 8.8 * bSpd, color, 0.36);
          }
        }
      }
    }

    if (this.parts.right.alive) {
      this.rightFireTimer -= dt;
      if (this.rightFireTimer <= 0) {
        const rx = this.parts.right.x;
        const rz = this.parts.right.z + 1.2;
        const base = target ? Math.atan2(target.x - rx, target.z - rz) : 0;
        if (sk === 'skyfort') {
          this.rightFireTimer = 1.75 * this.diff.fireRateMult;
          const cnt = 8 + extra;
          for (let i = 0; i < cnt; i++) {
            const a = (i / cnt) * Math.PI * 2 - this.age;
            weaponSystem.spawnEnemyBullet(rx, rz, Math.sin(a) * 7.6 * bSpd, Math.cos(a) * 7.6 * bSpd, 0x38bdf8, 0.34);
          }
        } else if (sk === 'maglev') {
          this.rightFireTimer = 1.15 * this.diff.fireRateMult;
          for (let k = 0; k < 3; k++) {
            weaponSystem.spawnEnemyBullet(rx, rz + k * 0.65, 0, (12.5 + k * 0.9) * bSpd, 0xff2ec4, 0.32);
          }
        } else if (sk === 'glacier') {
          this.rightFireTimer = 1.25 * this.diff.fireRateMult;
          for (const sp of [-0.1, 0, 0.1]) {
            const a = base + sp;
            weaponSystem.spawnEnemyBullet(rx, rz, Math.sin(a) * 12.2 * bSpd, Math.cos(a) * 12.2 * bSpd, 0x38bdf8, 0.3);
          }
        } else {
          this.rightFireTimer = (sk === 'desert' ? 1.1 : 1.3) * this.diff.fireRateMult;
          const color = sk === 'blackhole' ? 0x22d3ee : sk === 'volcano' ? 0xfbbf24 : 0xffaa22;
          for (const spread of [-0.14, 0, 0.14]) {
            const a = base + spread;
            weaponSystem.spawnEnemyBullet(rx, rz, Math.sin(a) * 11.4 * bSpd, Math.cos(a) * 11.4 * bSpd, color, 0.34);
          }
        }
      }
    }

    this.coreFireTimer -= dt;
    if (this.coreFireTimer <= 0) {
      this.coreFireTimer = (sk === 'blackhole' ? 1.85 : 2.35) * this.diff.fireRateMult;
      const count = (sk === 'blackhole' ? 14 : sk === 'glacier' ? 12 : 10) + extra * 2;
      const col =
        sk === 'blackhole' ? 0xc026d3 :
        sk === 'volcano' ? 0xff5a1f :
        sk === 'glacier' ? 0x7dd3fc :
        sk === 'ocean' ? 0xfacc15 :
        sk === 'maglev' ? 0xff2ec4 :
        sk === 'desert' ? 0xf59e0b : 0x38bdf8;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + this.age;
        weaponSystem.spawnEnemyBullet(this.parts.core.x, this.parts.core.z + 0.8, Math.sin(a) * 6.8 * bSpd, Math.cos(a) * 6.8 * bSpd, col, 0.35);
      }
    }
  }

  /**
   * 8 關卡專屬 Phase 2 過載彈幕（每關獨特幾何與節奏）
   */
  _updatePhase2Fire(dt, players, weaponSystem) {
    const bSpd = this.diff.bulletSpeedMult;
    const sk = this.stageKey;
    const extra = Math.min(2, this.diff.extraBullets);

    this.coreFireTimer -= dt;
    if (this.coreFireTimer <= 0) {
      if (sk === 'blackhole') {
        // 最終關：雙向反轉 6 臂黑洞引力渦流彈幕
        this.coreFireTimer = 0.2 * this.diff.fireRateMult;
        this.spiralAngle += 0.38;
        const arms = 6 + extra;
        for (let arm = 0; arm < arms; arm++) {
          const dir = arm % 2 === 0 ? 1 : -1;
          const a = dir * this.spiralAngle + (arm * Math.PI * 2) / arms;
          const col = arm % 2 === 0 ? 0xd946ef : 0x22d3ee;
          weaponSystem.spawnEnemyBullet(this.parts.core.x, this.parts.core.z + 0.8, Math.sin(a) * 9.0 * bSpd, Math.cos(a) * 9.0 * bSpd, col, 0.34);
        }
      } else if (sk === 'glacier') {
        // S7 極地巨蟹：6 瓣冰晶雪花旋轉幾何彈幕
        this.coreFireTimer = 0.28 * this.diff.fireRateMult;
        this.spiralAngle += 0.24;
        for (let arm = 0; arm < 6; arm++) {
          const a = this.spiralAngle + (arm * Math.PI * 2) / 6;
          weaponSystem.spawnEnemyBullet(this.parts.core.x, this.parts.core.z + 0.8, Math.sin(a) * 8.4 * bSpd, Math.cos(a) * 8.4 * bSpd, 0xbae6fd, 0.34);
        }
      } else if (sk === 'volcano') {
        // S6 火山鑽探：狂暴雙向橘紅岩漿噴發
        this.coreFireTimer = 0.22 * this.diff.fireRateMult;
        this.spiralAngle += 0.42;
        const arms = 5 + extra;
        for (let arm = 0; arm < arms; arm++) {
          const a = this.spiralAngle + (arm * Math.PI * 2) / arms;
          weaponSystem.spawnEnemyBullet(this.parts.core.x, this.parts.core.z + 0.8, Math.sin(a) * 9.4 * bSpd, Math.cos(a) * 9.4 * bSpd, arm % 2 === 0 ? 0xff5a1f : 0xfbbf24, 0.36);
        }
      } else if (sk === 'maglev') {
        // S4 磁浮砲車：霓虹波浪掃射光幕
        this.coreFireTimer = 0.24 * this.diff.fireRateMult;
        this.spiralAngle += 0.55;
        const sweep = Math.sin(this.spiralAngle) * 0.75;
        for (const off of [-0.35, 0, 0.35]) {
          const a = sweep + off;
          weaponSystem.spawnEnemyBullet(this.parts.core.x, this.parts.core.z + 1.0, Math.sin(a) * 10.6 * bSpd, Math.cos(a) * 10.6 * bSpd, off === 0 ? 0xff2ec4 : 0x22f3ff, 0.34);
        }
      } else if (sk === 'skyfort') {
        // S2 空中要塞：8 方向交錯扇形青藍光幕
        this.coreFireTimer = 0.34 * this.diff.fireRateMult;
        this.spiralAngle += 0.26;
        for (let i = -3; i <= 3; i++) {
          const a = i * 0.22 + Math.sin(this.spiralAngle) * 0.18;
          weaponSystem.spawnEnemyBullet(this.parts.core.x, this.parts.core.z + 0.9, Math.sin(a) * 8.6 * bSpd, Math.cos(a) * 8.6 * bSpd, 0x38bdf8, 0.34);
        }
      } else {
        // city / desert / ocean
        this.coreFireTimer = 0.22 * this.diff.fireRateMult;
        this.spiralAngle += 0.33;
        const arms = 4 + extra;
        const col = sk === 'desert' ? 0xf59e0b : sk === 'ocean' ? 0x38bdf8 : 0xff33aa;
        for (let arm = 0; arm < arms; arm++) {
          const a = this.spiralAngle + (arm * Math.PI * 2) / arms;
          weaponSystem.spawnEnemyBullet(this.parts.core.x, this.parts.core.z + 0.8, Math.sin(a) * 8.6 * bSpd, Math.cos(a) * 8.6 * bSpd, col, 0.35);
        }
      }
    }

    this.rightFireTimer -= dt;
    if (this.rightFireTimer <= 0) {
      this.rightFireTimer = (sk === 'blackhole' ? 1.05 : 1.35) * this.diff.fireRateMult;
      const target = players.find((p) => p.alive) || players[0];
      const base = target ? Math.atan2(target.x - this.x, target.z - this.z) : 0;
      for (const ox of [-1.55, 1.55]) {
        weaponSystem.spawnEnemyBullet(this.x + ox, this.z + 2.0, Math.sin(base) * 11.8 * bSpd, Math.cos(base) * 11.8 * bSpd, 0x38f2ff, 0.33);
      }
    }
  }

  dispose() {
    if (this.root.parent) this.scene.remove(this.root);
  }
}

export class EnemyDirector {
  constructor(scene, weaponSystem, fx, audio) {
    this.scene = scene;
    this.weaponSystem = weaponSystem;
    this.fx = fx;
    this.audio = audio;

    this.stageCfg = STAGES[0];
    this.diffCfg = DIFFICULTY_CFG.normal;
    this.enemies = [];
    this.boss = null;
    this.stageTime = 0;
    this.nextEventIdx = 0;
    this.bossSpawned = false;
    this.bossDefeated = false;
    this.warningTimer = 0;

    // 背景非同步預載 assets/models/manifest.json 中啟用的外部寫實 GLB 敵軍模型
    preloadEnemyModels();
  }

  reset(stageCfg = STAGES[0], diffCfg = DIFFICULTY_CFG.normal) {
    this.stageCfg = stageCfg;
    this.diffCfg = diffCfg;
    for (const e of this.enemies) e.dispose();
    this.enemies.length = 0;
    if (this.boss) {
      this.boss.dispose();
      this.boss = null;
    }
    this.stageTime = 0;
    this.nextEventIdx = 0;
    this.bossSpawned = false;
    this.bossDefeated = false;
    this.warningTimer = 0;

    // 背景非同步預載 assets/models/manifest.json 中啟用的外部寫實 GLB 敵軍模型
    preloadEnemyModels();
  }

  getTargets() {
    const list = [];
    for (const e of this.enemies) {
      if (e.alive) list.push(e);
    }
    if (this.boss && this.boss.alive) {
      list.push(...this.boss.getTargetList());
    }
    return list;
  }

  jumpToBoss() {
    const timeline = this.stageCfg.timeline;
    const bossEv = timeline[timeline.length - 1];
    if (bossEv && !this.bossSpawned) {
      this.nextEventIdx = timeline.length - 1;
      this.stageTime = bossEv.time - 0.1;
    }
  }

  update(dt, players, callbacks) {
    this.stageTime += dt;

    const timeline = this.stageCfg.timeline;
    while (this.nextEventIdx < timeline.length && this.stageTime >= timeline[this.nextEventIdx].time) {
      const ev = timeline[this.nextEventIdx++];
      this._spawnWaveEvent(ev, callbacks);
    }

    if (this.warningTimer > 0) {
      this.warningTimer -= dt;
      if (this.warningTimer <= 0) {
        if (callbacks.onWarningEnd) callbacks.onWarningEnd();
        this.boss = new StageBoss(this.scene, this.stageCfg, this.diffCfg, this.fx, this.audio, this.weaponSystem);
      }
    }

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!e.alive) {
        e.dispose();
        this.enemies.splice(i, 1);
        continue;
      }
      e.update(dt, players, this.weaponSystem);
    }

    if (this.boss) {
      if (this.boss.alive) {
        this.boss.update(dt, players, this.weaponSystem);
      } else if (!this.bossDefeated) {
        this.bossDefeated = true;
        this.weaponSystem.clearEnemyBulletsInRadius(0, 0, 50);
        if (callbacks.onBossDefeated) callbacks.onBossDefeated();
      }
    }
  }

  handleEnemyKilled(target, killerPlayer) {
    if (killerPlayer) {
      killerPlayer.score += target.score;
    }

    if (target.isBossPart) {
      if (target.partName !== 'core') {
        this.weaponSystem.spawnPickup(target.x, target.z, 'P');
      }
      return;
    }

    const size = target.type === 'bomber' ? 'large' : target.type === 'interceptor' || target.type === 'tank' ? 'medium' : 'small';
    this.fx.spawnExplosion(
      target.x,
      target.isGround ? WORLD.GROUND_Y + 0.5 : WORLD.AIR_Y,
      target.z,
      this.stageCfg.key === 'blackhole' ? 0xd044ff : target.isGround ? 0xff8833 : 0xff5533,
      size === 'large' ? 2.1 : size === 'medium' ? 1.3 : 0.9,
      size === 'large' ? 22 : 12
    );
    this.fx.addShake(size === 'large' ? 0.45 : 0.16);
    this.audio.playExplosion(size);

    if (target.drop) {
      let dropKind = target.drop;
      if (dropKind === 'SUB') {
        dropKind = Math.random() < 0.5 ? 'M' : 'H';
      }
      this.weaponSystem.spawnPickup(target.x, target.z, dropKind);
    } else if (target.isGround && Math.random() < 0.4) {
      this.weaponSystem.spawnPickup(target.x, target.z, 'MEDAL');
    }
  }

  _spawnWaveEvent(ev, callbacks) {
    const startZ = WORLD.MIN_Z - 2.5;
    const sk = this.stageCfg.key;
    const dc = this.diffCfg;
    if (ev.type === 'scout_v') {
      const count = ev.count || 5;
      for (let i = 0; i < count; i++) {
        const offset = i - Math.floor(count / 2);
        this.enemies.push(new EnemyUnit(this.scene, 'scout', ev.x + offset * 2.1, startZ - Math.abs(offset) * 1.8, sk, dc, { vx: -offset * 0.35 }));
      }
    } else if (ev.type === 'scout_line') {
      const count = ev.count || 5;
      for (let i = 0; i < count; i++) {
        this.enemies.push(new EnemyUnit(this.scene, 'scout', ev.x + (i % 2 === 0 ? -0.6 : 0.6), startZ - i * 2.2, sk, dc));
      }
    } else if (ev.type === 'interceptor_pair') {
      this.enemies.push(new EnemyUnit(this.scene, 'interceptor', ev.x - 3.6, startZ, sk, dc, { phase: 0 }));
      this.enemies.push(new EnemyUnit(this.scene, 'interceptor', ev.x + 3.6, startZ - 1.2, sk, dc, { phase: Math.PI }));
    } else if (ev.type === 'bomber') {
      this.enemies.push(new EnemyUnit(this.scene, 'bomber', ev.x, startZ - 1.5, sk, dc, { drop: ev.drop || 'P' }));
    } else if (ev.type === 'carrier') {
      this.enemies.push(new EnemyUnit(this.scene, 'carrier', ev.x, startZ, sk, dc, { drop: ev.drop || 'P' }));
    } else if (ev.type === 'tank_convoy') {
      // S5 航母（海面）與 S8 黑洞（外太空）不出現地面坦克，改派精銳戰機編隊出擊
      if (sk === 'ocean' || sk === 'blackhole') {
        const count = ev.count || 2;
        for (let i = 0; i < count; i++) {
          const px = (i - (count - 1) / 2) * 3.8;
          this.enemies.push(new EnemyUnit(this.scene, 'interceptor', px, startZ - i * 1.4, sk, dc, { phase: i * Math.PI }));
        }
      } else {
        const count = ev.count || 2;
        for (let i = 0; i < count; i++) {
          this.enemies.push(new EnemyUnit(this.scene, 'tank', ev.x + i * 2.2, startZ - i * 3.4, sk, dc));
        }
      }
    } else if (ev.type === 'turret_line') {
      // S5 航母與 S8 黑洞不出現固定地面砲台，改派高速戰機橫列編隊
      if (sk === 'ocean' || sk === 'blackhole') {
        const count = ev.count || 3;
        for (let i = 0; i < count; i++) {
          const px = ((i / Math.max(1, count - 1)) - 0.5) * 12.0;
          this.enemies.push(new EnemyUnit(this.scene, 'scout', px, startZ - (i % 2) * 1.8, sk, dc));
        }
      } else {
        const count = ev.count || 3;
        for (let i = 0; i < count; i++) {
          const px = ((i / Math.max(1, count - 1)) - 0.5) * 13.5;
          this.enemies.push(new EnemyUnit(this.scene, 'turret', px, startZ - (i % 2) * 2.5, sk, dc));
        }
      }
    } else if (ev.type === 'boss') {
      this.bossSpawned = true;
      this.warningTimer = 2.8;
      this.audio.playWarning();
      this.audio.startBGM('boss');
      if (callbacks.onBossWarning) callbacks.onBossWarning(this.stageCfg);
    }
  }
}
