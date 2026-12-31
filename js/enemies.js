/**
 * SkyThunder 2.5D — 4 大關卡專屬敵軍、難度倍率系統與 4 大多階段變形 Boss 有限狀態機（FSM）
 * - Stage 1 (city)  ：霓虹都市前線  / IRON STRIDER MK-I（雙足步行坦克）
 * - Stage 2 (desert)：沙漠軍事基地  / SANDSTORM FORTRESS（沙漠重裝履帶移動要塞）
 * - Stage 3 (ocean) ：太平洋航母艦隊 / AEGIS TITAN CVN-09（超巨型雙艦島航空母艦）
 * - Stage 4 (space) ：外太空異星基地 / OMEGA OVERMIND（異星核心母體要塞）
 */

import * as THREE from 'three';
import { WORLD, ENEMY_CFG, STAGES, DIFFICULTY_CFG } from './config.js';
import { createPBRArmorMaps } from './sprites.js';

let nextTargetId = 1;

/* ================== 8 大關卡專屬 PBR 軍武材質庫 ================== */

const pbrSets = {
  city_scout: createPBRArmorMaps('#8c2d38', '#e63946', false),
  city_heavy: createPBRArmorMaps('#334155', '#dc2626', true),
  city_ground: createPBRArmorMaps('#4d5d42', '#2c3626', false),

  skyfort_scout: createPBRArmorMaps('#475569', '#38bdf8', false),
  skyfort_heavy: createPBRArmorMaps('#334155', '#0ea5e9', true),
  skyfort_ground: createPBRArmorMaps('#475569', '#94a3b8', true),

  desert_scout: createPBRArmorMaps('#a67c52', '#d97706', false),
  desert_heavy: createPBRArmorMaps('#8c6d46', '#b45309', true),
  desert_ground: createPBRArmorMaps('#9c8259', '#5c4b32', false),

  maglev_scout: createPBRArmorMaps('#27272a', '#22f3ff', false),
  maglev_heavy: createPBRArmorMaps('#1e1b4b', '#ff2ec4', true),
  maglev_ground: createPBRArmorMaps('#312e81', '#22f3ff', true),

  jungle_scout: createPBRArmorMaps('#2d4c2b', '#84cc16', false),
  jungle_heavy: createPBRArmorMaps('#1f3a20', '#65a30d', true),
  jungle_ground: createPBRArmorMaps('#365314', '#4d7c0f', false),

  volcano_scout: createPBRArmorMaps('#451a03', '#f97316', false),
  volcano_heavy: createPBRArmorMaps('#292524', '#ea580c', true),
  volcano_ground: createPBRArmorMaps('#44403c', '#f59e0b', true),

  glacier_scout: createPBRArmorMaps('#94a3b8', '#38bdf8', false),
  glacier_heavy: createPBRArmorMaps('#64748b', '#0ea5e9', true),
  glacier_ground: createPBRArmorMaps('#cbd5e1', '#0284c7', false),

  blackhole_scout: createPBRArmorMaps('#2a1b4e', '#22d3ee', false),
  blackhole_heavy: createPBRArmorMaps('#1e1538', '#c026d3', true),
  blackhole_ground: createPBRArmorMaps('#312e81', '#a855f7', true),

  carrier: createPBRArmorMaps('#3f6212', '#facc15', true),
  bossRed: createPBRArmorMaps('#881d25', '#f59e0b', true),
};

function makePBRMat(key, roughness = 0.62, metalness = 0.32) {
  const m = pbrSets[key] || pbrSets.city_heavy;
  return new THREE.MeshStandardMaterial({
    map: m.map,
    bumpMap: m.bumpMap,
    bumpScale: 0.03,
    roughnessMap: m.roughnessMap,
    roughness,
    metalness,
    envMapIntensity: 0.45, // 抑制環境反射過曝，徹底避免機翼與裝甲泛白
  });
}

