/**
 * SkyThunder 2.5D — 1P 主機（3 架可選機型）與 2P 專屬前掠翼王牌機（FSW-47 翡翠金鷲）
 * 2P 採用完全獨立的前掠翼氣動造型與翡翠鈦金塗裝，不與 1P 三機重複，
 * 且 2P 智慧 AI 會隨作戰難度（新兵 / 標準 / 王牌煉獄）動態提升主動出擊能力。
 */

import * as THREE from 'three';
import { WORLD, PLAYER_CFG, FIGHTER_ROSTER, P2_EXCLUSIVE_FIGHTER, SUB_TYPES, WEAPON_CFG, PICKUP_CFG } from './config.js';
import { createPBRArmorMaps } from './sprites.js';

const fighterPBRCache = new Map();
function getFighterPBR(key, baseHex, accentHex) {
  if (!fighterPBRCache.has(key)) {
    fighterPBRCache.set(key, createPBRArmorMaps(baseHex, accentHex, false));
  }
  return fighterPBRCache.get(key);
}

function createExtrudedWing(points, depth = 0.08, bevel = 0.025) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], idx) => {
    if (idx === 0) shape.moveTo(x, y);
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

function createSleekNose(radius = 0.34, length = 1.25) {
  const pts = [
    new THREE.Vector2(0.0, length),
    new THREE.Vector2(radius * 0.35, length * 0.72),
    new THREE.Vector2(radius * 0.78, length * 0.35),
    new THREE.Vector2(radius, 0.0),
  ];
  const geo = new THREE.LatheGeometry(pts, 14);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function createAfterburnerNozzle(flameColorHex, scale = 1.0) {
  const group = new THREE.Group();
  const nozzleMat = new THREE.MeshStandardMaterial({ color: 0x2a313c, roughness: 0.3, metalness: 0.9 });
  const nozzle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18 * scale, 0.22 * scale, 0.42 * scale, 12),
    nozzleMat
  );
  nozzle.rotation.x = Math.PI / 2;
  group.add(nozzle);

  const outerGeo = new THREE.ConeGeometry(0.17 * scale, 0.95 * scale, 10);
  outerGeo.rotateX(Math.PI / 2);
  outerGeo.translate(0, 0, 0.65 * scale);
  const outerFlame = new THREE.Mesh(
    outerGeo,
    new THREE.MeshBasicMaterial({
      color: flameColorHex,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );

  const innerGeo = new THREE.ConeGeometry(0.09 * scale, 0.55 * scale, 8);
  innerGeo.rotateX(Math.PI / 2);
  innerGeo.translate(0, 0, 0.46 * scale);
  const innerFlame = new THREE.Mesh(
    innerGeo,
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );

  const flamePivot = new THREE.Group();
  flamePivot.add(outerFlame, innerFlame);
  group.add(flamePivot);
  return { group, flamePivot };
}

export class PlayerFighter {
  constructor(scene, id = '1p', isAI = false, fighterId = 'falcon') {
    this.scene = scene;
    this.id = id;
    this.isAI = isAI;
    this.enabled = id === '1p';
    this.fighterId = fighterId;
    this.spec = this._getSpec(fighterId);

    this.x = id === '1p' ? -2.2 : 2.8;
    this.z = 8.5;
    this.targetX = this.x;
    this.targetZ = this.z;
    this.vx = 0;

    this.alive = true;
    this.lives = PLAYER_CFG.START_LIVES;
    this.bombs = this.spec.startBombs;
    this.score = 0;

    this.weaponType = this.spec.defaultWeapon;
    this.weaponLevel = 1;
    this.subType = SUB_TYPES.NONE;
    this.subLevel = 0;

    this.mainCooldown = 0;
    this.subCooldown = 0;
    this.bombCooldown = 0;
    this.invulnTimer = PLAYER_CFG.INVULN_DURATION;
    this.respawnTimer = 0;

    this.flames = [];
    this.navStrobe = null;
    this.mesh = this._buildFighterMesh(this.fighterId);
    this.shadow = this._buildShadowMesh();
    this.scene.add(this.mesh);
    this.scene.add(this.shadow);

    this.setEnabled(this.enabled);
  }

  _getSpec(fighterId) {
    if (fighterId === P2_EXCLUSIVE_FIGHTER.id) return P2_EXCLUSIVE_FIGHTER;
    return FIGHTER_ROSTER.find((f) => f.id === fighterId) || FIGHTER_ROSTER[0];
  }

  setFighterModel(fighterId) {
    this.fighterId = fighterId;
    this.spec = this._getSpec(fighterId);
    if (this.mesh && this.mesh.parent) {
      this.scene.remove(this.mesh);
    }
    this.flames = [];
    this.navStrobe = null;
    this.mesh = this._buildFighterMesh(this.fighterId);
    this.mesh.position.set(this.x, WORLD.AIR_Y, this.z);
    this.mesh.visible = this.enabled && this.alive;
    this.scene.add(this.mesh);
  }

  _buildFighterMesh(fighterId) {
    const group = new THREE.Group();
    const spec = this._getSpec(fighterId);

    const hullMaps = getFighterPBR(
      `${fighterId}_hull`,
      fighterId === 'berkut_2p' ? '#dce3ec' : fighterId === 'valkyrie' ? '#64748b' : '#dce4ee',
      fighterId === 'berkut_2p' ? '#475569' : spec.primaryHex
    );
    const wingMaps = getFighterPBR(
      `${fighterId}_wing`,
      fighterId === 'berkut_2p' ? '#64748b' : spec.primaryHex,
      spec.accentHex
    );

    const hullMat = new THREE.MeshStandardMaterial({
      map: hullMaps.map,
      bumpMap: hullMaps.bumpMap,
      bumpScale: 0.035,
      roughnessMap: hullMaps.roughnessMap,
      roughness: 0.42,
      metalness: 0.68,
    });

    const wingMat = new THREE.MeshStandardMaterial({
      map: wingMaps.map,
      bumpMap: wingMaps.bumpMap,
      bumpScale: 0.035,
      roughnessMap: wingMaps.roughnessMap,
      roughness: 0.36,
      metalness: 0.62,
    });

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: fighterId === 'berkut_2p' ? 0x0c2438 : fighterId === 'falcon' ? 0x221a0a : fighterId === 'phantom' ? 0x082f49 : 0x2e1065,
      emissive: fighterId === 'berkut_2p' ? 0x38bdf8 : spec.accentHex,
      emissiveIntensity: fighterId === 'berkut_2p' ? 0.38 : 0.32,
      roughness: 0.06,
      metalness: 0.2,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      reflectivity: 1.0,
    });

    const darkIntakeMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.75 });
    const redNavMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
    const greenNavMat = new THREE.MeshBasicMaterial({ color: 0x22ff66 });
    const navGeo = new THREE.SphereGeometry(0.075, 8, 8);

    if (fighterId === 'falcon') {
      // 1P 機型 1：MK-II 烈焰隼（F-22/F-15 雙尾翼後掠空優戰機）
      const fuselage = new THREE.Mesh(
        createExtrudedWing([[0, -1.35], [0.42, -0.55], [0.48, 0.95], [0.34, 1.25], [-0.34, 1.25], [-0.48, 0.95], [-0.42, -0.55]], 0.32, 0.05),
        hullMat
      );
      fuselage.castShadow = true;
      const nose = new THREE.Mesh(createSleekNose(0.32, 0.92), wingMat);
      nose.position.set(0, 0.02, -1.25);
      const intakeGeo = new THREE.BoxGeometry(0.28, 0.24, 1.15);
      const inL = new THREE.Mesh(intakeGeo, darkIntakeMat);
      inL.position.set(-0.46, -0.02, -0.15);
      const inR = inL.clone();
      inR.position.x = 0.46;
      const mainWing = new THREE.Mesh(
        createExtrudedWing([[-0.4, -0.45], [-1.58, 0.32], [-1.54, 0.68], [-0.42, 0.56], [0.42, 0.56], [1.54, 0.68], [1.58, 0.32], [0.4, -0.45]], 0.075, 0.02),
        wingMat
      );
      mainWing.position.y = -0.02;
      mainWing.castShadow = true;
      const hTail = new THREE.Mesh(
        createExtrudedWing([[-0.35, 0.72], [-0.95, 1.08], [-0.88, 1.28], [-0.32, 1.18], [0.32, 1.18], [0.88, 1.28], [0.95, 1.08], [0.35, 0.72]], 0.055, 0.015),
        hullMat
      );
      hTail.position.y = -0.02;
      const vFinGeo = new THREE.BoxGeometry(0.07, 0.58, 0.68);
      const vFinL = new THREE.Mesh(vFinGeo, wingMat);
      vFinL.position.set(-0.42, 0.32, 0.88);
      vFinL.rotation.z = 0.28;
      const vFinR = new THREE.Mesh(vFinGeo, wingMat);
      vFinR.position.set(0.42, 0.32, 0.88);
      vFinR.rotation.z = -0.28;
      const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), glassMat);
      canopy.scale.set(0.95, 0.78, 2.35);
      canopy.position.set(0, 0.22, -0.45);
      group.add(fuselage, nose, inL, inR, mainWing, hTail, vFinL, vFinR, canopy);

      for (const fx of [-0.22, 0.22]) {
        const nb = createAfterburnerNozzle(0xff8c1a, 0.95);
        nb.group.position.set(fx, -0.02, 1.28);
        group.add(nb.group);
        this.flames.push(nb.flamePivot);
      }
      const navL = new THREE.Mesh(navGeo, redNavMat);
      navL.position.set(-1.58, 0.02, 0.45);
      const navR = new THREE.Mesh(navGeo, greenNavMat);
      navR.position.set(1.58, 0.02, 0.45);
      group.add(navL, navR);
    } else if (fighterId === 'phantom') {
      // 1P 機型 2：VX-9 蒼穹影（前鴨翼＋後掠三角翼單引擎匿蹤截擊機）
      const fuselage = new THREE.Mesh(
        createExtrudedWing([[0, -1.6], [0.36, -0.7], [0.42, 1.05], [0.24, 1.35], [-0.24, 1.35], [-0.42, 1.05], [-0.36, -0.7]], 0.28, 0.045),
        hullMat
      );
      fuselage.castShadow = true;
      const nose = new THREE.Mesh(createSleekNose(0.27, 1.15), hullMat);
      nose.position.set(0, 0.02, -1.52);
      const canard = new THREE.Mesh(
        createExtrudedWing([[-0.25, -1.05], [-0.85, -0.68], [-0.78, -0.45], [-0.25, -0.62], [0.25, -0.62], [0.78, -0.45], [0.85, -0.68], [0.25, -1.05]], 0.055, 0.015),
        wingMat
      );
      canard.position.y = 0.02;
      const deltaWing = new THREE.Mesh(
        createExtrudedWing([[-0.3, -0.5], [-1.72, 0.85], [-1.45, 1.06], [-0.32, 0.86], [0.32, 0.86], [1.45, 1.06], [1.72, 0.85], [0.3, -0.5]], 0.07, 0.02),
        wingMat
      );
      deltaWing.position.y = -0.02;
      deltaWing.castShadow = true;
      const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.68, 0.92), wingMat);
      vFin.position.set(0, 0.36, 0.92);
      const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), glassMat);
      canopy.scale.set(0.88, 0.72, 2.65);
      canopy.position.set(0, 0.2, -0.62);
      group.add(fuselage, nose, canard, deltaWing, vFin, canopy);

      const nb = createAfterburnerNozzle(0x2ef0ff, 1.25);
      nb.group.position.set(0, -0.02, 1.38);
      group.add(nb.group);
      this.flames.push(nb.flamePivot);

      const navL = new THREE.Mesh(navGeo, redNavMat);
      navL.position.set(-1.7, 0.02, 0.9);
      const navR = new THREE.Mesh(navGeo, greenNavMat);
      navR.position.set(1.7, 0.02, 0.9);
      group.add(navL, navR);
    } else if (fighterId === 'berkut_2p') {
      // 2P 專屬高美感王牌戰機：YF-24 銀翼蒼鷹（F-14 + YF-23 融合流線美學）
      // 消光槍鐵銀白雙色塗裝 + 低視度戰術金線 + 翼身融合 LERX + 翼下空對空飛彈掛載 + 蝴蝶雙尾翼
      const goldMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.28, metalness: 0.82 });
      const missileMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3, metalness: 0.4 });

      // 流線翼身融合機身（LERX 邊條平滑過渡）
      const fuselage = new THREE.Mesh(
        createExtrudedWing(
          [[0, -1.68], [0.28, -0.95], [0.54, -0.25], [0.56, 0.92], [0.36, 1.32], [-0.36, 1.32], [-0.56, 0.92], [-0.54, -0.25], [-0.28, -0.95]],
          0.26,
          0.045
        ),
        hullMat
      );
      fuselage.castShadow = true;

      // 銳利修長雷達鼻錐
      const nose = new THREE.Mesh(createSleekNose(0.24, 1.15), darkIntakeMat);
      nose.position.set(0, 0.02, -1.6);

      // 優雅大展弦比刀鋒後掠主翼
      const bladeWing = new THREE.Mesh(
        createExtrudedWing(
          [
            [-0.45, -0.32], [-1.82, 0.48], [-1.72, 0.72], [-0.48, 0.42],
            [0.48, 0.42], [1.72, 0.72], [1.82, 0.48], [0.45, -0.32],
          ],
          0.065,
          0.018
        ),
        wingMat
      );
      bladeWing.position.y = -0.02;
      bladeWing.castShadow = true;

      // 機翼前緣低視度金色戰術飾條
      const goldTrimL = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.03, 0.09), goldMat);
      goldTrimL.position.set(-1.08, 0.04, 0.14);
      goldTrimL.rotation.y = 0.52;
      const goldTrimR = goldTrimL.clone();
      goldTrimR.position.x = 1.08;
      goldTrimR.rotation.y = -0.52;

      // 翼下真實 AIM-120 空對空飛彈掛載（左右各一枚）
      const mGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.85, 8);
      mGeo.rotateX(Math.PI / 2);
      const mL = new THREE.Mesh(mGeo, missileMat);
      mL.position.set(-1.05, -0.1, 0.25);
      const mR = mL.clone();
      mR.position.x = 1.05;

      // YF-23 招牌蝴蝶外傾雙尾翼（V-Tail）
      const vTailGeo = createExtrudedWing([[0, 0], [0.68, 0.48], [0.58, 0.78], [0, 0.52]], 0.05, 0.012);
      const vTailL = new THREE.Mesh(vTailGeo, hullMat);
      vTailL.position.set(-0.34, 0.08, 0.78);
      vTailL.scale.x = -1;
      vTailL.rotation.z = -0.62;
      const vTailR = new THREE.Mesh(vTailGeo, hullMat);
      vTailR.position.set(0.34, 0.08, 0.78);
      vTailR.rotation.z = 0.62;

      // 冰藍高反光流線水滴玻璃座艙罩
      const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), glassMat);
      canopy.scale.set(0.88, 0.72, 2.55);
      canopy.position.set(0, 0.2, -0.68);

      group.add(fuselage, nose, bladeWing, goldTrimL, goldTrimR, mL, mR, vTailL, vTailR, canopy);

      // 雙白金亮藍加力燃燒噴嘴
      for (const fx of [-0.26, 0.26]) {
        const nb = createAfterburnerNozzle(0x60a5fa, 0.95);
        nb.group.position.set(fx, -0.02, 1.36);
        group.add(nb.group);
        this.flames.push(nb.flamePivot);
      }

      const navL = new THREE.Mesh(navGeo, redNavMat);
      navL.position.set(-1.8, 0.02, 0.58);
      const navR = new THREE.Mesh(navGeo, greenNavMat);
      navR.position.set(1.8, 0.02, 0.58);
      group.add(navL, navR);
    } else {
      // 1P 機型 3：PX-0 紫電翼（雙體機身匿蹤重裝電漿戰機）
      const boomGeo = createExtrudedWing([[0, -1.15], [0.24, -0.6], [0.26, 1.15], [-0.26, 1.15], [-0.24, -0.6]], 0.3, 0.04);
      const boomL = new THREE.Mesh(boomGeo, hullMat);
      boomL.position.set(-0.76, 0, 0);
      boomL.castShadow = true;
      const boomR = new THREE.Mesh(boomGeo, hullMat);
      boomR.position.set(0.76, 0, 0);
      boomR.castShadow = true;
      const noseL = new THREE.Mesh(createSleekNose(0.22, 0.78), wingMat);
      noseL.position.set(-0.76, 0.02, -1.1);
      const noseR = new THREE.Mesh(createSleekNose(0.22, 0.78), wingMat);
      noseR.position.set(0.76, 0.02, -1.1);
      const stealthWing = new THREE.Mesh(
        createExtrudedWing([[-0.75, -0.35], [-1.75, 0.25], [-1.62, 0.75], [-0.72, 0.65], [0.72, 0.65], [1.62, 0.75], [1.75, 0.25], [0.75, -0.35]], 0.08, 0.02),
        wingMat
      );
      stealthWing.castShadow = true;
      const conduit = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.05, 0.14), new THREE.MeshBasicMaterial({ color: 0xe879f9 }));
      conduit.position.set(0, 0.08, 0.35);
      const centerPod = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, 0.34, 14), darkIntakeMat);
      centerPod.position.set(0, 0.08, 0.08);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 12), glassMat);
      dome.scale.set(1.0, 0.75, 1.35);
      dome.position.set(0, 0.24, 0.02);
      group.add(boomL, boomR, noseL, noseR, stealthWing, conduit, centerPod, dome);

      for (const fx of [-0.76, 0.76]) {
        const nb = createAfterburnerNozzle(0xd946ef, 1.05);
        nb.group.position.set(fx, -0.02, 1.2);
        group.add(nb.group);
        this.flames.push(nb.flamePivot);
      }
      const navL = new THREE.Mesh(navGeo, redNavMat);
      navL.position.set(-1.72, 0.02, 0.45);
      const navR = new THREE.Mesh(navGeo, greenNavMat);
      navR.position.set(1.72, 0.02, 0.45);
      group.add(navL, navR);
    }

    this.navStrobe = new THREE.Mesh(new THREE.SphereGeometry(0.065, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    this.navStrobe.position.set(0, 0.35, 1.15);
    group.add(this.navStrobe);

    const coreGeo = new THREE.SphereGeometry(PLAYER_CFG.HITBOX_RADIUS * 0.72, 10, 10);
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.hitboxCore = new THREE.Mesh(coreGeo, coreMat);
    this.hitboxCore.position.set(0, 0.48, 0.08);

    const haloGeo = new THREE.RingGeometry(PLAYER_CFG.HITBOX_RADIUS * 0.85, PLAYER_CFG.HITBOX_RADIUS * 1.35, 18);
    haloGeo.rotateX(-Math.PI / 2);
    const haloMat = new THREE.MeshBasicMaterial({
      color: this.id === '1p' ? 0xffdd55 : 0x34d399,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    this.hitboxHalo = new THREE.Mesh(haloGeo, haloMat);
    this.hitboxHalo.position.set(0, 0.47, 0.08);
    group.add(this.hitboxCore, this.hitboxHalo);

    // 整體縮放至精巧靈活的街機空戰比例，拉開彈幕閃避空間
    group.scale.setScalar(PLAYER_CFG.MODEL_SCALE || 0.62);
    return group;
  }

  async loadExternalGLB(url, scale = 1.0) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);
    const model = gltf.scene;
    model.scale.setScalar(scale);
    model.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    if (this.mesh && this.mesh.parent) this.scene.remove(this.mesh);
    const wrapper = new THREE.Group();
    wrapper.add(model, this.hitboxCore, this.hitboxHalo);
    this.mesh = wrapper;
    this.mesh.position.set(this.x, WORLD.AIR_Y, this.z);
    this.scene.add(this.mesh);
  }

  _buildShadowMesh() {
    const geo = new THREE.CircleGeometry(0.82, 14);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false });
    const shadow = new THREE.Mesh(geo, mat);
    shadow.position.y = WORLD.GROUND_Y + 0.06;
    return shadow;
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) {
      this.alive = false;
      this.mesh.visible = false;
      this.shadow.visible = false;
    } else if (this.lives > 0) {
      this.alive = true;
      this.invulnTimer = Math.max(this.invulnTimer, 1.8);
      this.mesh.visible = true;
      this.shadow.visible = true;
    }
  }

  reset(enabled = true, fighterId = null) {
    if (fighterId && fighterId !== this.fighterId) {
      this.setFighterModel(fighterId);
    }
    this.enabled = enabled;
    this.x = this.id === '1p' ? (enabled ? -1.8 : 0) : 2.6;
    this.z = 8.6;
    this.targetX = this.x;
    this.targetZ = this.z;
    this.vx = 0;

    this.lives = PLAYER_CFG.START_LIVES;
    this.bombs = this.spec.startBombs;
    this.score = 0;

    this.weaponType = this.spec.defaultWeapon;
    this.weaponLevel = 1;
    this.subType = SUB_TYPES.NONE;
    this.subLevel = 0;

    this.mainCooldown = 0;
    this.subCooldown = 0;
    this.bombCooldown = 0;
    this.invulnTimer = PLAYER_CFG.INVULN_DURATION;
    this.respawnTimer = 0;
    this.alive = enabled;

    this.mesh.visible = enabled;
    this.shadow.visible = enabled;
    this.mesh.position.set(this.x, WORLD.AIR_Y, this.z);
    this.shadow.position.set(this.x + 0.35, WORLD.GROUND_Y + 0.06, this.z + 0.45);
  }

  applyPickup(pickup) {
    if (pickup.kind === 'P') {
      if (this.weaponType === pickup.colorType) {
        this.weaponLevel = Math.min(WEAPON_CFG.MAX_MAIN_LEVEL, this.weaponLevel + 1);
      } else {
        this.weaponType = pickup.colorType;
      }
      this.score += PICKUP_CFG.POWERUP_SCORE;
    } else if (pickup.kind === 'M') {
      if (this.subType === SUB_TYPES.MISSILE) {
        this.subLevel = Math.min(WEAPON_CFG.MAX_SUB_LEVEL, this.subLevel + 1);
      } else {
        this.subType = SUB_TYPES.MISSILE;
        this.subLevel = Math.max(1, this.subLevel);
      }
      this.score += PICKUP_CFG.POWERUP_SCORE;
    } else if (pickup.kind === 'H') {
      if (this.subType === SUB_TYPES.HOMING) {
        this.subLevel = Math.min(WEAPON_CFG.MAX_SUB_LEVEL, this.subLevel + 1);
      } else {
        this.subType = SUB_TYPES.HOMING;
        this.subLevel = Math.max(1, this.subLevel);
      }
      this.score += PICKUP_CFG.POWERUP_SCORE;
    } else if (pickup.kind === 'B') {
      this.bombs = Math.min(PLAYER_CFG.MAX_BOMBS, this.bombs + 1);
      this.score += PICKUP_CFG.POWERUP_SCORE;
    } else if (pickup.kind === 'MEDAL') {
      this.score += PICKUP_CFG.MEDAL_SCORE;
    }
  }

  onHit(fx, audio) {
    if (!this.alive || this.invulnTimer > 0) return false;
    this.alive = false;
    this.lives -= 1;
    this.weaponLevel = Math.max(1, this.weaponLevel - 1);
    this.mesh.visible = false;
    this.shadow.visible = false;

    fx.spawnExplosion(this.x, WORLD.AIR_Y, this.z, this.id === '1p' ? 0xff4757 : 0x10b981, 1.9, 24);
    fx.addShake(0.85);
    audio.playExplosion('large');

    if (this.lives > 0) {
      this.respawnTimer = PLAYER_CFG.RESPAWN_DELAY;
    }
    return true;
  }

  update(dt, elapsed) {
    if (!this.enabled) return;
    if (this.bombCooldown > 0) this.bombCooldown -= dt;

    if (!this.alive) {
      if (this.lives > 0) {
        this.respawnTimer -= dt;
        if (this.respawnTimer <= 0) {
          this.alive = true;
          this.x = this.id === '1p' ? -1.5 : 2.2;
          this.z = WORLD.MAX_Z - 1.5;
          this.targetX = this.x;
          this.targetZ = 8.5;
          this.invulnTimer = PLAYER_CFG.INVULN_DURATION;
          this.bombs = Math.max(this.bombs, 2);
          this.mesh.visible = true;
          this.shadow.visible = true;
        }
      }
      return;
    }

    this.targetX = Math.max(WORLD.MIN_X + 0.9, Math.min(WORLD.MAX_X - 0.9, this.targetX));
    this.targetZ = Math.max(WORLD.MIN_Z + 1.5, Math.min(WORLD.MAX_Z - 0.8, this.targetZ));

    const prevX = this.x;
    const lerpRate = PLAYER_CFG.TOUCH_LERP * (this.spec.speedMult || 1.0);
    const lerpAlpha = 1 - Math.exp(-lerpRate * dt);
    this.x += (this.targetX - this.x) * lerpAlpha;
    this.z += (this.targetZ - this.z) * lerpAlpha;
    this.vx = (this.x - prevX) / Math.max(dt, 0.001);

    const targetRoll = Math.max(-0.55, Math.min(0.55, -this.vx * 0.032));
    this.mesh.rotation.z += (targetRoll - this.mesh.rotation.z) * Math.min(1, dt * 14);
    this.mesh.position.set(this.x, WORLD.AIR_Y, this.z);
    this.shadow.position.set(this.x + 0.45, WORLD.GROUND_Y + 0.06, this.z + 0.55);

    const flicker = 0.85 + Math.sin(elapsed * 52 + (this.id === '1p' ? 0 : 2)) * 0.25;
    for (const fl of this.flames) fl.scale.z = flicker;
    if (this.navStrobe) this.navStrobe.visible = Math.floor(elapsed * 4) % 4 === 0;

    if (this.invulnTimer > 0) {
      this.invulnTimer -= dt;
      this.mesh.visible = Math.floor(this.invulnTimer * 18) % 2 === 0;
    } else {
      this.mesh.visible = true;
    }
  }

  /**
   * 2P 智慧友軍 AI：依據關卡難度動態提升主動出擊能力、閃避靈敏度、撿道具範圍與危機炸彈支援
   */
  updateAI(dt, p1, enemyBullets, pickups, targets, weaponSystem, aiProfile = null) {
    if (!this.enabled || !this.alive) return;

    const prof = aiProfile || {
      moveMult: 1.15,
      aggroZ: 7.0,
      dodgeRadius: 4.8,
      pickupRange: 14.0,
      fireBoost: 1.15,
      bombThreshold: 4,
    };

    if (prof.fireBoost > 1.0) {
      this.mainCooldown -= dt * (prof.fireBoost - 1.0);
      this.subCooldown -= dt * (prof.fireBoost - 1.0);
    }

    let dodgeX = 0;
    let dodgeZ = 0;
    let dangerCount = 0;
    const dodgeR = prof.dodgeRadius;

    for (const b of enemyBullets) {
      if (!b.active) continue;
      const fx = b.x + b.vx * 0.18;
      const fz = b.z + b.vz * 0.18;
      const dx = this.x - fx;
      const dz = this.z - fz;
      const dist = Math.hypot(dx, dz);

      if (dist < dodgeR) {
        const weight = Math.pow((dodgeR - dist) / dodgeR, 2) * 20;
        dodgeX += (dx / (dist + 0.05)) * weight;
        dodgeZ += (dz / (dist + 0.05)) * weight;
        if (dist < 2.75) dangerCount++;
      }
    }

    if (this.x < WORLD.MIN_X + 2.2) dodgeX += 6.5;
    if (this.x > WORLD.MAX_X - 2.2) dodgeX -= 6.5;
    if (this.z > WORLD.MAX_Z - 2.0) dodgeZ -= 6.5;
    if (this.z < 1.2) dodgeZ += 5.5;

    if (dangerCount >= prof.bombThreshold && this.invulnTimer <= 0 && this.bombs > 0 && this.bombCooldown <= 0) {
      weaponSystem.launchBomb(this);
    }

    let desiredX = p1.alive ? Math.min(WORLD.MAX_X - 1.5, p1.x + 3.2) : 0;
    let desiredZ = p1.alive ? Math.min(WORLD.MAX_Z - 1.5, p1.z + 0.3) : 8.2;

    let bestPickup = null;
    let bestPickupDist = prof.pickupRange;
    for (const pk of pickups) {
      if (!pk.active) continue;
      if (pk.z < -8 || pk.z > WORLD.MAX_Z - 1.2) continue;
      const d = Math.hypot(pk.x - this.x, pk.z - this.z);
      if (d < bestPickupDist) {
        bestPickupDist = d;
        bestPickup = pk;
      }
    }

    if (bestPickup && dangerCount <= 1) {
      desiredX = bestPickup.x;
      desiredZ = bestPickup.z;
    } else if (targets.length > 0 && dangerCount <= 1) {
      let bestTarget = null;
      let highestPriority = -Infinity;
      for (const t of targets) {
        if (!t.alive || t.z > this.z - 1.5) continue;
        let prio = t.maxHp * 0.05 - Math.abs(t.x - this.x) * 1.8;
        if (t.isBossPart) {
          prio += t.partName === 'core' ? 35 : 75;
        }
        if (prio > highestPriority) {
          highestPriority = prio;
          bestTarget = t;
        }
      }
      if (bestTarget) {
        desiredX = bestTarget.x;
        desiredZ = Math.max(prof.aggroZ - 1.5, Math.min(10.5, bestTarget.z + prof.aggroZ + 3.2));
      }
    }

    const moveSpeed = 14.2 * (this.spec.speedMult || 1.0) * prof.moveMult;
    const toX = desiredX - this.x;
    const toZ = desiredZ - this.z;
    const toLen = Math.hypot(toX, toZ) || 1;
    const seekScale = Math.min(1, toLen / 2.0);

    const dirX = (toX / toLen) * seekScale * 8.2 + dodgeX;
    const dirZ = (toZ / toLen) * seekScale * 8.2 + dodgeZ;
    const dirLen = Math.hypot(dirX, dirZ);

    if (dirLen > 0.22) {
      const step = Math.min(moveSpeed * dt, dirLen * dt * 1.7);
      this.targetX = this.x + (dirX / dirLen) * step;
      this.targetZ = this.z + (dirZ / dirLen) * step;
    }
  }
}
