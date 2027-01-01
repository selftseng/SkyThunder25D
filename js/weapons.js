/**
 * SkyThunder 2.5D — 真實光學武器系統（曳光彈、離子雷射、分支電漿、3D 飛彈、等離子敵彈）
 * 全面棄用單調方塊子彈，改用 Canvas 2D 高斯光學貼圖 + Additive Blending + 星芒槍口火光 + 柔煙尾跡。
 */

import * as THREE from 'three';
import { WORLD, WEAPON_TYPES, SUB_TYPES, WEAPON_CFG, PICKUP_CFG, PLAYER_CFG } from './config.js?v=20270101';
import {
  createPickupSpriteTexture,
  createTracerTexture,
  createLaserBeamTexture,
  createEnemyOrbTexture,
  createMuzzleFlashTexture,
} from './sprites.js?v=20270101';

const PLASMA_SEGMENTS = 22;

/**
 * 動態彎曲電漿光束（三層：紫紅電暈 + 純白高壓核心 + 雙高壓閃電弧線 + 星芒電漿吸附光暈）
 */
class PlasmaBeam {
  constructor(scene, flashTex) {
    this.outerGeo = this._createRibbonGeometry();
    this.innerGeo = this._createRibbonGeometry();

    this.outerMat = new THREE.MeshBasicMaterial({
      color: 0xc038ff,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.innerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.outerMesh = new THREE.Mesh(this.outerGeo, this.outerMat);
    this.innerMesh = new THREE.Mesh(this.innerGeo, this.innerMat);
    this.outerMesh.visible = false;
    this.innerMesh.visible = false;
    this.outerMesh.frustumCulled = false;
    this.innerMesh.frustumCulled = false;

    this.arcGeo = new THREE.BufferGeometry();
    this.arcPositions = new Float32Array((PLASMA_SEGMENTS + 1) * 3);
    this.arcGeo.setAttribute('position', new THREE.BufferAttribute(this.arcPositions, 3));
    this.arcLine = new THREE.Line(
      this.arcGeo,
      new THREE.LineBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.98,
        blending: THREE.AdditiveBlending,
      })
    );
    this.arcLine.visible = false;
    this.arcLine.frustumCulled = false;

    // 第二條反向高壓青藍電流弧線（強化真實高壓電擊感！）
    this.arcGeo2 = new THREE.BufferGeometry();
    this.arcPositions2 = new Float32Array((PLASMA_SEGMENTS + 1) * 3);
    this.arcGeo2.setAttribute('position', new THREE.BufferAttribute(this.arcPositions2, 3));
    this.arcLine2 = new THREE.Line(
      this.arcGeo2,
      new THREE.LineBasicMaterial({
        color: 0x38f2ff,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
      })
    );
    this.arcLine2.visible = false;
    this.arcLine2.frustumCulled = false;

    // 末端星芒電漿吸附光暈精靈
    this.impactSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: flashTex,
        color: 0xe879f9,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.impactSprite.scale.set(2.4, 2.4, 1);
    this.impactSprite.visible = false;

    scene.add(this.outerMesh, this.innerMesh, this.arcLine, this.arcLine2, this.impactSprite);
  }