function makeGlassMat(tintHex, emissiveHex) {
  // 改用輕量高反光 StandardMaterial 取代重度 PhysicalMaterial，手機端幀數大幅提升
  return new THREE.MeshStandardMaterial({
    color: tintHex,
    emissive: emissiveHex,
    emissiveIntensity: 0.38,
    roughness: 0.12,
    metalness: 0.65,
    envMapIntensity: 0.7,
  });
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

/**
 * 修正共用材質白化 Bug：以 Material 本身為單位記錄原始 emissive，避免多個子 Mesh 覆寫原色導致永久白化！
 */
function setGroupFlash(root, isFlashing) {
  const visitedMats = new Set();
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material || !obj.material.emissive) return;
    const mat = obj.material;
    if (visitedMats.has(mat)) return;
    visitedMats.add(mat);

    if (mat.userData.origEmissive === undefined) {
      mat.userData.origEmissive = mat.emissive.getHex();
      mat.userData.origEmissiveIntensity = mat.emissiveIntensity ?? 1.0;
    }

    if (isFlashing) {
      mat.emissive.setHex(0xff7b29);
      mat.emissiveIntensity = 0.36;
    } else {
      mat.emissive.setHex(mat.userData.origEmissive);
      mat.emissiveIntensity = mat.userData.origEmissiveIntensity;
    }
  });
}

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
    const g = new THREE.Group();
    const gunMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.48, metalness: 0.65, envMapIntensity: 0.4 });
    const trackMat = new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.92, metalness: 0.15, envMapIntensity: 0.2 });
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
      // 高精細消光現代主戰坦克（M1A2 Abrams：消光裝甲防泛白 + 5對負重輪 + 斜角砲塔 + 抽煙裝置長砲管）
      const mat = makePBRMat(`${this.stageKey}_ground`, 0.82, 0.22);
      const darkArmor = new THREE.MeshStandardMaterial({ color: 0x262d26, roughness: 0.85, metalness: 0.25 });

      // 低矮楔形主車體 + 側裙板 + 車尾散熱格柵
      const hull = new THREE.Mesh(
        createExtrudedShape([[-0.76, 1.15], [-0.82, -1.15], [0.82, -1.15], [0.76, 1.15]], 0.44, 0.05),
        mat
      );
      hull.castShadow = true;
      hull.receiveShadow = true;
      const rearGrille = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.55), darkArmor);
      rearGrille.position.set(0, 0.26, -0.72);

      // 左右厚實履帶 + 側裝甲裙板 + 5 對立體負重輪
      const trackL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 2.42), trackMat);
      trackL.position.set(-0.88, -0.06, 0);
      const trackR = trackL.clone();
      trackR.position.x = 0.88;

      const skirtL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 2.3), mat);
      skirtL.position.set(-1.05, 0.05, 0);
      const skirtR = skirtL.clone();
      skirtR.position.x = 1.05;

      const wheelGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.12, 8);
      wheelGeo.rotateZ(Math.PI / 2);
      for (let w = -2; w <= 2; w++) {
        const wl = new THREE.Mesh(wheelGeo, darkArmor);
        wl.position.set(-0.98, -0.14, w * 0.46);
        const wr = wl.clone();
        wr.position.x = 0.98;
        g.add(wl, wr);
      }

      // 360° 旋轉斜角複合裝甲砲塔 + 尾艙彈藥架 + 車長周視儀 + 抽煙器長身管滑膛砲
      this.turretHead = new THREE.Group();
      this.turretHead.position.y = 0.42;
      const turretBody = new THREE.Mesh(
        createExtrudedShape([[-0.44, 0.72], [-0.64, -0.05], [-0.54, -0.82], [0.54, -0.82], [0.64, -0.05], [0.44, 0.72]], 0.36, 0.045),
        mat
      );
      turretBody.castShadow = true;
      const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.1, 10), darkArmor);
      hatch.position.set(-0.22, 0.24, -0.15);
      const optic = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.22), makeGlassMat(0x0c2438, 0x38bdf8));
      optic.position.set(0.24, 0.26, 0.18);

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.088, 1.95, 8), gunMetal);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.06, 1.25);
      // 砲管中段抽煙裝置（Bore Evacuator）+ 砲口制退器
      const evacuator = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.36, 8), darkArmor);
      evacuator.rotation.x = Math.PI / 2;
      evacuator.position.set(0, 0.06, 1.15);
      const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.2, 8), gunMetal);
      muzzle.rotation.x = Math.PI / 2;
      muzzle.position.set(0, 0.06, 2.2);

      this.turretHead.add(turretBody, hatch, optic, barrel, evacuator, muzzle);
      g.add(hull, rearGrille, trackL, trackR, skirtL, skirtR, this.turretHead);
    } else if (this.type === 'turret') {
      // 高精細消光強化防空碉堡砲台（牢牢釘死地面絕不滑動 + 旋轉雷達天線 + 雙聯裝散熱套筒高射砲）
      const mat = makePBRMat(`${this.stageKey}_ground`, 0.8, 0.28);
      const concreteMat = new THREE.MeshStandardMaterial({ color: 0x3a414c, roughness: 0.92, metalness: 0.1 });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.42, 0.52, 8), concreteMat);
      base.castShadow = true;
      base.receiveShadow = true;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.06, 0.08, 6, 16),
        new THREE.MeshStandardMaterial({ color: 0xca8a04, roughness: 0.65, metalness: 0.3 })
      );
      ring.rotation.x = Math.PI / 2;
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
    this.parts = {
      left: this._makePart('leftTurret', -3.4, 0.5, Math.round(ENEMY_CFG.BOSS.leftTurretHp * hpMult), ENEMY_CFG.BOSS.turretRadius, Math.round(ENEMY_CFG.BOSS.turretScore * scoreMult), this.leftTurretGroup),
      right: this._makePart('rightTurret', 3.4, 0.5, Math.round(ENEMY_CFG.BOSS.rightTurretHp * hpMult), ENEMY_CFG.BOSS.turretRadius, Math.round(ENEMY_CFG.BOSS.turretScore * scoreMult), this.rightTurretGroup),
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
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.85 });
    const pistonMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.2, metalness: 0.95 });
    const armorMat = makePBRMat(`${this.stageKey}_heavy`, 0.4, 0.68);
    const accentMat =
      this.stageKey === 'blackhole' ? makePBRMat('blackhole_ground', 0.3, 0.75) :
      this.stageKey === 'desert' ? makePBRMat('desert_scout', 0.45, 0.58) :
      this.stageKey === 'skyfort' ? makePBRMat('skyfort_scout', 0.38, 0.68) :
      this.stageKey === 'maglev' ? makePBRMat('maglev_ground', 0.32, 0.78) :
      this.stageKey === 'jungle' ? makePBRMat('jungle_scout', 0.5, 0.48) :
      this.stageKey === 'volcano' ? makePBRMat('volcano_scout', 0.45, 0.62) :
      this.stageKey === 'glacier' ? makePBRMat('glacier_ground', 0.28, 0.72) :
      makePBRMat('bossRed', 0.38, 0.62);

    this.chassis = new THREE.Group();
    this.chassis.position.y = 2.05;
    this.root.add(this.chassis);

    this.legL = null;
    this.legR = null;
    this.bossSpinners = [];

    if (this.stageKey === 'city') {
      // Stage 1：雙足步行坦克 IRON STRIDER MK-I
      const buildLeg = () => {
        const leg = new THREE.Group();
        const thigh = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.35, 1.55), armorMat);
        thigh.position.set(0, 1.25, -0.15);
        thigh.castShadow = true;
        const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.3, 8), pistonMat);
        piston.position.set(0, 1.1, 0.65);
        piston.rotation.x = 0.28;
        const foot = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.45, 2.6), darkMetal);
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
      hull.castShadow = true;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.55, 3.2), accentMat);
      deck.position.set(0, 0.85, -0.15);
      this.chassis.add(hull, deck);
    } else if (this.stageKey === 'skyfort') {
      // Stage 2：萬米高空超巨型飛翼母艦 VALKYRIE ARK（寬幅飛翼＋雙反重力旋轉渦輪引擎）
      const wingHull = new THREE.Mesh(
        createExtrudedShape([[0, 2.6], [5.4, -0.4], [4.8, -2.4], [1.8, -1.8], [-1.8, -1.8], [-4.8, -2.4], [-5.4, -0.4]], 1.0, 0.12),
        armorMat
      );
      wingHull.castShadow = true;
      for (const tx of [-2.8, 2.8]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.12, 8, 20), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
        ring.rotation.x = Math.PI / 2;
        ring.position.set(tx, 0.55, -0.6);
        const blade = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.25), pistonMat);
        blade.position.set(tx, 0.55, -0.6);
        this.chassis.add(ring, blade);
        this.bossSpinners.push(blade);
      }
      this.chassis.add(wingHull);
    } else if (this.stageKey === 'desert') {
      // Stage 3：沙漠重裝四履帶陸上巡洋戰艦 SANDSTORM FORTRESS
      for (const tx of [-3.1, -1.8, 1.8, 3.1]) {
        const track = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.1, 5.4), darkMetal);
        track.position.set(tx, 0.55, 0);
        track.castShadow = true;
        this.root.add(track);
      }
      const fortressHull = new THREE.Mesh(
        createExtrudedShape([[-2.8, 2.6], [-3.4, 1.2], [-3.2, -2.4], [3.2, -2.4], [3.4, 1.2], [2.8, 2.6]], 1.35, 0.14),
        armorMat
      );
      fortressHull.castShadow = true;
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.75, 2.8), accentMat);
      bridge.position.set(0, 0.95, -0.5);
      this.chassis.add(fortressHull, bridge);
    } else if (this.stageKey === 'maglev') {
      // Stage 4：賽博龐克超重型磁浮裝甲砲車 HYPERION EXPRESS
      const trainHull = new THREE.Mesh(
        createExtrudedShape([[0, 3.6], [2.2, 2.2], [2.6, -3.0], [-2.6, -3.0], [-2.2, 2.2]], 1.35, 0.12),
        armorMat
      );
      trainHull.castShadow = true;
      for (const nx of [-2.4, 2.4]) {
        const railGlow = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 5.4), new THREE.MeshBasicMaterial({ color: 0x22f3ff }));
        railGlow.position.set(nx, 0.2, -0.2);
        this.chassis.add(railGlow);
      }
      this.chassis.add(trainHull);
    } else if (this.stageKey === 'jungle') {
      // Stage 5：熱帶叢林超重型雙旋翼匿蹤空中砲艇 APEX GUNSHIP
      const body = new THREE.Mesh(
        createExtrudedShape([[0, 3.2], [1.4, 1.4], [1.6, -2.2], [0.8, -3.0], [-0.8, -3.0], [-1.6, -2.2], [-1.4, 1.4]], 1.1, 0.12),
        armorMat
      );
      body.castShadow = true;
      const stubWing = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.28, 1.6), accentMat);
      stubWing.position.set(0, 0.2, 0.2);
      // 雙高速旋轉同軸主旋翼
      for (const rx of [-2.6, 2.6]) {
        const rotor = new THREE.Group();
        rotor.position.set(rx, 1.15, 0.2);
        const b1 = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.06, 0.22), darkMetal);
        const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 4.2), darkMetal);
        rotor.add(b1, b2);
        this.chassis.add(rotor);
        this.bossSpinners.push(rotor);
      }
      this.chassis.add(body, stubWing);
    } else if (this.stageKey === 'volcano') {
      // Stage 6：火山熔岩巨型鑽探機甲 VULCAN DRILLER（雙旋轉電漿鑽頭臂）
      const hull = new THREE.Mesh(
        createExtrudedShape([[-2.4, 2.2], [-3.2, 0.4], [-2.6, -2.2], [2.6, -2.2], [3.2, 0.4], [2.4, 2.2]], 1.45, 0.14),
        armorMat
      );
      hull.castShadow = true;
      const lavaCoreGlow = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.15, 0.45), new THREE.MeshBasicMaterial({ color: 0xff6b2b }));
      lavaCoreGlow.position.set(0, 0.85, 1.4);
      // 左右旋轉巨型鑽頭
      for (const dx of [-3.3, 3.3]) {
        const drill = new THREE.Mesh(new THREE.ConeGeometry(0.75, 2.4, 6), pistonMat);
        drill.rotation.x = Math.PI / 2;
        drill.position.set(dx, 0.2, 2.8);
        this.chassis.add(drill);
        this.bossSpinners.push(drill);
      }
      this.chassis.add(hull, lavaCoreGlow);
    } else if (this.stageKey === 'glacier') {
      // Stage 7：極地八足重裝冰原要塞 FROSTBITE CRAB
      const shell = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.5, 1.25, 8), armorMat);
      shell.castShadow = true;
      const iceTrim = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.12, 8, 8), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      iceTrim.rotation.x = Math.PI / 2;
      iceTrim.position.y = 0.65;
      // 八足機械裝甲蟹腳
      for (const side of [-1, 1]) {
        for (let l = 0; l < 4; l++) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.35, 0.42), darkMetal);
          leg.position.set(side * 3.6, -0.4, -1.6 + l * 1.1);
          leg.rotation.z = side * -0.45;
          this.chassis.add(leg);
        }
      }
      this.chassis.add(shell, iceTrim);
    } else {
      // Stage 8（最終關）：黑洞終極異星母體 ECLIPSE OMEGA（星際無畏艦＋旋轉紫色黑洞引力盤）
      this.chassis.position.y = 2.25;
      const dreadnoughtHull = new THREE.Mesh(
        createExtrudedShape([[0, 3.8], [2.4, 1.6], [4.5, -0.8], [3.0, -3.2], [-3.0, -3.2], [-4.5, -0.8], [-2.4, 1.6]], 1.2, 0.14),
        armorMat
      );
      dreadnoughtHull.castShadow = true;
      const accretionRing = new THREE.Mesh(
        new THREE.TorusGeometry(4.4, 0.16, 8, 32),
        new THREE.MeshBasicMaterial({ color: 0xc026d3, transparent: true, opacity: 0.85 })
      );
      accretionRing.rotation.x = Math.PI / 2;
      accretionRing.position.y = 0.35;
      this.bossSpinners.push(accretionRing);
      const wingBeam = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.12, 0.38), new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
      wingBeam.position.set(0, 0.45, -0.6);
      this.chassis.add(dreadnoughtHull, accretionRing, wingBeam);
    }

    // 主核心反應爐（防爆門＋可升起過載電漿核心＋雙層能量環）
    this.coreGroup = new THREE.Group();
    this.coreGroup.position.set(0, 1.25, 0.25);
    this.coreMat = new THREE.MeshStandardMaterial({
      color: this.stageKey === 'space' ? 0xc026d3 : 0x38bdf8,
      emissive: this.stageKey === 'space' ? 0xa21caf : 0x0ea5e9,
      emissiveIntensity: 0.85,
      roughness: 0.15,
      metalness: 0.4,
    });
    this.coreElevator = new THREE.Group();
    const coreOrb = new THREE.Mesh(new THREE.IcosahedronGeometry(1.12, 1), this.coreMat);
    this.coreRing = new THREE.Mesh(new THREE.TorusGeometry(1.34, 0.1, 8, 24), new THREE.MeshBasicMaterial({ color: 0x7dd3fc }));
    this.coreRing.rotation.x = Math.PI / 2;
    this.coreRing2 = new THREE.Mesh(new THREE.TorusGeometry(1.58, 0.08, 8, 24), new THREE.MeshBasicMaterial({ color: 0xff55aa }));
    this.coreRing2.visible = false;
    this.coreElevator.add(coreOrb, this.coreRing, this.coreRing2);

    this.coreShieldL = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.5, 2.4), darkMetal);
    this.coreShieldL.position.set(-0.65, 0.65, 0);
    this.coreShieldR = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.5, 2.4), darkMetal);
    this.coreShieldR.position.set(0.65, 0.65, 0);
    this.coreGroup.add(this.coreElevator, this.coreShieldL, this.coreShieldR);
    this.chassis.add(this.coreGroup);

    // 階段 2 變形伸出的隱藏副雷射砲
    this.hiddenCannons = new THREE.Group();
    for (const cx of [-1.5, 1.5]) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 2.0, 8), darkMetal);
      c.rotation.x = Math.PI / 2;
      c.position.set(cx, 0.5, 1.15);
      this.hiddenCannons.add(c);
    }
    this.hiddenCannons.position.z = -1.2;
    this.hiddenCannons.visible = false;
    this.chassis.add(this.hiddenCannons);

    // 左右損毀焦黑砲座殘骸
    const charredMat = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.95, metalness: 0.3 });
    this.leftHusk = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.05, 0.45, 8), charredMat);
    this.leftHusk.position.set(-3.4, 0.25, 0.5);
    this.leftHusk.visible = false;
    this.rightHusk = this.leftHusk.clone();
    this.rightHusk.position.x = 3.4;
    this.chassis.add(this.leftHusk, this.rightHusk);

    // 左右可破壞重砲台（依關卡微調外型）
    this.leftTurretGroup = this._buildHeavyTurret(accentMat, darkMetal);
    this.leftTurretGroup.position.set(-3.4, 0.5, 0.5);
    this.rightTurretGroup = this._buildHeavyTurret(accentMat, darkMetal);
    this.rightTurretGroup.position.set(3.4, 0.5, 0.5);
    this.chassis.add(this.leftTurretGroup, this.rightTurretGroup);
  }

  _buildHeavyTurret(accentMat, darkMat) {
    const g = new THREE.Group();
    // 斜角複合裝甲砲塔（取代方形積木）+ 側掛火箭莢艙 + 雙聯裝帶散熱套筒重砲管
    const housing = new THREE.Mesh(
      createExtrudedShape([[-0.72, 1.15], [-1.02, 0.15], [-0.88, -1.15], [0.88, -1.15], [1.02, 0.15], [0.72, 1.15]], 0.95, 0.1),
      accentMat
    );
    housing.castShadow = true;
    const sensor = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.24, 0.36),
      new THREE.MeshBasicMaterial({ color: this.stageKey === 'space' ? 0x22d3ee : 0xff2244 })
    );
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
        return '階段 1：核心閉鎖！優先摧毀左右砲台';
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
      this.x = Math.sin(this.age * 0.65) * 4.8;
      this._animateMotion(dt, 3.4, false);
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
      this.x = Math.sin(this.age * 1.12) * 5.2;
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

  _animateMotion(dt, speed, footstepShake) {
    this.walkCycle += dt * speed;
    const s = Math.sin(this.walkCycle);
    for (const sp of this.bossSpinners) {
      if (this.stageKey === 'volcano') sp.rotation.y += dt * 11;
      else if (this.stageKey === 'blackhole') sp.rotation.z += dt * 2.5;
      else sp.rotation.y += dt * 16; // 空中要塞渦輪／叢林雙旋翼高速旋轉
    }
    if (this.legL && this.legR) {
      this.legL.position.z = s * 0.9;
      this.legR.position.z = -s * 0.9;
      this.chassis.position.y = (this.phase === 2 ? 2.3 : 2.05) + Math.abs(Math.cos(this.walkCycle)) * 0.24;
      if (footstepShake && Math.sign(s) !== this.lastStepSign && Math.abs(s) > 0.2) {
        this.lastStepSign = Math.sign(s);
        this.fx.addShake(0.22);
      }
    } else if (this.stageKey === 'blackhole' || this.stageKey === 'skyfort' || this.stageKey === 'jungle') {
      this.chassis.position.y = 2.2 + Math.sin(this.walkCycle * 0.7) * 0.32;
    }
  }

  _updatePhase1Fire(dt, players, weaponSystem) {
    const target = players.find((p) => p.alive) || players[0];
    const bSpd = this.diff.bulletSpeedMult;
    const extra = this.diff.extraBullets;

    if (this.parts.left.alive) {
      this.leftFireTimer -= dt;
      if (this.leftFireTimer <= 0) {
        this.leftFireTimer = 1.6 * this.diff.fireRateMult;
        const base = target ? Math.atan2(target.x - this.parts.left.x, target.z - this.parts.left.z) : 0;
        const half = 2 + Math.floor(extra / 2);
        for (let i = -half; i <= half; i++) {
          const a = base + i * 0.21;
          weaponSystem.spawnEnemyBullet(this.parts.left.x, this.parts.left.z + 1.2, Math.sin(a) * 8.6 * bSpd, Math.cos(a) * 8.6 * bSpd, 0xff4455, 0.38);
        }
      }
    }

    if (this.parts.right.alive) {
      this.rightFireTimer -= dt;
      if (this.rightFireTimer <= 0) {
        this.rightFireTimer = 1.3 * this.diff.fireRateMult;
        const base = target ? Math.atan2(target.x - this.parts.right.x, target.z - this.parts.right.z) : 0;
        for (const spread of [-0.14, 0, 0.14]) {
          const a = base + spread;
          weaponSystem.spawnEnemyBullet(this.parts.right.x, this.parts.right.z + 1.2, Math.sin(a) * 11.2 * bSpd, Math.cos(a) * 11.2 * bSpd, 0xffaa22, 0.34);
        }
      }
    }

    this.coreFireTimer -= dt;
    if (this.coreFireTimer <= 0) {
      this.coreFireTimer = 2.4 * this.diff.fireRateMult;
      const count = 10 + extra * 2;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + this.age;
        weaponSystem.spawnEnemyBullet(this.parts.core.x, this.parts.core.z + 0.8, Math.sin(a) * 6.8 * bSpd, Math.cos(a) * 6.8 * bSpd, 0x38bdf8, 0.36);
      }
    }
  }

  _updatePhase2Fire(dt, players, weaponSystem) {
    const bSpd = this.diff.bulletSpeedMult;
    const arms = 4 + Math.min(2, this.diff.extraBullets);

    this.coreFireTimer -= dt;
    if (this.coreFireTimer <= 0) {
      this.coreFireTimer = 0.22 * this.diff.fireRateMult;
      this.spiralAngle += this.stageKey === 'space' ? 0.38 : 0.33;
      for (let arm = 0; arm < arms; arm++) {
        const a = this.spiralAngle + (arm * Math.PI * 2) / arms;
        weaponSystem.spawnEnemyBullet(this.parts.core.x, this.parts.core.z + 0.8, Math.sin(a) * 8.6 * bSpd, Math.cos(a) * 8.6 * bSpd, 0xff33aa, 0.36);
      }
    }

    this.rightFireTimer -= dt;
    if (this.rightFireTimer <= 0) {
      this.rightFireTimer = 1.35 * this.diff.fireRateMult;
      const target = players.find((p) => p.alive) || players[0];
      const base = target ? Math.atan2(target.x - this.x, target.z - this.z) : 0;
      for (const ox of [-1.5, 1.5]) {
        weaponSystem.spawnEnemyBullet(this.x + ox, this.z + 2.0, Math.sin(base) * 11.8 * bSpd, Math.cos(base) * 11.8 * bSpd, 0x38f2ff, 0.34);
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
      this.stageCfg.key === 'space' ? 0xd044ff : target.isGround ? 0xff8833 : 0xff5533,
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
      const count = ev.count || 2;
      for (let i = 0; i < count; i++) {
        this.enemies.push(new EnemyUnit(this.scene, 'tank', ev.x + i * 2.2, startZ - i * 3.4, sk, dc));
      }
    } else if (ev.type === 'turret_line') {
      const count = ev.count || 3;
      for (let i = 0; i < count; i++) {
        const px = ((i / Math.max(1, count - 1)) - 0.5) * 13.5;
        this.enemies.push(new EnemyUnit(this.scene, 'turret', px, startZ - (i % 2) * 2.5, sk, dc));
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
