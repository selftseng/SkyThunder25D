/**
 * SkyThunder 2.5D — 主場景引擎、程序化滾動地形、粒子特效池、觸控控制器與主迴圈
 */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { WORLD, PLAYER_CFG, FIGHTER_ROSTER, WEAPON_TYPES, DIFFICULTY_CFG, STAGES } from './config.js?v=20270101i';
import { AudioEngine } from './audio.js?v=20270101n';
import { WeaponSystem } from './weapons.js?v=20270101';
import { PlayerFighter } from './player.js?v=20270101';
import { EnemyDirector } from './enemies.js?v=20270101r';
import {
  createArmorTexture,
  createExplosionSpriteSheet,
  createBuildingFacadeMaps,
  createHelipadTexture,
  createSmokePuffTexture,
  createMuzzleFlashTexture,
  renderFighterPreviewToDataURL,
} from './sprites.js?v=20270101';

/* ================== 粒子特效與畫面震動管理器（物件池） ================== */

class FXManager {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.rings = [];
    this.spriteExplosions = [];
    this.smokeSprites = [];
    this.flashSprites = [];
    this.shakeIntensity = 0;

    // 柔和圓形推進白煙／戰損黑煙精靈池（70 個）
    const smokeTex = createSmokePuffTexture();
    for (let i = 0; i < 70; i++) {
      const mat = new THREE.SpriteMaterial({
        map: smokeTex,
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      scene.add(sp);
      this.smokeSprites.push({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.4, baseScale: 0.8, sp, mat });
    }

    // 多角星芒槍口火光精靈池（20 個）
    const flashTex = createMuzzleFlashTexture();
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.SpriteMaterial({
        map: flashTex,
        color: 0xffaa33,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      scene.add(sp);
      this.flashSprites.push({ active: false, life: 0, maxLife: 0.06, baseScale: 1.4, sp, mat });
    }

    // 預先建立 24 個 16-bit 8 幀街機爆炸精靈動畫池（Billboard Sprite）
    const fireSheet = createExplosionSpriteSheet('fire');
    const plasmaSheet = createExplosionSpriteSheet('plasma');
    this.fireSheet = fireSheet;
    this.plasmaSheet = plasmaSheet;

    for (let i = 0; i < 24; i++) {
      const tex = fireSheet.clone();
      tex.needsUpdate = true;
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      scene.add(sprite);
      this.spriteExplosions.push({
        active: false,
        life: 0,
        maxLife: 0.42,
        frames: 8,
        sprite,
        mat,
      });
    }

    // 預先建立 180 顆可複用高速火星拉絲粒子（細長金屬火星取代方形積木塊）
    const pGeo = new THREE.BoxGeometry(0.08, 0.08, 0.65);
    for (let i = 0; i < 180; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffcc55,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(pGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.4,
        scale: 1,
        mesh,
      });
    }

    // 預先建立 18 個爆炸衝擊光環
    const rGeo = new THREE.RingGeometry(0.6, 1.0, 20);
    rGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffaa55,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(rGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.rings.push({
        active: false,
        life: 0,
        maxLife: 0.35,
        maxScale: 3.5,
        mesh,
      });
    }
  }

  addShake(amount) {
    this.shakeIntensity = Math.min(1.8, Math.max(this.shakeIntensity, amount));
  }

  spawnSpark(x, y, z, colorHex = 0xffee88) {
    for (let n = 0; n < 2; n++) {
      const p = this._acquireParticle();
      if (!p) break;
      const ang = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 6;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = Math.cos(ang) * spd;
      p.vy = 1.5 + Math.random() * 3;
      p.vz = Math.sin(ang) * spd;
      p.maxLife = 0.16 + Math.random() * 0.12;
      p.life = p.maxLife;
      p.scale = 0.55;
      p.mesh.material.color.setHex(colorHex);
      p.mesh.material.opacity = 1;
      p.mesh.scale.setScalar(p.scale);
      p.mesh.position.set(x, y, z);
    }
  }

  /**
   * 飛彈推進白煙／Boss 損毀砲座冒煙（柔和圓形漸層精靈）
   */
  spawnSmoke(x, y, z, colorHex = 0xdbe4ee, scale = 0.75) {
    for (const s of this.smokeSprites) {
      if (!s.active) {
        s.active = true;
        s.x = x + (Math.random() - 0.5) * 0.2;
        s.y = y;
        s.z = z + (Math.random() - 0.5) * 0.2;
        s.vx = (Math.random() - 0.5) * 1.1;
        s.vy = 1.6 + Math.random() * 0.9;
        s.vz = 2.2 + Math.random() * 1.5;
        s.maxLife = 0.36 + Math.random() * 0.18;
        s.life = s.maxLife;
        s.baseScale = scale;
        s.mat.color.setHex(colorHex);
        s.mat.opacity = 0.58;
        s.sp.scale.set(scale, scale, 1);
        s.sp.position.set(s.x, s.y, s.z);
        s.sp.visible = true;
        return;
      }
    }
  }

  /**
   * 戰機開火多角星芒槍口火光（Muzzle Flash）
   */
  spawnMuzzleFlash(x, y, z, colorHex = 0xffaa33) {
    for (const f of this.flashSprites) {
      if (!f.active) {
        f.active = true;
        f.maxLife = 0.065;
        f.life = f.maxLife;
        f.baseScale = 1.35 + Math.random() * 0.35;
        f.mat.color.setHex(colorHex);
        f.mat.opacity = 0.95;
        f.mat.rotation = Math.random() * Math.PI;
        f.sp.scale.set(f.baseScale, f.baseScale, 1);
        f.sp.position.set(x, y, z);
        f.sp.visible = true;
        return;
      }
    }
  }

  spawnExplosion(x, y, z, colorHex = 0xff6622, scale = 1.2, count = 14) {
    const isPlasmaColor = colorHex === 0xd044ff || colorHex === 0xc44dff;

    // 第 1 層：瞬燃白熱星芒閃光（Flash Ignition）
    this.spawnMuzzleFlash(x, y + 0.45, z, isPlasmaColor ? 0xf0abfc : 0xfff0b3);

    // 第 2 層：高解析真實翻騰烈焰＋捲煙動畫（大爆炸錯開 2~3 團創造立體層次）
    const plumeCount = scale >= 1.6 ? 3 : scale >= 1.1 ? 2 : 1;
    let spawned = 0;
    for (const se of this.spriteExplosions) {
      if (!se.active) {
        se.active = true;
        const jitter = spawned === 0 ? 0 : 0.45 * scale;
        se.maxLife = 0.48 + scale * 0.08 + spawned * 0.07;
        se.life = se.maxLife;
        const baseSheet = isPlasmaColor ? this.plasmaSheet : this.fireSheet;
        se.mat.map.image = baseSheet.image;
        se.mat.map.offset.set(0, 0);
        se.mat.map.needsUpdate = true;
        se.mat.rotation = Math.random() * Math.PI * 2;
        se.mat.opacity = 1;
        const s = (3.4 + (spawned === 0 ? 0.5 : -0.4)) * scale;
        se.sprite.scale.set(s, s, 1);
        se.sprite.position.set(
          x + (Math.random() - 0.5) * jitter,
          y + 0.35 + spawned * 0.15,
          z + (Math.random() - 0.5) * jitter
        );
        se.sprite.visible = true;
        spawned++;
        if (spawned >= plumeCount) break;
      }
    }

    // 第 3 層：爆炸後殘留翻滾黑灰油煙（大幅提升墜機真實度）
    const smokeN = scale >= 1.5 ? 5 : 3;
    for (let s = 0; s < smokeN; s++) {
      this.spawnSmoke(
        x + (Math.random() - 0.5) * scale * 0.9,
        y + 0.2,
        z + (Math.random() - 0.5) * scale * 0.9,
        isPlasmaColor ? 0x4c1d95 : 0x26262a,
        1.1 * scale
      );
    }

    // 第 4 層：高溫氣壓衝擊波光環
    for (const r of this.rings) {
      if (!r.active) {
        r.active = true;
        r.maxLife = 0.28 + scale * 0.08;
        r.life = r.maxLife;
        r.maxScale = scale * 2.8;
        r.mesh.material.color.setHex(isPlasmaColor ? 0xe879f9 : 0xffb74d);
        r.mesh.material.opacity = 0.82;
        r.mesh.position.set(x, y + 0.08, z);
        r.mesh.scale.setScalar(0.35);
        r.mesh.visible = true;
        break;
      }
    }

    // 第 5 層：高速飛射熾熱金屬火星拉絲（沿速度方向延伸）
    for (let i = 0; i < count; i++) {
      const p = this._acquireParticle();
      if (!p) break;
      const ang = Math.random() * Math.PI * 2;
      const spd = (5.5 + Math.random() * 11.5) * Math.sqrt(scale);
      p.x = x + (Math.random() - 0.5) * 0.45;
      p.y = y + 0.15;
      p.z = z + (Math.random() - 0.5) * 0.45;
      p.vx = Math.cos(ang) * spd;
      p.vy = 2.0 + Math.random() * 5.5;
      p.vz = Math.sin(ang) * spd;
      p.maxLife = 0.24 + Math.random() * 0.28;
      p.life = p.maxLife;
      p.scale = (0.75 + Math.random() * 0.7) * Math.sqrt(scale);

      const palette = i % 3 === 0 ? 0xffffff : i % 2 === 0 ? 0xffd166 : colorHex;
      p.mesh.material.color.setHex(palette);
      p.mesh.material.opacity = 1;
      p.mesh.scale.set(p.scale, p.scale, p.scale * 1.6);
      p.mesh.rotation.set(0, Math.atan2(p.vx, p.vz), 0);
      p.mesh.position.set(p.x, p.y, p.z);
    }
  }

  _acquireParticle() {
    for (const p of this.particles) {
      if (!p.active) {
        p.active = true;
        p.mesh.visible = true;
        return p;
      }
    }
    return null;
  }

  update(dt) {
    if (this.shakeIntensity > 0) {
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 3.8);
    }

    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vy -= 14 * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.1, p.y + p.vy * dt);
      p.z += p.vz * dt;
      const ratio = p.life / p.maxLife;
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.scale.set(p.scale * ratio, p.scale * ratio, p.scale * (0.8 + ratio * 1.4));
      p.mesh.material.opacity = ratio;
    }

    for (const se of this.spriteExplosions) {
      if (!se.active) continue;
      se.life -= dt;
      if (se.life <= 0) {
        se.active = false;
        se.sprite.visible = false;
        continue;
      }
      const prog = 1 - se.life / se.maxLife;
      const frame = Math.min(se.frames - 1, Math.floor(prog * se.frames));
      se.mat.map.offset.x = frame / se.frames;
      se.mat.opacity = prog > 0.75 ? (1 - prog) * 4 : 1;
    }

    for (const s of this.smokeSprites) {
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        s.sp.visible = false;
        continue;
      }
      const prog = 1 - s.life / s.maxLife;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      const sc = s.baseScale * (1 + prog * 1.45);
      s.sp.scale.set(sc, sc, 1);
      s.sp.position.set(s.x, s.y, s.z);
      s.mat.opacity = (1 - prog) * 0.55;
    }

    for (const f of this.flashSprites) {
      if (!f.active) continue;
      f.life -= dt;
      if (f.life <= 0) {
        f.active = false;
        f.sp.visible = false;
        continue;
      }
      const ratio = f.life / f.maxLife;
      const sc = f.baseScale * (0.7 + ratio * 0.5);
      f.sp.scale.set(sc, sc, 1);
      f.mat.opacity = ratio;
    }

    for (const r of this.rings) {
      if (!r.active) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const prog = 1 - r.life / r.maxLife;
      r.mesh.scale.setScalar(0.4 + prog * r.maxScale);
      r.mesh.material.opacity = (1 - prog) * 0.85;
    }
  }

  reset() {
    this.shakeIntensity = 0;
    for (const p of this.particles) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const r of this.rings) {
      r.active = false;
      r.mesh.visible = false;
    }
    for (const se of this.spriteExplosions) {
      se.active = false;
      se.sprite.visible = false;
    }
    for (const s of this.smokeSprites) {
      s.active = false;
      s.sp.visible = false;
    }
    for (const f of this.flashSprites) {
      f.active = false;
      f.sp.visible = false;
    }
  }
}