  _createRibbonGeometry() {
    const geo = new THREE.BufferGeometry();
    const vertCount = (PLASMA_SEGMENTS + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const indices = [];
    for (let i = 0; i < PLASMA_SEGMENTS; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    return geo;
  }

  hide() {
    this.outerMesh.visible = false;
    this.innerMesh.visible = false;
    this.arcLine.visible = false;
    this.arcLine2.visible = false;
    this.impactSprite.visible = false;
  }

  updateBeam(sx, sz, cx, cz, ex, ez, width, time, phaseOffset = 0, isLocked = false) {
    this.outerMesh.visible = true;
    this.innerMesh.visible = true;
    this.arcLine.visible = true;
    this.arcLine2.visible = true;

    const y = WORLD.AIR_Y + 0.08;
    // 收細主電漿絲帶＋強烈雙條高壓電弧，呈現真實高壓電流劈啪放電感
    this._writeRibbon(this.outerGeo, sx, sz, cx, cz, ex, ez, width * 0.78, y, time, phaseOffset, 0.24);
    this._writeRibbon(this.innerGeo, sx, sz, cx, cz, ex, ez, width * 0.26, y + 0.05, time, phaseOffset + 1.7, 0.14);
    this._writeArcLine(this.arcPositions, this.arcGeo, sx, sz, cx, cz, ex, ez, y + 0.1, time, phaseOffset, 0.78);
    this._writeArcLine(this.arcPositions2, this.arcGeo2, sx, sz, cx, cz, ex, ez, y + 0.12, time, phaseOffset + 3.14, -0.92);

    if (isLocked) {
      this.impactSprite.visible = true;
      this.impactSprite.position.set(ex, y + 0.14, ez);
      const pulse = 1.85 + Math.sin(time * 62 + phaseOffset) * 0.75;
      this.impactSprite.scale.set(pulse, pulse, 1);
    } else {
      this.impactSprite.visible = false;
    }
  }

  _writeArcLine(arr, geo, sx, sz, cx, cz, ex, ez, y, time, phase, amp) {
    // 使用離散時間跳動（30Hz 階梯感），模擬真實高壓電弧瞬間折線擊穿感
    const snapT = Math.floor(time * 32) * 0.37;
    for (let i = 0; i <= PLASMA_SEGMENTS; i++) {
      const t = i / PLASMA_SEGMENTS;
      const inv = 1 - t;
      let px = inv * inv * sx + 2 * inv * t * cx + t * t * ex;
      let pz = inv * inv * sz + 2 * inv * t * cz + t * t * ez;
      const env = Math.sin(t * Math.PI);
      const spike = Math.sin(i * 2.7 + snapT * 11 + phase) * 0.6 + Math.cos(i * 4.3 - snapT * 17 + phase) * 0.4;
      arr[i * 3] = px + spike * amp * env;
      arr[i * 3 + 1] = y + Math.sin(i * 3.1 + snapT * 13) * 0.14 * env;
      arr[i * 3 + 2] = pz;
    }
    geo.attributes.position.needsUpdate = true;
  }

  _writeRibbon(geo, sx, sz, cx, cz, ex, ez, halfWidth, y, time, phase, jitterAmp) {
    const pos = geo.attributes.position.array;
    let prevX = sx;
    let prevZ = sz;

    for (let i = 0; i <= PLASMA_SEGMENTS; i++) {
      const t = i / PLASMA_SEGMENTS;
      const inv = 1 - t;
      let px = inv * inv * sx + 2 * inv * t * cx + t * t * ex;
      let pz = inv * inv * sz + 2 * inv * t * cz + t * t * ez;

      const env = Math.sin(t * Math.PI);
      const wave = Math.sin(t * 20 - time * 38 + phase) * jitterAmp * env;
      const wave2 = Math.cos(t * 31 + time * 52 + phase) * (jitterAmp * 0.45) * env;
      px += wave + wave2;

      let dx = px - prevX;
      let dz = pz - prevZ;
      if (i === 0) {
        dx = cx - sx;
        dz = cz - sz;
      }
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;

      const taper = 0.65 + 0.55 * env;
      const hw = halfWidth * taper;

      const idx = i * 6;
      pos[idx] = px + nx * hw;
      pos[idx + 1] = y;
      pos[idx + 2] = pz + nz * hw;

      pos[idx + 3] = px - nx * hw;
      pos[idx + 4] = y;
      pos[idx + 5] = pz - nz * hw;

      prevX = px;
      prevZ = pz;
    }
    geo.attributes.position.needsUpdate = true;
  }
}

export class WeaponSystem {
  constructor(scene, audio, fx) {
    this.scene = scene;
    this.audio = audio;
    this.fx = fx;
    this.elapsed = 0;

    this.tracerTex = createTracerTexture();
    this.laserTex = createLaserBeamTexture();
    this.enemyOrbTex = createEnemyOrbTexture();
    this.flashTex = createMuzzleFlashTexture();

    this.playerBullets = [];
    this.enemyBullets = [];
    this.pickups = [];
    this.activeBombs = [];

    this.plasmaPools = {
      '1p': [new PlasmaBeam(scene, this.flashTex), new PlasmaBeam(scene, this.flashTex), new PlasmaBeam(scene, this.flashTex)],
      '2p': [new PlasmaBeam(scene, this.flashTex), new PlasmaBeam(scene, this.flashTex), new PlasmaBeam(scene, this.flashTex)],
    };

    this._initPools();
  }

  _initPools() {
    // 玩家武器物件池（180 個：同時內建「光學能量平面」與「真實流線 3D 飛彈」兩種高質感形態）
    const beamPlaneGeo = new THREE.PlaneGeometry(1.0, 1.0);
    beamPlaneGeo.rotateX(-Math.PI / 2);

    const missileBodyGeo = new THREE.CylinderGeometry(0.11, 0.12, 1.0, 8);
    missileBodyGeo.rotateX(Math.PI / 2);
    const missileHeadGeo = new THREE.ConeGeometry(0.12, 0.36, 8);
    missileHeadGeo.rotateX(-Math.PI / 2);
    const finGeo = new THREE.BoxGeometry(0.36, 0.03, 0.25);

    const missileBodyMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.3, metalness: 0.75 });
    const missileHeadMat = new THREE.MeshStandardMaterial({ color: 0xe63946, roughness: 0.35, metalness: 0.4 });
    const missileFinMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.6 });

    for (let i = 0; i < 180; i++) {
      const root = new THREE.Group();

      // 形態 A：光學發光平面（用於曳光彈 / 離子穿透雷射）
      const beamMat = new THREE.MeshBasicMaterial({
        map: this.tracerTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const beamMesh = new THREE.Mesh(beamPlaneGeo, beamMat);

      // 形態 B：真實 3D 流線飛彈（彈體 + 紅彈頭 + 十字尾翼 + 噴射火光）
      const missileGroup = new THREE.Group();
      const mBody = new THREE.Mesh(missileBodyGeo, missileBodyMat);
      const mHead = new THREE.Mesh(missileHeadGeo, missileHeadMat);
      mHead.position.z = -0.68;
      const mFinH = new THREE.Mesh(finGeo, missileFinMat);
      mFinH.position.z = 0.38;
      const mGlow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.flashTex,
          color: 0xffaa33,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      mGlow.scale.set(0.75, 0.75, 1);
      mGlow.position.z = 0.62;
      missileGroup.add(mBody, mHead, mFinH, mGlow);
      missileGroup.visible = false;

      root.add(beamMesh, missileGroup);
      root.visible = false;
      this.scene.add(root);

      this.playerBullets.push({
        active: false,
        kind: 'red',
        owner: null,
        x: 0,
        z: 0,
        vx: 0,
        vz: 0,
        damage: 10,
        radius: 0.45,
        pierce: false,
        hitIds: new Set(),
        life: 0,
        smokeTimer: 0,
        mesh: root,
        beamMesh,
        beamMat,
        missileGroup,
        mGlow,
      });
    }

    // 敵彈物件池（260 顆：深色高對比外暈＋高飽和能量環＋熾白核心，在任何戰場背景都一眼清晰）
    for (let i = 0; i < 260; i++) {
      // 底層深色對比背襯（防止敵彈在亮色地形上融化消失）
      const rimMat = new THREE.SpriteMaterial({
        map: this.enemyOrbTex,
        color: 0x1a0414,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      });
      const outer = new THREE.Sprite(rimMat);

      const mat = new THREE.SpriteMaterial({
        map: this.enemyOrbTex,
        color: 0xff3b7f,
        transparent: true,
        opacity: 1.0,
        depthWrite: false,
      });
      const glow = new THREE.Sprite(mat);
      glow.scale.set(0.86, 0.86, 1);

      const core = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.enemyOrbTex,
          color: 0xffffff,
          transparent: true,
          opacity: 1.0,
          depthWrite: false,
        })
      );
      core.scale.set(0.46, 0.46, 1);
      outer.add(glow, core);
      outer.visible = false;
      this.scene.add(outer);

      this.enemyBullets.push({
        active: false,
        x: 0,
        z: 0,
        vx: 0,
        vz: 0,
        radius: 0.28,
        mesh: outer,
        mat,
      });
    }

    // 道具精靈池（對應火神砲／直線雷射／紫電漿／飛彈／追蹤彈／浮雕炸彈圖示）
    this.pickupTextures = {
      P_red: createPickupSpriteTexture('P_red', '#ff3b4e'),
      P_blue: createPickupSpriteTexture('P_blue', '#26d9ff'),
      P_purple: createPickupSpriteTexture('P_purple', '#c44dff'),
      M: createPickupSpriteTexture('M', '#ffc93c'),
      H: createPickupSpriteTexture('H', '#3dff99'),
      B: createPickupSpriteTexture('B', '#facc15'),
      MEDAL: createPickupSpriteTexture('MEDAL', '#ffe066'),
    };

    for (let i = 0; i < 28; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.pickupTextures.P_red,
        transparent: true,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.scale.set(1.65, 1.65, 1);
      sprite.visible = false;
      this.scene.add(sprite);

      this.pickups.push({
        active: false,
        kind: 'P',
        colorType: WEAPON_TYPES.RED,
        cycleTimer: 0,
        x: 0,
        z: 0,
        vx: 0,
        vz: 0,
        mesh: sprite,
        spriteMat: mat,
      });
    }
  }

  reset() {
    for (const b of this.playerBullets) {
      b.active = false;
      b.mesh.visible = false;
      b.hitIds.clear();
    }
    for (const b of this.enemyBullets) {
      b.active = false;
      b.mesh.visible = false;
    }
    for (const p of this.pickups) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const bomb of this.activeBombs) {
      if (bomb.mesh) this.scene.remove(bomb.mesh);
    }
    this.activeBombs.length = 0;
    this.hidePlayerPlasma('1p');
    this.hidePlayerPlasma('2p');
  }

  hidePlayerPlasma(playerId) {
    const pool = this.plasmaPools[playerId];
    if (!pool) return;
    for (const beam of pool) beam.hide();
  }

  _acquirePlayerBullet() {
    for (const b of this.playerBullets) {
      if (!b.active) {
        b.active = true;
        b.hitIds.clear();
        b.life = 2.6;
        b.smokeTimer = 0;
        b.mesh.visible = true;
        return b;
      }
    }
    return null;
  }

  firePlayerWeapons(player, dt, targets, onEnemyHit) {
    if (!player.alive) {
      this.hidePlayerPlasma(player.id);
      return;
    }

    if (player.weaponType === WEAPON_TYPES.PURPLE) {
      this._updatePlasmaWeapon(player, dt, targets, onEnemyHit);
    } else {
      this.hidePlayerPlasma(player.id);
      player.mainCooldown -= dt;
      if (player.mainCooldown <= 0) {
        if (player.weaponType === WEAPON_TYPES.RED) {
          this._fireRedVulcan(player);
        } else {
          this._fireBlueLaser(player);
        }
      }
    }

    if (player.subType !== SUB_TYPES.NONE) {
      player.subCooldown -= dt;
      if (player.subCooldown <= 0) {
        if (player.subType === SUB_TYPES.MISSILE) {
          this._fireMissiles(player);
        } else if (player.subType === SUB_TYPES.HOMING) {
          this._fireHoming(player);
        }
      }
    }
  }

  _fireRedVulcan(player) {
    const lvlIdx = Math.min(player.weaponLevel, WEAPON_CFG.MAX_MAIN_LEVEL) - 1;
    player.mainCooldown = WEAPON_CFG.RED.cooldown;
    const angles = WEAPON_CFG.RED.spreads[lvlIdx];
    const dmg = WEAPON_CFG.RED.damageByLevel[lvlIdx];
    const speed = WEAPON_CFG.RED.speed;

    if (this.fx.spawnMuzzleFlash) {
      this.fx.spawnMuzzleFlash(player.x, WORLD.AIR_Y + 0.08, player.z - 0.95, 0xffaa33);
    }

    for (const ang of angles) {
      const b = this._acquirePlayerBullet();
      if (!b) break;
      b.kind = 'red';
      b.owner = player;
      b.x = player.x + Math.sin(ang) * 0.45;
      b.z = player.z - 0.85;
      b.vx = Math.sin(ang) * speed;
      b.vz = -Math.cos(ang) * speed;
      b.damage = dmg;
      b.radius = 0.48;
      b.pierce = false;

      b.beamMesh.visible = true;
      b.missileGroup.visible = false;
      b.beamMat.map = this.tracerTex;
      b.beamMat.blending = THREE.NormalBlending; // 讓實體黃銅砲彈在日間明亮背景也極度清晰立體！
      b.beamMat.color.setHex(0xffffff);
      b.beamMat.needsUpdate = true;
      b.beamMesh.scale.set(0.56, 1, 1.85);
      b.mesh.position.set(b.x, WORLD.AIR_Y + 0.04, b.z);
      b.mesh.rotation.set(0, -ang, 0);
    }

    if (player.id === '1p') this.audio.playShot('red');
  }

  _fireBlueLaser(player) {
    const lvlIdx = Math.min(player.weaponLevel, WEAPON_CFG.MAX_MAIN_LEVEL) - 1;
    player.mainCooldown = WEAPON_CFG.BLUE.cooldown;
    const dmg = WEAPON_CFG.BLUE.damageByLevel[lvlIdx];
    const width = WEAPON_CFG.BLUE.widthByLevel[lvlIdx];
    const speed = WEAPON_CFG.BLUE.speed;

    if (this.fx.spawnMuzzleFlash) {
      this.fx.spawnMuzzleFlash(player.x, WORLD.AIR_Y + 0.08, player.z - 1.0, 0x38f2ff);
    }

    const offsets = lvlIdx >= 3 ? [-0.46, 0, 0.46] : lvlIdx >= 1 ? [-0.3, 0.3] : [0];
    const perDmg = dmg / offsets.length;

    for (const ox of offsets) {
      const b = this._acquirePlayerBullet();
      if (!b) break;
      b.kind = 'blue';
      b.owner = player;
      b.x = player.x + ox;
      b.z = player.z - 1.25;
      b.vx = 0;
      b.vz = -speed;
      b.damage = perDmg;
      b.radius = Math.max(0.52, width * 0.65);
      b.pierce = true;

      b.beamMesh.visible = true;
      b.missileGroup.visible = false;
      b.beamMat.map = this.laserTex;
      b.beamMat.blending = THREE.NormalBlending; // 銳利實心光束段，日間與夜間皆不霧化過曝！
      b.beamMat.color.setHex(0xffffff);
      b.beamMat.needsUpdate = true;
      b.beamMesh.scale.set(width * 1.45, 1, 4.8);
      b.mesh.position.set(b.x, WORLD.AIR_Y + 0.04, b.z);
      b.mesh.rotation.set(0, 0, 0);
    }

    if (player.id === '1p') this.audio.playShot('blue');
  }

  _updatePlasmaWeapon(player, dt, targets, onEnemyHit) {
    const pool = this.plasmaPools[player.id];
    const lvlIdx = Math.min(player.weaponLevel, WEAPON_CFG.MAX_MAIN_LEVEL) - 1;
    const beamCount = WEAPON_CFG.PURPLE.beamCountByLevel[lvlIdx];
    const totalDps = WEAPON_CFG.PURPLE.dpsByLevel[lvlIdx];
    const dpsPerBeam = totalDps / beamCount;

    const candidates = [];
    for (const t of targets) {
      if (!t.alive) continue;
      const dz = player.z - t.z;
      if (dz < -1.5 || dz > WEAPON_CFG.PURPLE.rangeZ) continue;
      const dx = Math.abs(t.x - player.x);
      if (dx > WEAPON_CFG.PURPLE.lockRangeX) continue;
      const dist = Math.hypot(t.x - player.x, t.z - player.z);
      candidates.push({ target: t, dist });
    }
    candidates.sort((a, b) => a.dist - b.dist);

    const sx = player.x;
    const sz = player.z - 0.9;

    for (let i = 0; i < pool.length; i++) {
      const beam = pool[i];
      if (i >= beamCount) {
        beam.hide();
        continue;
      }

      const spreadOffset = beamCount === 1 ? 0 : (i - (beamCount - 1) / 2) * 1.4;
      const locked = candidates.length > 0 ? candidates[i % candidates.length].target : null;

      if (locked) {
        const ex = locked.x;
        const ez = locked.z;
        const midZ = (sz + ez) * 0.5 - 2.2;
        const cx = sx + spreadOffset * 2.2 + (ex - sx) * 0.22;
        const width = 0.26 + lvlIdx * 0.045;
        beam.updateBeam(sx, sz, cx, midZ, ex, ez, width, this.elapsed, i * 2.1, true);

        const dmg = dpsPerBeam * dt;
        const killed = locked.takeDamage(dmg, player);
        if (Math.random() < 0.55) {
          this.fx.spawnSpark(ex, locked.isGround ? WORLD.GROUND_Y + 0.5 : WORLD.AIR_Y, ez, 0xe879f9);
        }
        if (killed && onEnemyHit) onEnemyHit(locked, player, true);
      } else {
        const ex = sx + spreadOffset * 1.8 + Math.sin(this.elapsed * 9 + i * 2) * 1.1;
        const ez = Math.max(WORLD.MIN_Z - 2, sz - 22);
        const cx = sx + spreadOffset * 1.4;
        const cz = (sz + ez) * 0.5;
        const width = 0.2 + lvlIdx * 0.035;
        beam.updateBeam(sx, sz, cx, cz, ex, ez, width, this.elapsed, i * 2.1, false);
      }
    }

    if (player.id === '1p') this.audio.playPlasmaHum();
  }

  _fireMissiles(player) {
    const lvlIdx = Math.min(player.subLevel, WEAPON_CFG.MAX_SUB_LEVEL) - 1;
    player.subCooldown = WEAPON_CFG.MISSILE.cooldownByLevel[lvlIdx];
    const dmg = WEAPON_CFG.MISSILE.damageByLevel[lvlIdx];
    const offsets = lvlIdx >= 2 ? [-1.05, -0.55, 0.55, 1.05] : [-0.8, 0.8];

    for (const ox of offsets) {
      const b = this._acquirePlayerBullet();
      if (!b) break;
      b.kind = 'missile';
      b.owner = player;
      b.x = player.x + ox;
      b.z = player.z - 0.2;
      b.vx = ox * 0.3;
      b.vz = -WEAPON_CFG.MISSILE.speed;
      b.damage = dmg;
      b.radius = 0.52;
      b.pierce = false;

      b.beamMesh.visible = false;
      b.missileGroup.visible = true;
      b.mGlow.material.color.setHex(0xffaa33);
      b.mesh.position.set(b.x, WORLD.AIR_Y - 0.05, b.z);
      b.mesh.rotation.set(0, 0, 0);
    }

    if (player.id === '1p') this.audio.playMissile();
  }

  _fireHoming(player) {
    const lvlIdx = Math.min(player.subLevel, WEAPON_CFG.MAX_SUB_LEVEL) - 1;
    player.subCooldown = WEAPON_CFG.HOMING.cooldownByLevel[lvlIdx];
    const dmg = WEAPON_CFG.HOMING.damageByLevel[lvlIdx];
    const launchAngles = lvlIdx >= 2 ? [-0.65, -0.32, 0.32, 0.65] : [-0.45, 0.45];

    for (const ang of launchAngles) {
      const b = this._acquirePlayerBullet();
      if (!b) break;
      b.kind = 'homing';
      b.owner = player;
      b.x = player.x + Math.sign(ang) * 0.72;
      b.z = player.z - 0.15;
      b.vx = Math.sin(ang) * WEAPON_CFG.HOMING.speed;
      b.vz = -Math.cos(ang) * WEAPON_CFG.HOMING.speed;
      b.damage = dmg;
      b.radius = 0.52;
      b.pierce = false;

      b.beamMesh.visible = false;
      b.missileGroup.visible = true;
      b.mGlow.material.color.setHex(0x34d399);
      b.mesh.position.set(b.x, WORLD.AIR_Y - 0.05, b.z);
      b.mesh.rotation.set(0, -ang, 0);
    }

    if (player.id === '1p') this.audio.playMissile();
  }

  launchBomb(player) {
    if (!player.alive || player.bombs <= 0 || player.bombCooldown > 0) return false;
    player.bombs -= 1;
    player.bombCooldown = WEAPON_CFG.BOMB.cooldown;

    const bombGroup = new THREE.Group();
    const casing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.28, 1.25, 10),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.75 })
    );
    casing.rotation.x = Math.PI / 2;
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.flashTex,
        color: 0xe879f9,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    glow.scale.set(1.6, 1.6, 1);
    bombGroup.add(casing, glow);
    bombGroup.position.set(player.x, WORLD.AIR_Y, player.z - 0.9);
    this.scene.add(bombGroup);

    this.activeBombs.push({
      owner: player,
      x: player.x,
      z: player.z - 0.9,
      phase: 'flying',
      timer: WEAPON_CFG.BOMB.fuseDelay,
      burstsLeft: WEAPON_CFG.BOMB.clusterCount,
      burstTimer: 0,
      mesh: bombGroup,
    });

    this.audio.playBombLaunch();
    return true;
  }

  spawnEnemyBullet(x, z, vx, vz, color = 0xff3b7f, radius = 0.28) {
    for (const b of this.enemyBullets) {
      if (!b.active) {
        b.active = true;
        b.x = x;
        b.z = z;
        b.vx = vx;
        b.vz = vz;
        // 精巧化敵彈判定與視覺比例，拉開彈幕縫隙大幅提升閃避手感
        b.radius = radius * 0.56;
        b.mat.color.setHex(color);
        const visSize = radius * 1.65;
        b.mesh.scale.set(visSize, visSize, 1);
        b.mesh.position.set(x, WORLD.AIR_Y + 0.08, z);
        b.mesh.visible = true;
        return b;
      }
    }
    return null;
  }

  spawnPickup(x, z, kind = 'P') {
    for (const p of this.pickups) {
      if (!p.active) {
        p.active = true;
        p.kind = kind;
        p.x = Math.max(WORLD.MIN_X + 1.5, Math.min(WORLD.MAX_X - 1.5, x));
        p.z = z;
        p.vx = (Math.random() < 0.5 ? -1 : 1) * PICKUP_CFG.DRIFT_SPEED_X;
        p.vz = PICKUP_CFG.DRIFT_SPEED_Z;
        p.cycleTimer = 0;

        if (kind === 'P') {
          const colors = [WEAPON_TYPES.RED, WEAPON_TYPES.BLUE, WEAPON_TYPES.PURPLE];
          p.colorType = colors[Math.floor(Math.random() * colors.length)];
        }
        this._applyPickupVisual(p);
        p.mesh.position.set(p.x, WORLD.AIR_Y + 0.25, p.z);
        p.mesh.visible = true;
        return p;
      }
    }
    return null;
  }

  _applyPickupVisual(p) {
    let key = 'P_red';
    if (p.kind === 'P') key = `P_${p.colorType}`;
    else if (this.pickupTextures[p.kind]) key = p.kind;
    p.spriteMat.map = this.pickupTextures[key];
    p.spriteMat.needsUpdate = true;
  }

  clearEnemyBulletsInRadius(cx, cz, radius) {
    const r2 = radius * radius;
    let cleared = 0;
    for (const b of this.enemyBullets) {
      if (!b.active) continue;
      const dx = b.x - cx;
      const dz = b.z - cz;
      if (dx * dx + dz * dz <= r2) {
        b.active = false;
        b.mesh.visible = false;
        cleared++;
        if (cleared % 2 === 0) this.fx.spawnSpark(b.x, WORLD.AIR_Y, b.z, 0xffaaff);
      }
    }
    return cleared;
  }

  update(dt, players, targets, onEnemyHit, onPlayerHit, onPickup) {
    this.elapsed += dt;

    for (const b of this.playerBullets) {
      if (!b.active) continue;
      b.life -= dt;

      if (b.kind === 'missile' || b.kind === 'homing') {
        b.smokeTimer -= dt;
        if (b.smokeTimer <= 0 && this.fx.spawnSmoke) {
          b.smokeTimer = 0.04;
          this.fx.spawnSmoke(b.x, WORLD.AIR_Y - 0.08, b.z + 0.55, b.kind === 'homing' ? 0xbefae0 : 0xe2e8f0, 0.72);
        }
      }

      if (b.kind === 'homing' && targets.length > 0) {
        let nearest = null;
        let minDist = Infinity;
        for (const t of targets) {
          if (!t.alive) continue;
          const d = Math.hypot(t.x - b.x, t.z - b.z);
          if (d < minDist) {
            minDist = d;
            nearest = t;
          }
        }
        if (nearest) {
          const desiredAng = Math.atan2(nearest.x - b.x, -(nearest.z - b.z));
          const curAng = Math.atan2(b.vx, -b.vz);
          let diff = desiredAng - curAng;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const maxTurn = WEAPON_CFG.HOMING.turnRate * dt;
          const newAng = curAng + Math.max(-maxTurn, Math.min(maxTurn, diff));
          const spd = WEAPON_CFG.HOMING.speed;
          b.vx = Math.sin(newAng) * spd;
          b.vz = -Math.cos(newAng) * spd;
          b.mesh.rotation.y = -newAng;
        }
      }

      b.x += b.vx * dt;
      b.z += b.vz * dt;
      b.mesh.position.set(b.x, WORLD.AIR_Y + 0.04, b.z);

      if (
        b.life <= 0 ||
        b.x < WORLD.MIN_X - 3 ||
        b.x > WORLD.MAX_X + 3 ||
        b.z < WORLD.MIN_Z - 4 ||
        b.z > WORLD.MAX_Z + 4
      ) {
        b.active = false;
        b.mesh.visible = false;
        continue;
      }

      for (const t of targets) {
        if (!t.alive) continue;
        if (b.pierce && b.hitIds.has(t.id)) continue;

        const dx = b.x - t.x;
        const dz = b.z - t.z;
        const hitR = b.radius + t.radius;
        if (dx * dx + dz * dz <= hitR * hitR) {
          const killed = t.takeDamage(b.damage, b.owner);
          this.fx.spawnSpark(
            b.x,
            t.isGround ? WORLD.GROUND_Y + 0.5 : WORLD.AIR_Y,
            b.z,
            b.kind === 'blue' ? 0x66f7ff : b.kind === 'missile' ? 0xffbb33 : 0xff8844
          );
          if (onEnemyHit) onEnemyHit(t, b.owner, killed);

          if (b.kind === 'missile') {
            this.fx.spawnExplosion(b.x, WORLD.AIR_Y, b.z, 0xff9922, 0.85, 8);
            const br2 = WEAPON_CFG.MISSILE.blastRadius * WEAPON_CFG.MISSILE.blastRadius;
            for (const other of targets) {
              if (!other.alive || other === t) continue;
              const odx = other.x - b.x;
              const odz = other.z - b.z;
              if (odx * odx + odz * odz <= br2) {
                const okilled = other.takeDamage(b.damage * 0.55, b.owner);
                if (onEnemyHit) onEnemyHit(other, b.owner, okilled);
              }
            }
          }

          if (b.pierce) b.hitIds.add(t.id);
          else {
            b.active = false;
            b.mesh.visible = false;
            break;
          }
        }
      }
    }

    for (const b of this.enemyBullets) {
      if (!b.active) continue;
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      b.mesh.position.set(b.x, WORLD.AIR_Y + 0.08, b.z);

      if (
        b.x < WORLD.MIN_X - 3 ||
        b.x > WORLD.MAX_X + 3 ||
        b.z < WORLD.MIN_Z - 4 ||
        b.z > WORLD.MAX_Z + 4
      ) {
        b.active = false;
        b.mesh.visible = false;
        continue;
      }

      for (const p of players) {
        if (!p.alive || p.invulnTimer > 0) continue;
        const dx = b.x - p.x;
        const dz = b.z - p.z;
        const hitR = PLAYER_CFG.HITBOX_RADIUS + b.radius * 0.68;
        if (dx * dx + dz * dz <= hitR * hitR) {
          b.active = false;
          b.mesh.visible = false;
          if (onPlayerHit) onPlayerHit(p);
          break;
        }
      }
    }

    for (let i = this.activeBombs.length - 1; i >= 0; i--) {
      const bomb = this.activeBombs[i];
      if (bomb.phase === 'flying') {
        bomb.z -= WEAPON_CFG.BOMB.travelSpeed * dt;
        bomb.timer -= dt;
        if (bomb.mesh) {
          bomb.mesh.position.set(bomb.x, WORLD.AIR_Y, bomb.z);
          bomb.mesh.rotation.z += dt * 12;
        }
        if (this.fx.spawnSmoke && Math.random() < 0.65) {
          this.fx.spawnSmoke(bomb.x, WORLD.AIR_Y, bomb.z + 0.65, 0xf0abfc, 0.85);
        }
        if (bomb.timer <= 0) {
          bomb.phase = 'detonating';
          if (bomb.mesh) {
            this.scene.remove(bomb.mesh);
            bomb.mesh = null;
          }
          bomb.burstTimer = 0;
        }
      } else {
        bomb.burstTimer -= dt;
        if (bomb.burstTimer <= 0 && bomb.burstsLeft > 0) {
          bomb.burstsLeft -= 1;
          bomb.burstTimer = WEAPON_CFG.BOMB.clusterDuration / WEAPON_CFG.BOMB.clusterCount;

          const angle = Math.random() * Math.PI * 2;
          const dist = bomb.burstsLeft === WEAPON_CFG.BOMB.clusterCount - 1 ? 0 : 1.8 + Math.random() * 6.2;
          const bx = Math.max(WORLD.MIN_X + 1, Math.min(WORLD.MAX_X - 1, bomb.x + Math.cos(angle) * dist));
          const bz = Math.max(WORLD.MIN_Z + 1, Math.min(WORLD.MAX_Z - 1, bomb.z + Math.sin(angle) * dist));

          const isPurple = bomb.burstsLeft % 2 === 0;
          this.fx.spawnExplosion(bx, WORLD.AIR_Y, bz, isPurple ? 0xd044ff : 0xff5a22, 2.35, 18);
          this.fx.addShake(0.65);
          this.audio.playBombClusterBurst();

          this.clearEnemyBulletsInRadius(bx, bz, WEAPON_CFG.BOMB.clearRadius);
          const dmgR2 = (WEAPON_CFG.BOMB.clearRadius + 1.5) ** 2;
          for (const t of targets) {
            if (!t.alive) continue;
            const dx = t.x - bx;
            const dz = t.z - bz;
            if (dx * dx + dz * dz <= dmgR2) {
              const killed = t.takeDamage(WEAPON_CFG.BOMB.damagePerBurst, bomb.owner);
              if (onEnemyHit) onEnemyHit(t, bomb.owner, killed);
            }
          }
        }
        if (bomb.burstsLeft <= 0) this.activeBombs.splice(i, 1);
      }
    }

    for (const p of this.pickups) {
      if (!p.active) continue;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      if (p.x < WORLD.MIN_X + 1.2 || p.x > WORLD.MAX_X - 1.2) p.vx *= -1;

      if (p.kind === 'P') {
        p.cycleTimer += dt;
        if (p.cycleTimer >= PICKUP_CFG.COLOR_CYCLE_TIME) {
          p.cycleTimer = 0;
          if (p.colorType === WEAPON_TYPES.RED) p.colorType = WEAPON_TYPES.BLUE;
          else if (p.colorType === WEAPON_TYPES.BLUE) p.colorType = WEAPON_TYPES.PURPLE;
          else p.colorType = WEAPON_TYPES.RED;
          this._applyPickupVisual(p);
        }
      }

      p.mesh.position.set(p.x, WORLD.AIR_Y + 0.25, p.z);
      const pulse = 1.58 + Math.sin(this.elapsed * 8 + p.x) * 0.14;
      p.mesh.scale.set(pulse, pulse, 1);

      if (p.z > WORLD.MAX_Z + 3) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }

      for (const pl of players) {
        if (!pl.alive) continue;
        const dx = p.x - pl.x;
        const dz = p.z - pl.z;
        const r = PLAYER_CFG.PICKUP_RADIUS;
        if (dx * dx + dz * dz <= r * r) {
          p.active = false;
          p.mesh.visible = false;
          if (onPickup) onPickup(pl, p);
          break;
        }
      }
    }
  }
}