/* ================== 4 大關卡寫實 2.5D 滾動戰場 + 高空雲層 ================== */

class TerrainManager {
  constructor(scene) {
    this.scene = scene;
    this.chunks = [];
    this.clouds = [];
    this.neonTrimMeshes = [];
    this.bldgMaterials = [];
    this.cloudMaterials = [];
    this.currentStageKey = 'city';
    this.currentTheme = 'night';
    this.texLoader = new THREE.TextureLoader();
    this.stageTextures = new Map();
    this.geoCache = new Map();

    this.fallbackTexture = this._createProceduralGroundTexture();
    this.groundMat = new THREE.MeshStandardMaterial({
      map: this.fallbackTexture,
      roughness: 0.94,
      metalness: 0.04,
    });

    // 改採按需延遲快取材質（_getMat），開頁只建立當前關卡所需材質，不一次性畫完全部 8 關 Canvas 貼圖
    this.matCache = new Map();
    const self = this;
    this.sharedMats = {
      get roofConcrete() { return self._getMat('roofConcrete', () => new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85, metalness: 0.1 })); },
      get helipad() { return self._getMat('helipad', () => new THREE.MeshStandardMaterial({ map: createHelipadTexture(), roughness: 0.8 })); },
      get acUnit() { return self._getMat('acUnit', () => new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.6, metalness: 0.4 })); },
      get neonCyan() { return self._getMat('neonCyan', () => new THREE.MeshBasicMaterial({ color: 0x22f3ff })); },
      get neonMagenta() { return self._getMat('neonMagenta', () => new THREE.MeshBasicMaterial({ color: 0xff2ec4 })); },
      get lamp() { return self._getMat('lamp', () => new THREE.MeshBasicMaterial({ color: 0xfff3b0 })); },
      get tree() { return self._getMat('tree', () => new THREE.MeshStandardMaterial({ color: 0x245932, roughness: 0.88 })); },
      get trunk() { return self._getMat('trunk', () => new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 })); },
      get bldgA() {
        return self._getMat('bldgA', () => {
          const f = createBuildingFacadeMaps('#3a4a5e');
          return new THREE.MeshStandardMaterial({
            map: f.map, emissive: 0xffffff, emissiveMap: f.emissiveMap, emissiveIntensity: 0.45,
            roughnessMap: f.roughnessMap, roughness: 0.55, metalness: 0.55,
          });
        });
      },
      get bldgB() {
        return self._getMat('bldgB', () => {
          const f = createBuildingFacadeMaps('#475569');
          return new THREE.MeshStandardMaterial({
            map: f.map, emissive: 0xffffff, emissiveMap: f.emissiveMap, emissiveIntensity: 0.4,
            roughnessMap: f.roughnessMap, roughness: 0.5, metalness: 0.6,
          });
        });
      },
      get cyberBldg() {
        return self._getMat('cyberBldg', () => {
          const f = createBuildingFacadeMaps('#1b2440');
          return new THREE.MeshStandardMaterial({
            map: f.map, emissive: 0xffffff, emissiveMap: f.emissiveMap, emissiveIntensity: 1.0,
            roughness: 0.48, metalness: 0.5,
          });
        });
      },
      get sand() { return self._getMat('sand', () => new THREE.MeshStandardMaterial({ color: 0x8a6d43, roughness: 0.92, metalness: 0.05 })); },
      get bunker() { return self._getMat('bunker', () => new THREE.MeshStandardMaterial({ map: createArmorTexture('#6f604b', '#473c2c', true), roughness: 0.88, metalness: 0.18 })); },
      get silo() { return self._getMat('silo', () => new THREE.MeshStandardMaterial({ map: createArmorTexture('#74808c', '#b91c1c', false), roughness: 0.56, metalness: 0.45 })); },
      get naval() { return self._getMat('naval', () => new THREE.MeshStandardMaterial({ map: createArmorTexture('#3b4a5e', '#38bdf8', true), roughness: 0.52, metalness: 0.55 })); },
      get alien() { return self._getMat('alien', () => new THREE.MeshStandardMaterial({ map: createArmorTexture('#1e1636', '#c026d3', false), roughness: 0.4, metalness: 0.65 })); },
      get steel() { return self._getMat('steel', () => new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.7 })); },
      get hazardRed() { return self._getMat('hazardRed', () => new THREE.MeshBasicMaterial({ color: 0xff2a44 })); },
      get deckLine() { return self._getMat('deckLine', () => new THREE.MeshBasicMaterial({ color: 0xfacc15 })); },
      get basalt() { return self._getMat('basalt', () => new THREE.MeshStandardMaterial({ color: 0x262120, roughness: 0.92, metalness: 0.1 })); },
      get lava() { return self._getMat('lava', () => new THREE.MeshBasicMaterial({ color: 0xff5a1f })); },
      get ice() { return self._getMat('ice', () => new THREE.MeshStandardMaterial({ color: 0x7cb3d8, roughness: 0.34, metalness: 0.25 })); },
    };

    this._buildStageChunks('city');
    this.setStage('city', 'day');
  }

  _getMat(key, builder) {
    if (!this.matCache.has(key)) this.matCache.set(key, builder());
    return this.matCache.get(key);
  }

  /**
   * 僅預載下一關貼圖（不佔用首頁載入頻寬，同時確保過關自動跳下一關 0 延遲）
   */
  preloadStageByKey(stageKey) {
    if (stageKey) this._getStageTexture(stageKey);
  }

  _getStageTexture(stageKey) {
    if (this.stageTextures.has(stageKey)) return this.stageTextures.get(stageKey);
    const stage = STAGES.find((s) => s.key === stageKey) || STAGES[0];
    if (!stage.groundTexture) {
      const proc = this._createMaglevCyberTexture();
      this.stageTextures.set(stageKey, proc);
      return proc;
    }
    const tex = this.texLoader.load(
      stage.groundTexture,
      (loaded) => {
        loaded.colorSpace = THREE.SRGBColorSpace;
        loaded.wrapS = THREE.RepeatWrapping;
        loaded.wrapT = THREE.RepeatWrapping;
        loaded.anisotropy = 8;
        if (this.currentStageKey === stageKey) {
          this.groundMat.map = loaded;
          this.groundMat.needsUpdate = true;
        }
      },
      undefined,
      () => {}
    );
    tex.colorSpace = THREE.SRGBColorSpace;
    this.stageTextures.set(stageKey, tex);
    return tex;
  }

  /**
   * 第 4 關專屬：高精細賽博龐克高空磁浮雙軌道＋發光都會峽谷程序化貼圖
   */
  _createMaglevCyberTexture() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');

    // 深邃賽博夜間都會峽谷底色
    ctx.fillStyle = '#090d1c';
    ctx.fillRect(0, 0, 512, 512);

    // 兩側遠處發光霓虹大樓屋頂與街道網格
    for (let i = 0; i < 420; i++) {
      const x = Math.random() < 0.5 ? Math.random() * 165 : 347 + Math.random() * 165;
      const y = Math.random() * 512;
      ctx.fillStyle = i % 5 === 0 ? 'rgba(34,243,255,0.45)' : i % 7 === 0 ? 'rgba(255,46,196,0.45)' : 'rgba(30,45,80,0.65)';
      ctx.fillRect(x, y, 4 + Math.random() * 16, 4 + Math.random() * 24);
    }

    // 中央高空磁浮鋼鐵雙軌橋面
    ctx.fillStyle = '#182032';
    ctx.fillRect(172, 0, 168, 512);
    ctx.fillStyle = '#111827';
    ctx.fillRect(184, 0, 144, 512);

    // 枕木橫向鋼梁結構
    ctx.fillStyle = '#25314a';
    for (let y = 0; y < 512; y += 24) {
      ctx.fillRect(184, y, 144, 6);
    }

    // 發光青藍與洋紅磁浮導軌能量線
    ctx.fillStyle = '#22f3ff';
    ctx.fillRect(198, 0, 6, 512);
    ctx.fillRect(308, 0, 6, 512);
    ctx.fillStyle = '#ff2ec4';
    ctx.fillRect(253, 0, 6, 512);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  setStage(stageKey, theme = 'night') {
    const needRebuild = this.currentStageKey !== stageKey || this.chunks.length === 0;
    this.currentStageKey = stageKey;
    this.currentTheme = theme;

    const tex = this._getStageTexture(stageKey);
    this.groundMat.map = tex.image ? tex : this.fallbackTexture;
    this.groundMat.needsUpdate = true;

    if (needRebuild) {
      this._buildStageChunks(stageKey);
    }
    this.applyTheme(theme);
  }

  _createProceduralGroundTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#2c3645';
    ctx.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _clearChunks() {
    for (const c of this.chunks) this.scene.remove(c);
    this.chunks.length = 0;
    this.neonTrimMeshes.length = 0;
    this.bldgMaterials.length = 0;
  }

  _getGeo(key, builder) {
    if (!this.geoCache.has(key)) this.geoCache.set(key, builder());
    return this.geoCache.get(key);
  }

  _buildStageChunks(stageKey) {
    this._clearChunks();
    const planeGeo = this._getGeo('ground_plane', () => {
      const g = new THREE.PlaneGeometry(34, WORLD.CHUNK_LENGTH);
      g.rotateX(-Math.PI / 2);
      return g;
    });

    const m = this.sharedMats;
    const roofConcreteMat = m.roofConcrete;
    const helipadMat = m.helipad;
    const acUnitMat = m.acUnit;
    const neonCyanMat = m.neonCyan;
    const neonMagentaMat = m.neonMagenta;
    const lampMat = m.lamp;
    const treeMat = m.tree;
    const trunkMat = m.trunk;
    const bldgMatA = m.bldgA;
    const bldgMatB = m.bldgB;
    if (stageKey === 'city') {
      this.bldgMaterials = [bldgMatA, bldgMatB];
    }

    const sandMat = m.sand;
    const bunkerMat = m.bunker;
    const siloMat = m.silo;
    const navalMat = m.naval;
    const alienMat = m.alien;
    const steelMat = m.steel;
    const hazardRedMat = m.hazardRed;

    for (let i = 0; i < WORLD.CHUNK_COUNT; i++) {
      const chunk = new THREE.Group();
      const ground = new THREE.Mesh(planeGeo, this.groundMat);
      ground.receiveShadow = true;
      chunk.add(ground);

      if (stageKey === 'city') {
        // 第 1 關：玻璃帷幕摩天大樓 + 屋頂空調機組 + 航空警示紅燈 + 霓虹屋頂 + 路燈
        const bldgSpecs = [
          { x: -11.4, z: -11, w: 3.8, h: 4.8, d: 4.4, mat: bldgMatA, helipad: true },
          { x: -10.8, z: -3,  w: 3.0, h: 3.2, d: 3.6, mat: bldgMatB, helipad: false },
          { x: -11.6, z: 8,   w: 4.0, h: 5.4, d: 4.6, mat: bldgMatA, helipad: false },
          { x: 11.2,  z: -10, w: 3.6, h: 5.0, d: 4.2, mat: bldgMatB, helipad: false },
          { x: 10.6,  z: 1,   w: 3.2, h: 3.6, d: 3.8, mat: bldgMatA, helipad: true },
          { x: 11.5,  z: 11,  w: 3.9, h: 4.4, d: 4.2, mat: bldgMatB, helipad: false },
        ];
        for (const s of bldgSpecs) {
          const tower = new THREE.Mesh(new THREE.BoxGeometry(s.w, s.h, s.d), s.mat);
          tower.position.set(s.x, s.h * 0.5, s.z);
          chunk.add(tower);
          const roof = new THREE.Mesh(new THREE.BoxGeometry(s.w * 0.94, 0.14, s.d * 0.94), s.helipad ? helipadMat : roofConcreteMat);
          roof.position.set(s.x, s.h + 0.07, s.z);
          chunk.add(roof);
          if (!s.helipad) {
            const ac = new THREE.Mesh(new THREE.BoxGeometry(s.w * 0.35, 0.45, s.d * 0.32), acUnitMat);
            ac.position.set(s.x + 0.4, s.h + 0.32, s.z - 0.3);
            const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 1.4, 5), steelMat);
            antenna.position.set(s.x - 0.6, s.h + 0.75, s.z + 0.5);
            const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 6), hazardRedMat);
            beacon.position.set(s.x - 0.6, s.h + 1.48, s.z + 0.5);
            chunk.add(ac, antenna, beacon);
          }
          const trim = new THREE.Mesh(new THREE.BoxGeometry(s.w + 0.12, 0.16, s.d + 0.12), Math.abs(s.z) % 2 === 0 ? neonCyanMat : neonMagentaMat);
          trim.position.set(s.x, s.h - 0.15, s.z);
          chunk.add(trim);
          this.neonTrimMeshes.push(trim);
        }
        // 高架橋鋼構橫跨標誌與兩側路燈
        const gantryL = new THREE.Mesh(new THREE.BoxGeometry(0.35, 2.2, 0.35), steelMat);
        gantryL.position.set(-6.4, 1.1, 0);
        const gantryR = gantryL.clone();
        gantryR.position.x = 6.4;
        const gantryBeam = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.25, 0.32), steelMat);
        gantryBeam.position.set(0, 2.15, 0);
        chunk.add(gantryL, gantryR, gantryBeam);
        for (let lz = -15; lz <= 15; lz += 6) {
          for (const lx of [-5.8, 5.8]) {
            const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.2, 5), roofConcreteMat);
            pole.position.set(lx, 0.6, lz);
            const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 6), lampMat);
            bulb.position.set(lx, 1.25, lz);
            chunk.add(pole, bulb);
          }
        }
        for (const [tx, tz] of [[-8.2, -13], [-8.0, -7], [-8.4, 3], [8.1, -14], [8.3, -4], [7.9, 6]]) {
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.6, 5), trunkMat);
          trunk.position.set(tx, 0.3, tz);
          const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(0.68, 0), treeMat);
          crown.position.set(tx, 1.05, tz);
          chunk.add(trunk, crown);
        }
      } else if (stageKey === 'skyfort') {
        // 第 2 關：萬米高空超巨型空中要塞（艦橋防空雷達塔、發光反重力渦輪圓環、彈射甲板導引燈）
        for (const [tx, tz] of [[-10.8, -10], [-10.8, 6], [10.8, -6], [10.8, 10]]) {
          const pylon = new THREE.Mesh(new THREE.BoxGeometry(3.0, 2.6, 4.8), navalMat);
          pylon.position.set(tx, 1.3, tz);
          const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 1.8, 6), steelMat);
          mast.position.set(tx, 3.4, tz - 1.0);
          const dish = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.22, 0.32), acUnitMat);
          dish.position.set(tx, 4.2, tz - 1.0);
          const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.12, 8, 18), neonCyanMat);
          ring.rotation.x = Math.PI / 2;
          ring.position.set(tx, 2.7, tz + 0.8);
          chunk.add(pylon, mast, dish, ring);
        }
        // 甲板兩側發光彈射導引燈柱
        for (let gz = -14; gz <= 14; gz += 7) {
          for (const gx of [-6.8, 6.8]) {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 2.6), steelMat);
            rail.position.set(gx, 0.18, gz);
            const strip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 2.2), neonCyanMat);
            strip.position.set(gx, 0.38, gz);
            chunk.add(rail, strip);
          }
        }
      } else if (stageKey === 'desert') {
        // 第 3 關：寫實沙漠軍事基地（拱頂強化機堡、輸油管線連接儲油槽、通訊雷達塔與岩層沙丘）
        for (const [bx, bz] of [[-11.2, -10], [-10.6, 6], [11.0, -5], [10.8, 10]]) {
          const base = new THREE.Mesh(new THREE.BoxGeometry(4.0, 1.3, 5.2), bunkerMat);
          base.position.set(bx, 0.65, bz);
          const arch = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 5.0, 10, 1, false, 0, Math.PI), bunkerMat);
          arch.rotation.z = Math.PI / 2;
          arch.rotation.y = Math.PI / 2;
          arch.position.set(bx, 1.25, bz);
          const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 2.8, 6), steelMat);
          tower.position.set(bx + (bx < 0 ? 1.8 : -1.8), 1.4, bz - 1.6);
          const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 6), hazardRedMat);
          beacon.position.set(bx + (bx < 0 ? 1.8 : -1.8), 2.85, bz - 1.6);
          chunk.add(base, arch, tower, beacon);
        }
        for (const [ox, oz] of [[-8.6, -2.5], [-8.6, 0.8], [8.8, -11], [8.8, -7.8]]) {
          const silo = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1.9, 14), siloMat);
          silo.position.set(ox, 0.95, oz);
          const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.05, 0.25, 14), roofConcreteMat);
          cap.position.set(ox, 2.0, oz);
          chunk.add(silo, cap);
        }
        // 連接儲油槽的高架輸油管
        for (const [px, pz] of [[-8.6, -0.85], [8.8, -9.4]]) {
          const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 3.6, 8), steelMat);
          pipe.rotation.x = Math.PI / 2;
          pipe.position.set(px, 1.2, pz);
          chunk.add(pipe);
        }
        for (const [rx, rz] of [[-12.0, 14], [12.0, 3]]) {
          const mesa = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 2.8, 1.8, 7), sandMat);
          mesa.position.set(rx, 0.9, rz);
          chunk.add(mesa);
        }
      } else if (stageKey === 'maglev') {
        // 第 4 關：賽博龐克高空磁浮軌道（兩側發光玻璃摩天塔＋全息廣告看板＋跨軌磁浮龍門架）
        const cyberMat = m.cyberBldg;
        for (const [mx, mz, isCyan] of [[-11.2, -12, true], [-10.8, 4, false], [11.2, -4, false], [10.8, 12, true]]) {
          const tower = new THREE.Mesh(new THREE.BoxGeometry(3.4, 6.0, 3.8), cyberMat);
          tower.position.set(mx, 3.0, mz);
          const holo = new THREE.Mesh(new THREE.BoxGeometry(3.55, 0.22, 3.95), isCyan ? neonCyanMat : neonMagentaMat);
          holo.position.set(mx, 5.5, mz);
          const billboard = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.4, 2.4), isCyan ? neonMagentaMat : neonCyanMat);
          billboard.position.set(mx + (mx < 0 ? 1.85 : -1.85), 3.6, mz);
          chunk.add(tower, holo, billboard);
        }
        // 跨軌道磁浮高壓供電龍門架
        for (const gz of [-8, 8]) {
          const colL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 2.8, 0.45), steelMat);
          colL.position.set(-7.6, 1.4, gz);
          const colR = colL.clone();
          colR.position.x = 7.6;
          const arch = new THREE.Mesh(new THREE.BoxGeometry(15.6, 0.28, 0.45), steelMat);
          arch.position.set(0, 2.75, gz);
          const neonBar = new THREE.Mesh(new THREE.BoxGeometry(14.8, 0.1, 0.14), gz < 0 ? neonCyanMat : neonMagentaMat);
          neonBar.position.set(0, 2.55, gz + 0.25);
          chunk.add(colL, colR, arch, neonBar);
        }
      } else if (stageKey === 'ocean') {
        // 第 5 關：太平洋海上航空母艦艦隊（護衛神盾驅逐艦＋防空雷達艦島＋海上補給浮台與警示燈）
        const deckLineMat = m.deckLine;
        for (const [ox, oz] of [[-11.2, -9], [-10.6, 8], [11.2, -4], [10.8, 12]]) {
          // 護衛艦船身＋斜角艦首＋神盾艦橋＋旋轉雷達桅杆
          const hull = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 7.6), navalMat);
          hull.position.set(ox, 0.45, oz);
          const deckStripe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 6.2), deckLineMat);
          deckStripe.position.set(ox, 0.93, oz);
          const bridge = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.5, 2.4), steelMat);
          bridge.position.set(ox + (ox < 0 ? -0.35 : 0.35), 1.45, oz - 0.6);
          const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 1.8, 6), acUnitMat);
          mast.position.set(ox + (ox < 0 ? -0.35 : 0.35), 2.85, oz - 0.8);
          const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 6), hazardRedMat);
          beacon.position.set(ox + (ox < 0 ? -0.35 : 0.35), 3.78, oz - 0.8);
          chunk.add(hull, deckStripe, bridge, mast, beacon);
        }
      } else if (stageKey === 'volcano') {
        // 第 6 關：火山熔岩地熱工廠（層狀玄武岩柱＋地熱抽氣管線＋冷卻塔＋熾熱岩漿環）
        const basaltMat = m.basalt;
        const lavaMat = m.lava;
        for (const [vx, vz] of [[-11.2, -10], [-10.2, 5], [11.0, -4], [10.6, 11]]) {
          const rock = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 2.6, 3.8, 7), basaltMat);
          rock.position.set(vx, 1.9, vz);
          const subRock = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.5, 2.2, 6), basaltMat);
          subRock.position.set(vx * 0.85, 1.1, vz + 1.8);
          const glow = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.22, 6, 12), lavaMat);
          glow.rotation.x = Math.PI / 2;
          glow.position.set(vx * 0.85, 0.15, vz + 1.8);
          const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 3.4, 8), steelMat);
          pipe.rotation.z = Math.PI / 2;
          pipe.position.set(vx * 0.78, 1.4, vz - 1.2);
          const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 6), lavaMat);
          beacon.position.set(vx, 3.9, vz);
          chunk.add(rock, subRock, glow, pipe, beacon);
        }
      } else if (stageKey === 'glacier') {
        // 第 7 關：極地冰川破冰基地（深藍冰晶主副山脊＋核動力鋼構棧橋＋雷達圓頂與警示紅燈）
        const iceMat = m.ice;
        for (const [gx, gz] of [[-11.4, -11], [-10.4, 6], [11.2, -6], [10.8, 10]]) {
          const spire = new THREE.Mesh(new THREE.ConeGeometry(1.9, 4.6, 5), iceMat);
          spire.position.set(gx, 2.3, gz);
          const sideSpire = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.6, 5), iceMat);
          sideSpire.position.set(gx * 0.84, 1.3, gz + 1.5);
          const dome = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8), siloMat);
          dome.position.set(gx * 0.78, 0.55, gz - 1.6);
          const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 6), hazardRedMat);
          beacon.position.set(gx * 0.78, 1.55, gz - 1.6);
          const pier = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.35, 1.4), steelMat);
          pier.position.set(gx * 0.72, 0.2, gz);
          chunk.add(spire, sideSpire, dome, beacon, pier);
        }
      } else {
        // 第 8 關：黑洞邊緣星際戰艦墳場（破損星艦龍骨肋條殘骸＋發光方尖碑＋能量水晶簇）
        for (const [ax, az, isCyan] of [[-11.2, -10, true], [-10.5, 6, false], [11.2, -6, false], [10.6, 10, true]]) {
          const hullWreck = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.4, 5.4), alienMat);
          hullWreck.position.set(ax, 1.2, az);
          hullWreck.rotation.set(0.18, 0.35, -0.22);
          const rib = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.16, 6, 12, Math.PI), steelMat);
          rib.position.set(ax, 1.5, az + 0.8);
          rib.rotation.y = 0.4;
          const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.82, 0), isCyan ? neonCyanMat : neonMagentaMat);
          crystal.position.set(ax, 2.7, az);
          const smallCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), isCyan ? neonMagentaMat : neonCyanMat);
          smallCrystal.position.set(ax + (ax < 0 ? 1.2 : -1.2), 1.4, az - 1.4);
          chunk.add(hullWreck, rib, crystal, smallCrystal);
        }
      }

      chunk.position.z = (i - 1) * WORLD.CHUNK_LENGTH;
      this.scene.add(chunk);
      this.chunks.push(chunk);
    }
  }

  applyTheme(theme) {
    this.currentTheme = theme;
    const isNight = theme === 'night';
    const sk = this.currentStageKey;

    // 經典街機彈幕視覺規範：壓低地面明度（比空中戰機與子彈暗 35%~45%），確保在任何關卡都能一眼看清子彈
    if (sk === 'city') {
      this.groundMat.color.setHex(isNight ? 0x2b3957 : 0x6f8096);
    } else if (sk === 'skyfort') {
      this.groundMat.color.setHex(isNight ? 0x3b5375 : 0x637c99);
    } else if (sk === 'desert') {
      this.groundMat.color.setHex(isNight ? 0x544230 : 0x8c7356);
    } else if (sk === 'maglev') {
      this.groundMat.color.setHex(isNight ? 0x4a5578 : 0x697696);
    } else if (sk === 'ocean') {
      // 太平洋海上航空母艦艦隊：沉穩深邃海軍藍，彈幕清晰突出
      this.groundMat.color.setHex(isNight ? 0x263b57 : 0x567494);
    } else if (sk === 'volcano') {
      this.groundMat.color.setHex(isNight ? 0x52342c : 0x855f52);
    } else if (sk === 'glacier') {
      // 極地冰川壓成深邃冷冽冰藍，徹底解決白雪刺眼導致看不到子彈的問題
      this.groundMat.color.setHex(isNight ? 0x364f6e : 0x5c7c9e);
    } else {
      // blackhole 保持高對比深邃星際暗紫
      this.groundMat.color.setHex(isNight ? 0x3c3259 : 0x605482);
    }

    for (const bm of this.bldgMaterials) {
      bm.emissiveIntensity = isNight ? 1.45 : 0.3;
    }
    for (const trim of this.neonTrimMeshes) {
      trim.visible = isNight;
    }
  }

  update(dt) {
    const totalSpan = WORLD.CHUNK_LENGTH * WORLD.CHUNK_COUNT;
    for (const c of this.chunks) {
      c.position.z += WORLD.SCROLL_SPEED * dt;
      if (c.position.z > WORLD.CHUNK_LENGTH * 1.5) {
        c.position.z -= totalSpan;
      }
    }
  }
}

/* ================== 遊戲主控制器 ================== */

class SkyThunderGame {
  constructor() {
    this.container = document.getElementById('canvas-container');
    this.state = 'menu'; // 'menu' | 'playing' | 'paused' | 'gameover' | 'clear'
    this.twoPlayerMode = false;
    this.cityTheme = 'day'; // 預設為日間寫實模式
    this.difficultyId = 'normal'; // 'easy' | 'normal' | 'hard'
    this.currentStageIdx = 0; // 0..7
    this.campaignLoadout = null; // 紀錄通關後繼承至下一關的武器與分數狀態
    this.autoNextTimer = null; // 第 1~7 關短暫顯示分數後自動跳轉下一關計時器
    this.selectedFighterId = FIGHTER_ROSTER[0].id;
    this.elapsed = 0;
    this.hintTimer = 0;

    this.keys = new Set();
    this.pointerActive = false;
    this.pointerId = null;
    this.lastPointerX = 0;
    this.lastPointerY = 0;

    this._initThree();
    this.audio = new AudioEngine();
    this.fx = new FXManager(this.scene);
    this.terrain = new TerrainManager(this.scene);
    this.weapons = new WeaponSystem(this.scene, this.audio, this.fx);

    this.p1 = new PlayerFighter(this.scene, '1p', false, this.selectedFighterId);
    this.p2 = new PlayerFighter(this.scene, '2p', true, 'berkut_2p');
    this.players = [this.p1, this.p2];

    this.director = new EnemyDirector(this.scene, this.weapons, this.fx, this.audio);

    // 預先綁定主迴圈回呼函式，避免每秒 60 次重複建立閉包與物件造成 GC 微頓
    this._onEnemyHit = (target, owner, killed) => {
      if (killed) {
        this.director.handleEnemyKilled(target, owner);
      } else {
        this.audio.playHit();
      }
    };
    this._onPlayerHit = (hitPlayer) => {
      hitPlayer.onHit(this.fx, this.audio);
      this.weapons.hidePlayerPlasma(hitPlayer.id);
    };
    this._onPlayerPickup = (picker, pickup) => {
      picker.applyPickup(pickup);
      this.audio.playPickup(pickup.kind !== 'MEDAL');
    };
    this._directorCallbacks = {
      onBossWarning: (stageCfg) => {
        if (this.ui.warningSub) this.ui.warningSub.textContent = stageCfg.bossSubtitle;
        if (this.ui.bossName) this.ui.bossName.textContent = stageCfg.bossName;
        this.ui.warningBanner.classList.remove('hidden');
      },
      onWarningEnd: () => {
        this.ui.warningBanner.classList.add('hidden');
        this.ui.bossHud.classList.remove('hidden');
      },
      onBossDefeated: () => {
        this.ui.bossHud.classList.add('hidden');
        window.setTimeout(() => {
          if (this.state === 'playing') this._endGame(true);
        }, 1600);
      },
    };

    this._initFighterSelector();
    this._bindUI();
    this._bindInput();

    this.lastTime = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _initThree() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1629);
    // 移除全域遠景霧氣，保持各關卡地形與建築清晰銳利
    this.scene.fog = null;

    // 2.5D 固定斜角俯視鏡頭（Y 高處往 -Z 前方微傾）
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(44, w / h, 0.5, 140);
    this.baseCamPos = new THREE.Vector3(0, 35.5, 14.5);
    this.camLookAt = new THREE.Vector3(0, 0, -2.2);
    this.camera.position.copy(this.baseCamPos);
    this.camera.lookAt(this.camLookAt);

    const dpr = window.devicePixelRatio || 1;
    // 高 DPI 手機端本身像素密度極高，關閉 MSAA 抗鋸齒可讓 GPU 渲染速度大幅提升且維持銳利
    this.renderer = new THREE.WebGLRenderer({ antialias: dpr <= 1.25, powerPreference: 'high-performance' });
    // 鎖定最佳像素比上限 1.35（手機端效能最大化且畫面保持清晰細膩）
    this.renderer.setPixelRatio(Math.min(dpr, 1.35));
    this.renderer.setSize(w, h);
    // 關閉昂貴的全場即時 ShadowMap（改由空中戰機零耗能投影陰影與 PBR 環境光展現立體感，確保手機滿血 60 FPS）
    this.renderer.shadowMap.enabled = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.container.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // 環境光與主方向光（支援夜間霓虹／日間陽光即時切換）
    this.hemiLight = new THREE.HemisphereLight(0x88b8ff, 0x161f38, 0.75);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xcbe2ff, 1.15);
    this.dirLight.position.set(14, 28, 12);
    this.dirLight.castShadow = false;
    this.scene.add(this.dirLight);

    this._handleResize();
    window.addEventListener('resize', () => this._handleResize());
  }

  _handleResize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const aspect = w / h;
    this.camera.aspect = aspect;

    // 確保窄螢幕手機直立時仍能完整看到左右邏輯邊界 [-10.5, 10.5]
    const targetHalfWidth = 11.4;
    const fovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const minDistForWidth = targetHalfWidth / (Math.tan(fovRad / 2) * Math.max(0.45, aspect));
    const scaleFactor = Math.max(1.0, minDistForWidth / 38.5);
    this.baseCamPos.set(0, 35.5 * scaleFactor, 14.5 * scaleFactor);

    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  /* ================== 3 架戰機選擇器初始化 ================== */

  _initFighterSelector() {
    const container = document.getElementById('fighter-cards');
    const detailName = document.getElementById('fighter-detail-name');
    const detailWeapon = document.getElementById('fighter-detail-weapon');
    const statSpeed = document.getElementById('stat-speed');
    const statPower = document.getElementById('stat-power');
    const statArea = document.getElementById('stat-area');

    const updateDetail = (spec) => {
      detailName.textContent = `${spec.code} ${spec.name}（${spec.role}）`;
      detailWeapon.textContent = `初始：${spec.weaponLabel}｜💣×${spec.startBombs}`;
      detailWeapon.className = `weapon-badge weapon-${spec.defaultWeapon}`;
      statSpeed.style.width = `${spec.stats.speed}%`;
      statPower.style.width = `${spec.stats.power}%`;
      statArea.style.width = `${spec.stats.area}%`;
    };

    FIGHTER_ROSTER.forEach((spec, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `fighter-card${idx === 0 ? ' selected' : ''}`;
      btn.dataset.fighter = spec.id;

      const img = document.createElement('img');
      img.src = `assets/fighter_${spec.id}.jpg`;
      img.onerror = () => {
        img.onerror = null;
        img.src = renderFighterPreviewToDataURL(spec.id);
      };
      img.alt = `${spec.code} ${spec.name}`;

      const code = document.createElement('div');
      code.className = 'fighter-card-code';
      code.textContent = spec.code;

      const name = document.createElement('div');
      name.className = 'fighter-card-name';
      name.textContent = spec.name;

      btn.append(img, code, name);
      btn.addEventListener('click', () => {
        this.audio.init();
        this.audio.playSelect();
        this.selectedFighterId = spec.id;
        container.querySelectorAll('.fighter-card').forEach((el) => {
          el.classList.toggle('selected', el.dataset.fighter === spec.id);
        });
        updateDetail(spec);
      });
      container.appendChild(btn);
    });

    updateDetail(FIGHTER_ROSTER[0]);
  }

  /* ================== UI 綁定與模式切換 ================== */

  _bindUI() {
    this.ui = {
      hud: document.getElementById('hud'),
      menu: document.getElementById('menu-overlay'),
      pause: document.getElementById('pause-overlay'),
      result: document.getElementById('result-overlay'),
      p2Hud: document.getElementById('p2-hud'),
      p1Score: document.getElementById('p1-score'),
      p1Lives: document.getElementById('p1-lives'),
      p1Bombs: document.getElementById('p1-bombs'),
      p1Weapon: document.getElementById('p1-weapon-badge'),
      p1Sub: document.getElementById('p1-sub-badge'),
      p2Score: document.getElementById('p2-score'),
      p2Lives: document.getElementById('p2-lives'),
      p2Bombs: document.getElementById('p2-bombs'),
      p2Weapon: document.getElementById('p2-weapon-badge'),
      p2Sub: document.getElementById('p2-sub-badge'),
      bombBtn: document.getElementById('btn-bomb'),
      bombBtnCount: document.getElementById('bomb-btn-count'),
      bossHud: document.getElementById('boss-hud'),
      bossName: document.getElementById('boss-name'),
      bossHpFill: document.getElementById('boss-hp-fill'),
      bossPhaseTag: document.getElementById('boss-phase-tag'),
      warningBanner: document.getElementById('warning-banner'),
      warningSub: document.getElementById('warning-sub'),
      touchHint: document.getElementById('touch-hint'),
      aiBoostHint: document.getElementById('ai-boost-hint'),
      btnNextStage: document.getElementById('btn-next-stage'),
      btnRetry: document.getElementById('btn-retry'),
      btnBackMenu: document.getElementById('btn-back-menu'),
      btnMute: document.getElementById('btn-mute'),
      btnPauseMute: document.getElementById('btn-pause-mute'),
      resultTitle: document.getElementById('result-title'),
      resultBadge: document.getElementById('result-badge'),
      campaignClearBanner: document.getElementById('campaign-clear-banner'),
      campaignRank: document.getElementById('campaign-rank'),
      campaignClearDesc: document.getElementById('campaign-clear-desc'),
      resultP1: document.getElementById('result-p1-score'),
      resultP2Row: document.getElementById('result-p2-row'),
      resultP2: document.getElementById('result-p2-score'),
      resultTotal: document.getElementById('result-total-score'),
    };

    // 1P / 2P 模式切換（首頁與暫停選單同步）
    const modeButtons = [
      document.getElementById('mode-1p-start'),
      document.getElementById('mode-2p-start'),
      document.getElementById('mode-1p-pause'),
      document.getElementById('mode-2p-pause'),
    ];
    modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.init();
        this.audio.playSelect();
        this.setTwoPlayerMode(btn.dataset.mode === '2p');
      });
    });

    // 夜間霓虹都市 / 日間寫實都市切換
    const themeButtons = [
      document.getElementById('theme-night-start'),
      document.getElementById('theme-day-start'),
      document.getElementById('theme-night-pause'),
      document.getElementById('theme-day-pause'),
    ];
    themeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.init();
        this.audio.playSelect();
        this.setCityTheme(btn.dataset.theme);
      });
    });
    this.setCityTheme(this.cityTheme);

    // 4 大關卡選擇
    document.querySelectorAll('.toggle-btn[data-stage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.init();
        this.audio.playSelect();
        this.currentStageIdx = Number(btn.dataset.stage) || 0;
        document.querySelectorAll('.toggle-btn[data-stage]').forEach((el) => {
          el.classList.toggle('active', Number(el.dataset.stage) === this.currentStageIdx);
        });
        this.terrain.setStage(STAGES[this.currentStageIdx].key, this.cityTheme);
      });
    });

    // 3 階段難度選擇（同步更新 2P AI 主動強度提示）
    document.querySelectorAll('.toggle-btn[data-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.init();
        this.audio.playSelect();
        this.setDifficulty(btn.dataset.diff);
      });
    });
    this.setDifficulty(this.difficultyId);

    document.getElementById('btn-start').addEventListener('click', () => {
      // 若剛通關上一關且選擇的是緊接著的下一關，自動保留武器與分數進度
      const canContinue =
        this.campaignLoadout &&
        this.campaignLoadout.nextStageIdx === this.currentStageIdx &&
        this.campaignLoadout.fighterId === this.selectedFighterId;
      this.startGame(Boolean(canContinue));
    });
    document.getElementById('btn-resume').addEventListener('click', () => this.resumeGame());
    document.getElementById('btn-restart-pause').addEventListener('click', () => {
      this.campaignLoadout = null;
      this.startGame(false);
    });
    document.getElementById('btn-menu-pause').addEventListener('click', () => this.showMenu());
    document.getElementById('btn-retry').addEventListener('click', () => {
      this.campaignLoadout = null;
      // 若剛全破第 8 關，點擊重新挑戰則從第 1 關全新開局，避免無限重複第 8 關
      if (this.state === 'clear' && this.currentStageIdx >= STAGES.length - 1) {
        this.currentStageIdx = 0;
        this._syncStageButtons();
      }
      this.startGame(false);
    });
    document.getElementById('btn-next-stage').addEventListener('click', () => {
      this.currentStageIdx = Math.min(STAGES.length - 1, this.currentStageIdx + 1);
      this._syncStageButtons();
      this.startGame(true);
    });
    document.getElementById('btn-back-menu').addEventListener('click', () => this.showMenu());

    document.getElementById('btn-pause').addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.state === 'playing') this.pauseGame();
      else if (this.state === 'paused') this.resumeGame();
    });

    const toggleMute = (e) => {
      e.stopPropagation();
      this.audio.init();
      const muted = this.audio.toggleMute();
      this.ui.btnMute.textContent = muted ? '🔇' : '🔊';
      this.ui.btnPauseMute.textContent = muted ? '音效：已靜音' : '音效：開啟';
    };
    this.ui.btnMute.addEventListener('click', toggleMute);
    this.ui.btnPauseMute.addEventListener('click', toggleMute);

    // 右下角集束炸彈鈕（同時綁定 pointerdown 以消除手機 300ms 延遲）
    this.ui.bombBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (this.state === 'playing') {
        this.weapons.launchBomb(this.p1);
      }
    });
  }

  setTwoPlayerMode(enabled) {
    this.twoPlayerMode = enabled;
    document.querySelectorAll('.toggle-btn[data-mode]').forEach((btn) => {
      const is2p = btn.dataset.mode === '2p';
      btn.classList.toggle('active', is2p === enabled);
    });
    this.ui.p2Hud?.classList.toggle('hidden', true);

    // 若已在遊戲或暫停中即時切換 2P 友軍
    if (this.state === 'playing' || this.state === 'paused') {
      if (enabled && this.p2.lives <= 0) {
        this.p2.reset(true);
      } else {
        this.p2.setEnabled(enabled);
      }
      if (!enabled) {
        this.weapons.hidePlayerPlasma('2p');
      }
    }
  }

  setDifficulty(diffId) {
    this.difficultyId = DIFFICULTY_CFG[diffId] ? diffId : 'normal';
    const cfg = DIFFICULTY_CFG[this.difficultyId];
    document.querySelectorAll('.toggle-btn[data-diff]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.diff === this.difficultyId);
    });
    if (this.ui.aiBoostHint) {
      this.ui.aiBoostHint.textContent = `2P AI：${cfg.ai.label}`;
    }
  }

  setCityTheme(theme) {
    this.cityTheme = theme;
    const isNight = theme === 'night';
    document.querySelectorAll('.toggle-btn[data-theme]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.theme === theme);
    });

    this.scene.background.setHex(isNight ? 0x050918 : 0x0b1629);
    if (this.scene.fog) this.scene.fog.color.setHex(isNight ? 0x050918 : 0x0b1629);
    this.hemiLight.color.setHex(isNight ? 0x6ea6f5 : 0xa3c8eb);
    this.hemiLight.groundColor.setHex(isNight ? 0x120c24 : 0x1f2d24);
    this.hemiLight.intensity = isNight ? 0.56 : 0.78;
    this.dirLight.color.setHex(isNight ? 0xb4d0f5 : 0xf2e8d5);
    this.dirLight.intensity = isNight ? 0.92 : 1.12;
    this.terrain.applyTheme(theme);
  }

  /* ================== 全螢幕相對觸控拖曳 + 滑鼠 + 鍵盤控制 ================== */

  _bindInput() {
    const shell = document.getElementById('game-shell');

    // 相對觸控拖曳（Touch Drag Offset）：在任意空白區滑動即可控制 1P，完全不遮擋戰機
    shell.addEventListener('pointerdown', (e) => {
      if (this.state !== 'playing') return;
      if (e.target.closest('button')) return;
      this.audio.init();
      this.pointerActive = true;
      this.pointerId = e.pointerId;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.pointerActive || e.pointerId !== this.pointerId || this.state !== 'playing') return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;

      // 依容器尺寸換算高靈敏度（手機單手拇指輕滑約半個螢幕範圍即可涵蓋全戰場）
      const rect = shell.getBoundingClientRect();
      const worldSpanX = (WORLD.MAX_X - WORLD.MIN_X) * 1.9;
      const worldSpanZ = (WORLD.MAX_Z - WORLD.MIN_Z) * 1.75;
      this.p1.targetX += (dx / Math.max(220, rect.width)) * worldSpanX;
      this.p1.targetZ += (dy / Math.max(360, rect.height)) * worldSpanZ;
    });

    const endPointer = (e) => {
      if (e.pointerId === this.pointerId) {
        this.pointerActive = false;
        this.pointerId = null;
      }
    };
    window.addEventListener('pointerup', endPointer);
    window.addEventListener('pointercancel', endPointer);

    // 鍵盤控制（桌面測試友善）
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      this.keys.add(code);

      if (code === 'Space' && this.state === 'playing') {
        e.preventDefault();
        this.weapons.launchBomb(this.p1);
      } else if (code === 'KeyP' || code === 'Escape') {
        if (this.state === 'playing') this.pauseGame();
        else if (this.state === 'paused') this.resumeGame();
      } else if (code === 'KeyM') {
        this.audio.init();
        const muted = this.audio.toggleMute();
        this.ui.btnMute.textContent = muted ? '🔇' : '🔊';
        this.ui.btnPauseMute.textContent = muted ? '音效：已靜音' : '音效：開啟';
      } else if (this.state === 'playing') {
        // 開發與測試快捷鍵：1/2/3 切換紅/藍/紫主武器，Shift+B 直接跳至雙足步行坦克 Boss 戰
        if (code === 'Digit1') this.p1.weaponType = WEAPON_TYPES.RED;
        if (code === 'Digit2') this.p1.weaponType = WEAPON_TYPES.BLUE;
        if (code === 'Digit3') this.p1.weaponType = WEAPON_TYPES.PURPLE;
        if (code === 'KeyB' && e.shiftKey && !this.director.bossSpawned) {
          this.director.jumpToBoss();
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
  }

  /* ================== 遊戲流程狀態切換 ================== */

  _syncStageButtons() {
    document.querySelectorAll('.toggle-btn[data-stage]').forEach((el) => {
      el.classList.toggle('active', Number(el.dataset.stage) === this.currentStageIdx);
    });
  }

  startGame(keepProgress = false) {
    if (this.autoNextTimer) {
      window.clearTimeout(this.autoNextTimer);
      this.autoNextTimer = null;
    }
    this.audio.setSuspended(false);
    this.audio.init();
    this.weapons.reset();
    this.fx.reset();

    const stageCfg = STAGES[this.currentStageIdx] || STAGES[0];
    const diffCfg = DIFFICULTY_CFG[this.difficultyId] || DIFFICULTY_CFG.normal;
    this.terrain.setStage(stageCfg.key, this.cityTheme);
    // 開始遊玩當下才在背景靜默預載「下一關」1 張貼圖，絕不與開局搶頻寬
    const nextStageCfg = STAGES[this.currentStageIdx + 1];
    if (nextStageCfg) {
      window.setTimeout(() => this.terrain.preloadStageByKey(nextStageCfg.key), 1500);
    }
    this.director.reset(stageCfg, diffCfg);

    if (!keepProgress) {
      this.campaignLoadout = null;
      this.p1.reset(true, this.selectedFighterId);
      // 2P 固定使用獨立專屬前掠翼王牌機 YF-24 銀翼蒼鷹
      this.p2.reset(this.twoPlayerMode, 'berkut_2p');
    } else {
      // 進入下一關完整保留 1P / 2P 武器種類、等級、副武器與累積分數，並恢復機體狀態
      const saved = this.campaignLoadout;
      if (saved && saved.fighterId === this.selectedFighterId) {
        this.p1.weaponType = saved.p1.weaponType;
        this.p1.weaponLevel = saved.p1.weaponLevel;
        this.p1.subType = saved.p1.subType;
        this.p1.subLevel = saved.p1.subLevel;
        this.p1.score = saved.p1.score;
        this.p1.lives = Math.max(saved.p1.lives, 1);
        this.p1.bombs = Math.max(saved.p1.bombs, 3);
      }
      this.p1.enabled = true;
      this.p1.alive = true;
      this.p1.lives = Math.max(this.p1.lives, 1);
      this.p1.bombs = Math.max(this.p1.bombs, 3);
      this.p1.respawnTimer = 0;
      this.p1.bombCooldown = 0;
      this.p1.mainCooldown = 0;
      this.p1.subCooldown = 0;
      this.p1.x = this.twoPlayerMode ? -1.8 : 0;
      this.p1.z = 8.6;
      this.p1.targetX = this.p1.x;
      this.p1.targetZ = this.p1.z;
      this.p1.invulnTimer = 2.2;
      this.p1.mesh.visible = true;
      this.p1.shadow.visible = true;
      this.p1.mesh.position.set(this.p1.x, WORLD.AIR_Y, this.p1.z);

      if (this.twoPlayerMode) {
        if (saved && saved.p2) {
          this.p2.weaponType = saved.p2.weaponType;
          this.p2.weaponLevel = saved.p2.weaponLevel;
          this.p2.subType = saved.p2.subType;
          this.p2.subLevel = saved.p2.subLevel;
          this.p2.score = saved.p2.score;
        }
        this.p2.enabled = true;
        this.p2.alive = true;
        this.p2.lives = Math.max(this.p2.lives, 2);
        this.p2.bombs = Math.max(this.p2.bombs, 3);
        this.p2.respawnTimer = 0;
        this.p2.bombCooldown = 0;
        this.p2.x = 2.6;
        this.p2.z = 8.6;
        this.p2.targetX = 2.6;
        this.p2.targetZ = 8.6;
        this.p2.invulnTimer = 2.2;
        this.p2.mesh.visible = true;
        this.p2.shadow.visible = true;
        this.p2.mesh.position.set(this.p2.x, WORLD.AIR_Y, this.p2.z);
      } else {
        this.p2.setEnabled(false);
      }
      this.campaignLoadout = null;
    }
    if (!this.twoPlayerMode) {
      this.p1.x = 0;
      this.p1.targetX = 0;
    }

    this.state = 'playing';
    this.hintTimer = 5.5;
    this.ui.touchHint.textContent = `${stageCfg.title}（${diffCfg.name}）｜滑動閃避・Shift+B 跳至 Boss`;
    this.ui.touchHint.classList.remove('fade-out');
    this.ui.menu.classList.add('hidden');
    this.ui.pause.classList.add('hidden');
    this.ui.result.classList.add('hidden');
    this.ui.bossHud.classList.add('hidden');
    this.ui.warningBanner.classList.add('hidden');
    this.ui.hud.classList.remove('hidden');
    this.ui.p2Hud?.classList.add('hidden');

    this.audio.startBGM('stage');
    this._updateHUD();
  }

  pauseGame() {
    this.state = 'paused';
    this.pointerActive = false;
    this.audio.setSuspended(true);
    this.ui.pause.classList.remove('hidden');
  }

  resumeGame() {
    this.state = 'playing';
    this.ui.pause.classList.add('hidden');
    this.audio.setSuspended(false);
    this.lastTime = performance.now();
  }

  showMenu() {
    if (this.autoNextTimer) {
      window.clearTimeout(this.autoNextTimer);
      this.autoNextTimer = null;
    }
    this.state = 'menu';
    this.audio.setSuspended(false);
    this.audio.stopBGM();
    this.ui.hud.classList.add('hidden');
    this.ui.pause.classList.add('hidden');
    this.ui.result.classList.add('hidden');
    this.ui.menu.classList.remove('hidden');
  }

  _endGame(cleared) {
    if (this.autoNextTimer) {
      window.clearTimeout(this.autoNextTimer);
      this.autoNextTimer = null;
    }
    this.state = cleared ? 'clear' : 'gameover';
    this.pointerActive = false;
    this.audio.stopBGM();

    const stageCfg = STAGES[this.currentStageIdx] || STAGES[0];
    const hasNext = cleared && this.currentStageIdx < STAGES.length - 1;
    const nextStage = hasNext ? STAGES[this.currentStageIdx + 1] : null;
    const isCampaignComplete = cleared && !hasNext;
    const total = this.p1.score + (this.twoPlayerMode ? this.p2.score : 0);

    if (hasNext) {
      // 儲存通關當下的完整武裝與分數，自動接續至下一關
      this.campaignLoadout = {
        nextStageIdx: this.currentStageIdx + 1,
        fighterId: this.selectedFighterId,
        p1: {
          weaponType: this.p1.weaponType,
          weaponLevel: this.p1.weaponLevel,
          subType: this.p1.subType,
          subLevel: this.p1.subLevel,
          score: this.p1.score,
          lives: Math.max(1, this.p1.lives),
          bombs: Math.max(3, this.p1.bombs),
        },
        p2: {
          weaponType: this.p2.weaponType,
          weaponLevel: this.p2.weaponLevel,
          subType: this.p2.subType,
          subLevel: this.p2.subLevel,
          score: this.p2.score,
        },
      };
    } else {
      this.campaignLoadout = null;
    }

    this.ui.resultBadge.textContent = cleared
      ? hasNext
        ? `戰役進度 ${stageCfg.id} / ${STAGES.length}｜${stageCfg.shortName} CLEAR`
        : '🏆 CAMPAIGN COMPLETE — ALL 8 STAGES CONQUERED!'
      : `${stageCfg.shortName} MISSION FAILED`;
    this.ui.resultTitle.textContent = cleared
      ? hasNext
        ? `STAGE ${stageCfg.id} CLEAR!`
        : '全戰域制空制霸！'
      : 'GAME OVER';

    if (this.ui.campaignClearBanner) {
      if (hasNext) {
        // 第 1~7 關：顯示自動銜接下一關提示條，無需點擊按鈕
        this.ui.campaignClearBanner.classList.remove('hidden');
        this.ui.campaignRank.textContent = `NEXT ▸ STAGE ${nextStage.id}：${nextStage.shortName}`;
        this.ui.campaignClearDesc.textContent = '保留全部武器與分數，即將自動進入下一戰區...';
      } else if (isCampaignComplete) {
        // 第 8 關最終通關：呈現完整通關榮譽畫面
        this.ui.campaignClearBanner.classList.remove('hidden');
        const diffCfg = DIFFICULTY_CFG[this.difficultyId] || DIFFICULTY_CFG.normal;
        const fighter = FIGHTER_ROSTER.find((f) => f.id === this.selectedFighterId) || FIGHTER_ROSTER[0];
        const rank = total >= 120000 ? 'ACE RANK S+' : total >= 70000 ? 'ACE RANK S' : 'ACE RANK A';
        this.ui.campaignRank.textContent = `★ ${rank} ★`;
        this.ui.campaignClearDesc.textContent = `已連續制霸 1~8 關（都市前線 → 黑洞墳場）｜難度：${diffCfg.name}｜戰機：${fighter.code} ${fighter.name}`;
      } else {
        this.ui.campaignClearBanner.classList.add('hidden');
      }
    }

    // 第 1~7 關過關自動跳轉，不顯示任何手動按鈕；僅第 8 關全破或 Game Over 時顯示按鈕
    this.ui.btnNextStage.classList.add('hidden');
    this.ui.btnRetry.classList.toggle('hidden', hasNext);
    this.ui.btnBackMenu?.classList.toggle('hidden', hasNext);
    this.ui.btnRetry.textContent = isCampaignComplete ? '從第 1 關重新挑戰（NEW CAMPAIGN）' : '再次出擊';

    this.ui.resultP1.textContent = String(Math.floor(this.p1.score)).padStart(6, '0');
    this.ui.resultP2Row.classList.toggle('hidden', !this.twoPlayerMode);
    this.ui.resultP2.textContent = String(Math.floor(this.p2.score)).padStart(6, '0');
    this.ui.resultTotal.textContent = String(Math.floor(total)).padStart(6, '0');

    this.ui.result.classList.remove('hidden');

    if (hasNext) {
      // 短暫展示目前分數 2.6 秒後自動銜接下一關
      this.autoNextTimer = window.setTimeout(() => {
        this.autoNextTimer = null;
        if (this.state === 'clear') {
          this.currentStageIdx = Math.min(STAGES.length - 1, this.currentStageIdx + 1);
          this._syncStageButtons();
          this.startGame(true);
        }
      }, 2600);
    }
  }

  /* ================== Delta Time 主迴圈 ================== */

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));

    // 限制最大 dt 防止分頁切換時穿牆
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.state === 'playing') {
      this._updatePlaying(dt);
    } else if (this.state === 'menu') {
      // 主選單背景仍持續捲動地形增添臨場感
      this.terrain.update(dt * 0.65);
    }

    // 鏡頭震動（Screen Shake）
    if (this.fx.shakeIntensity > 0.01) {
      const s = this.fx.shakeIntensity;
      this.camera.position.set(
        this.baseCamPos.x + (Math.random() - 0.5) * s * 1.4,
        this.baseCamPos.y + (Math.random() - 0.5) * s * 0.6,
        this.baseCamPos.z + (Math.random() - 0.5) * s * 1.4
      );
    } else {
      this.camera.position.copy(this.baseCamPos);
    }
    this.camera.lookAt(this.camLookAt);

    this.renderer.render(this.scene, this.camera);
  }

  _updatePlaying(dt) {
    this.elapsed += dt;

    if (this.hintTimer > 0) {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) this.ui.touchHint.classList.add('fade-out');
    }

    // 1. 鍵盤移動控制 1P
    let kx = 0;
    let kz = 0;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) kx -= 1;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) kx += 1;
    if (this.keys.has('ArrowUp') || this.keys.has('KeyW')) kz -= 1;
    if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) kz += 1;
    if (kx !== 0 || kz !== 0) {
      const klen = Math.hypot(kx, kz);
      const spd = PLAYER_CFG.KEY_SPEED * (this.p1.spec.speedMult || 1.0);
      this.p1.targetX += (kx / klen) * spd * dt;
      this.p1.targetZ += (kz / klen) * spd * dt;
    }

    // 2. 滾動地形與粒子更新
    this.terrain.update(dt);
    this.fx.update(dt);

    // 3. 取得場上可攻擊目標（普通敵機 + Boss 可破壞部位）
    const targets = this.director.getTargets();

    // 4. 更新 1P 與 2P AI 友軍（2P AI 主動強度隨作戰難度動態強化）
    const diffCfg = DIFFICULTY_CFG[this.difficultyId] || DIFFICULTY_CFG.normal;
    this.p1.update(dt, this.elapsed);
    if (this.twoPlayerMode) {
      this.p2.updateAI(dt, this.p1, this.weapons.enemyBullets, this.weapons.pickups, targets, this.weapons, diffCfg.ai);
      this.p2.update(dt, this.elapsed);
    }

    // 5. 自動射擊（含紅火神、藍雷射、紫彎曲追蹤電漿、M/H 副武器）
    for (const pl of this.players) {
      if (!pl.enabled) continue;
      this.weapons.firePlayerWeapons(pl, dt, targets, this._onEnemyHit);
    }

    // 6. 更新子彈、集束炸彈、道具與碰撞偵測
    this.weapons.update(
      dt,
      this.players,
      targets,
      this._onEnemyHit,
      this._onPlayerHit,
      this._onPlayerPickup
    );

    // 7. 敵機波次導演與 Boss 更新
    this.director.update(dt, this.players, this._directorCallbacks);

    // 8. 檢查是否全軍覆沒（Game Over）
    const anyAliveOrRespawning =
      (this.p1.enabled && (this.p1.alive || this.p1.lives > 0)) ||
      (this.p2.enabled && (this.p2.alive || this.p2.lives > 0));
    if (!anyAliveOrRespawning) {
      this._endGame(false);
      return;
    }

    // 9. 更新 HUD 與 Boss 血條
    this._updateHUD();
  }

  _updateHUD() {
    if (!this._hudCache) this._hudCache = {};
    const c = this._hudCache;

    this._syncPlayerHud(this.p1, this.ui.p1Score, this.ui.p1Lives, this.ui.p1Bombs, this.ui.p1Weapon, this.ui.p1Sub);

    const bombTxt = String(this.p1.bombs);
    if (c.bombTxt !== bombTxt) {
      c.bombTxt = bombTxt;
      this.ui.bombBtnCount.textContent = bombTxt;
    }
    const bombDisabled = this.p1.bombs <= 0 || this.p1.bombCooldown > 0 || !this.p1.alive;
    if (c.bombDisabled !== bombDisabled) {
      c.bombDisabled = bombDisabled;
      this.ui.bombBtn.classList.toggle('disabled', bombDisabled);
    }

    if (this.director.boss && this.director.boss.alive) {
      const pct = `${(this.director.boss.getTotalHpRatio() * 100).toFixed(1)}%`;
      if (c.bossPct !== pct) {
        c.bossPct = pct;
        this.ui.bossHpFill.style.width = pct;
      }
      const label = this.director.boss.getStatusLabel();
      if (c.bossLabel !== label) {
        c.bossLabel = label;
        this.ui.bossPhaseTag.textContent = label;
      }
    }
  }

  _syncPlayerHud(pl, scoreEl, livesEl, bombsEl, weaponEl, subEl) {
    const c = this._hudCache;
    const scoreTxt = String(Math.floor(pl.score)).padStart(6, '0');
    if (c.scoreTxt !== scoreTxt) {
      c.scoreTxt = scoreTxt;
      scoreEl.textContent = scoreTxt;
    }
    const livesTxt = String(Math.max(0, pl.lives));
    if (c.livesTxt !== livesTxt) {
      c.livesTxt = livesTxt;
      livesEl.textContent = livesTxt;
    }
    const bombsTxt = String(pl.bombs);
    if (c.bombsTxt !== bombsTxt) {
      c.bombsTxt = bombsTxt;
      bombsEl.textContent = bombsTxt;
    }

    const wKey = `${pl.weaponType}_${pl.weaponLevel}`;
    if (c.wKey !== wKey) {
      c.wKey = wKey;
      const wName = pl.weaponType === WEAPON_TYPES.RED ? 'VULCAN' : pl.weaponType === WEAPON_TYPES.BLUE ? 'LASER' : 'PLASMA';
      weaponEl.textContent = `${wName} Lv${pl.weaponLevel}`;
      weaponEl.className = `weapon-badge weapon-${pl.weaponType}`;
    }

    const subKey = pl.subType !== 'none' ? `${pl.subType}${pl.subLevel}` : '';
    if (c.subKey !== subKey) {
      c.subKey = subKey;
      if (subKey) {
        subEl.classList.remove('hidden');
        subEl.textContent = subKey;
      } else {
        subEl.classList.add('hidden');
      }
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new SkyThunderGame();
});
