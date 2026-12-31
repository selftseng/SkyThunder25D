/**
 * SkyThunder 2.5D — Canvas 2D 程序化 PBR 美術貼圖與 16-bit 街機精靈系統
 * 包含：
 * 1. 金屬裝甲板 PBR 三貼圖（Albedo + Bump + Roughness）
 * 2. 寫實玻璃帷幕摩天大樓貼圖（顏色 + 夜間窗戶自發光 + 粗糙度）
 * 3. 屋頂停機坪（H）與高空飄浮雲層貼圖
 * 4. 8 幀 16-bit 街機像素爆炸精靈圖表（Sprite Sheet）
 * 5. 清晰發光字樣道具精靈（P / M / H / B / ★）
 * 6. 備用 2D 戰機俯視預覽圖（當外部立繪載入失敗時自動 fallback）
 */

import * as THREE from 'three';

/**
 * 產生金屬裝甲板程序化貼圖（含面板分線、鉚釘、漸層光影與警示條紋）
 */
export function createArmorTexture(baseHex, accentHex = '#ffffff', stripe = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 128, 128);
  grad.addColorStop(0, baseHex);
  grad.addColorStop(0.5, shadeColor(baseHex, 18));
  grad.addColorStop(1, shadeColor(baseHex, -22));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  // 裝甲板格線
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, 120, 120);
  ctx.beginPath();
  ctx.moveTo(64, 4);
  ctx.lineTo(64, 124);
  ctx.moveTo(4, 64);
  ctx.lineTo(124, 64);
  ctx.stroke();

  // 高光斜角邊緣
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(6, 6, 116, 116);

  // 四角鉚釘
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  const rivets = [
    [12, 12], [56, 12], [72, 12], [116, 12],
    [12, 56], [116, 56], [12, 72], [116, 72],
    [12, 116], [56, 116], [72, 116], [116, 116],
  ];
  for (const [rx, ry] of rivets) {
    ctx.fillRect(rx - 1.5, ry - 1.5, 3, 3);
  }

  // 裝飾塗裝條紋
  ctx.fillStyle = accentHex;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(10, 26, 108, 10);
  ctx.globalAlpha = 1;

  if (stripe) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(8, 96, 112, 18);
    ctx.clip();
    ctx.fillStyle = '#facc15';
    ctx.fillRect(8, 96, 112, 18);
    ctx.fillStyle = '#1e293b';
    for (let x = -20; x < 140; x += 20) {
      ctx.beginPath();
      ctx.moveTo(x, 96);
      ctx.lineTo(x + 10, 96);
      ctx.lineTo(x, 114);
      ctx.lineTo(x - 10, 114);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 產生 PBR 三貼圖（Albedo 顏色 + Bump 凹凸 + Roughness 粗糙度）
 */
export function createPBRArmorMaps(baseHex, accentHex = '#ffffff', stripe = false) {
  const map = createArmorTexture(baseHex, accentHex, stripe);

  const bCanvas = document.createElement('canvas');
  bCanvas.width = 128;
  bCanvas.height = 128;
  const bctx = bCanvas.getContext('2d');
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 128, 128);

  for (let y = 0; y < 128; y += 2) {
    const v = 122 + Math.floor(Math.random() * 14);
    bctx.fillStyle = `rgb(${v},${v},${v})`;
    bctx.fillRect(0, y, 128, 1);
  }
  bctx.strokeStyle = '#181818';
  bctx.lineWidth = 3;
  bctx.strokeRect(4, 4, 120, 120);
  bctx.beginPath();
  bctx.moveTo(64, 4);
  bctx.lineTo(64, 124);
  bctx.moveTo(4, 64);
  bctx.lineTo(124, 64);
  bctx.stroke();

  bctx.fillStyle = '#f0f0f0';
  const rivets = [
    [12, 12], [56, 12], [72, 12], [116, 12],
    [12, 56], [116, 56], [12, 72], [116, 72],
    [12, 116], [56, 116], [72, 116], [116, 116],
  ];
  for (const [rx, ry] of rivets) {
    bctx.fillRect(rx - 1.5, ry - 1.5, 3, 3);
  }
  const bumpMap = new THREE.CanvasTexture(bCanvas);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = 128;
  rCanvas.height = 128;
  const rctx = rCanvas.getContext('2d');
  rctx.fillStyle = '#686868';
  rctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 80; i++) {
    const shade = 70 + Math.floor(Math.random() * 80);
    rctx.fillStyle = `rgba(${shade},${shade},${shade},0.35)`;
    rctx.fillRect(Math.random() * 128, Math.random() * 128, 8 + Math.random() * 20, 4 + Math.random() * 10);
  }
  rctx.fillStyle = '#383838';
  rctx.fillRect(10, 26, 108, 10);
  const roughnessMap = new THREE.CanvasTexture(rCanvas);

  return { map, bumpMap, roughnessMap };
}

/**
 * 產生寫實現代玻璃帷幕摩天大樓貼圖（顏色 + 自發光窗戶 + 粗糙度）
 */
export function createBuildingFacadeMaps(tintHex = '#3b4c63') {
  const w = 128;
  const h = 256;
  const cMap = document.createElement('canvas');
  cMap.width = w;
  cMap.height = h;
  const ctx = cMap.getContext('2d');

  const cEmis = document.createElement('canvas');
  cEmis.width = w;
  cEmis.height = h;
  const ectx = cEmis.getContext('2d');

  const cRough = document.createElement('canvas');
  cRough.width = w;
  cRough.height = h;
  const rctx = cRough.getContext('2d');

  ctx.fillStyle = tintHex;
  ctx.fillRect(0, 0, w, h);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);
  rctx.fillStyle = '#d8d8d8';
  rctx.fillRect(0, 0, w, h);

  const cols = 6;
  const rows = 14;
  const padX = 4;
  const padY = 5;
  const cellW = (w - padX * (cols + 1)) / cols;
  const cellH = (h - padY * (rows + 1)) / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = padX + c * (cellW + padX);
      const y = padY + r * (cellH + padY);
      const lit = Math.random() < 0.28;

      ctx.fillStyle = lit ? (Math.random() < 0.65 ? '#fde68a' : '#bae6fd') : '#162538';
      ctx.fillRect(x, y, cellW, cellH);

      rctx.fillStyle = '#1a1a1a';
      rctx.fillRect(x, y, cellW, cellH);

      if (lit) {
        ectx.fillStyle = Math.random() < 0.65 ? '#f59e0b' : '#38bdf8';
        ectx.fillRect(x, y, cellW, cellH);
      }
    }
  }

  const map = new THREE.CanvasTexture(cMap);
  map.colorSpace = THREE.SRGBColorSpace;
  const emissiveMap = new THREE.CanvasTexture(cEmis);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  const roughnessMap = new THREE.CanvasTexture(cRough);

  return { map, emissiveMap, roughnessMap };
}

/**
 * 產生大樓屋頂直升機停機坪（H）貼圖
 */
export function createHelipadTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3f4854';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(64, 64, 46, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 58px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('H', 64, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}


/**
 * 產生柔和蓬鬆的高空飄浮雲層貼圖
 */
export function createCloudTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);

  const puffs = [
    [128, 128, 86], [78, 134, 62], [178, 130, 66],
    [106, 92, 58], [156, 98, 56], [130, 156, 58],
  ];
  for (const [x, y, r] of puffs) {
    const g = ctx.createRadialGradient(x, y, r * 0.12, x, y, r);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    g.addColorStop(0.55, 'rgba(215, 238, 255, 0.36)');
    g.addColorStop(1, 'rgba(200, 230, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 真實機砲砲彈（Vulcan Cannon Shell）精細貼圖：
 * 尖銳亮金彈頭 + 黃銅金屬彈身 + 緊緻橘紅推進火尾（清晰呈現一顆顆真實砲彈）
 */
export function createTracerTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 192;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 192);

  // 1. 尾端緊緻推進橘焰（不霧糊，收斂尖尾）
  const tailGrad = ctx.createLinearGradient(0, 86, 0, 186);
  tailGrad.addColorStop(0, 'rgba(255, 220, 110, 0.95)');
  tailGrad.addColorStop(0.45, 'rgba(255, 95, 20, 0.78)');
  tailGrad.addColorStop(1, 'rgba(255, 40, 0, 0)');
  ctx.beginPath();
  ctx.moveTo(22, 86);
  ctx.lineTo(42, 86);
  ctx.lineTo(32, 186);
  ctx.closePath();
  ctx.fillStyle = tailGrad;
  ctx.fill();

  // 2. 真實金屬砲彈外殼（黃銅／赤金漸層 + 立體圓柱反光）
  const shellGrad = ctx.createLinearGradient(18, 0, 46, 0);
  shellGrad.addColorStop(0, '#9a3412');
  shellGrad.addColorStop(0.28, '#fb923c');
  shellGrad.addColorStop(0.5, '#fff7ed');
  shellGrad.addColorStop(0.75, '#f97316');
  shellGrad.addColorStop(1, '#7c2d12');

  ctx.beginPath();
  ctx.moveTo(32, 8);               // 尖銳彈尖
  ctx.quadraticCurveTo(44, 28, 43, 52);
  ctx.lineTo(43, 92);              // 彈身底緣
  ctx.lineTo(21, 92);
  ctx.lineTo(21, 52);
  ctx.quadraticCurveTo(20, 28, 32, 8);
  ctx.closePath();
  ctx.fillStyle = shellGrad;
  ctx.fill();

  // 砲彈金屬邊框與彈帶環紋（讓每顆砲彈輪廓極致清晰）
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 245, 210, 0.92)';
  ctx.stroke();

  ctx.fillStyle = '#dc2626';
  ctx.fillRect(22, 54, 20, 8); // 紅色曳光彈識別環
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(29, 18, 6, 32); // 彈尖金屬高光條

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 銳利高能直射雷射光束段（去霧化！刀鋒般筆直純白核心 + 飽和電青銳邊）
 */
export function createLaserBeamTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 256);

  // 極窄的電青外緣（不霧化擴散）
  const hGrad = ctx.createLinearGradient(12, 0, 52, 0);
  hGrad.addColorStop(0, 'rgba(0, 215, 255, 0)');
  hGrad.addColorStop(0.18, 'rgba(0, 229, 255, 0.95)');
  hGrad.addColorStop(0.32, 'rgba(180, 252, 255, 1)');
  hGrad.addColorStop(0.5, 'rgba(255, 255, 255, 1)');
  hGrad.addColorStop(0.68, 'rgba(180, 252, 255, 1)');
  hGrad.addColorStop(0.82, 'rgba(0, 229, 255, 0.95)');
  hGrad.addColorStop(1, 'rgba(0, 215, 255, 0)');

  // 銳利尖頭光束段輪廓
  ctx.beginPath();
  ctx.moveTo(32, 4);
  ctx.lineTo(48, 22);
  ctx.lineTo(48, 234);
  ctx.lineTo(32, 252);
  ctx.lineTo(16, 234);
  ctx.lineTo(16, 22);
  ctx.closePath();
  ctx.fillStyle = hGrad;
  ctx.fill();

  // 中央極亮純白刀鋒核心線
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(28, 12, 8, 232);

  // 兩側極細電青能量導軌邊線（強化雷射銳利科技感）
  ctx.fillStyle = 'rgba(0, 240, 255, 0.95)';
  ctx.fillRect(19, 26, 2, 204);
  ctx.fillRect(43, 26, 2, 204);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 柔和星芒槍口火光（Muzzle Flash）貼圖
 */
export function createMuzzleFlashTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);

  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 58);
  g.addColorStop(0, 'rgba(255, 255, 255, 1)');
  g.addColorStop(0.28, 'rgba(255, 230, 140, 0.9)');
  g.addColorStop(0.6, 'rgba(255, 140, 40, 0.38)');
  g.addColorStop(1, 'rgba(255, 80, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);

  // 十字光學星芒
  ctx.save();
  ctx.translate(64, 64);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.beginPath();
    ctx.ellipse(0, 0, 52, 4, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 銳利精巧的街機等離子能量敵彈貼圖（收緊外暈，高對比易閃避）
 */
export function createEnemyOrbTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);

  const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 26);
  g.addColorStop(0, 'rgba(255, 255, 255, 1)');
  g.addColorStop(0.36, 'rgba(255, 255, 255, 0.96)');
  g.addColorStop(0.62, 'rgba(255, 255, 255, 0.72)');
  g.addColorStop(0.82, 'rgba(255, 255, 255, 0.16)');
  g.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(32, 32, 26, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 柔和圓形推進白煙／戰損黑煙貼圖（取代生硬方塊煙霧）
 */
export function createSmokePuffTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);

  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
  g.addColorStop(0.5, 'rgba(235, 240, 248, 0.45)');
  g.addColorStop(1, 'rgba(220, 230, 240, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(32, 32, 30, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 產生 8 幀高解析寫實空戰爆炸動畫精靈圖表（128x128 × 8 幀，LinearFilter 柔滑無像素塊）
 * 完整模擬真實油箱爆燃：白熱瞬燃閃光 -> 翻騰橘紅烈焰雲團 -> 降溫轉為濃烈黑灰捲煙消散
 */
export function createExplosionSpriteSheet(palette = 'fire') {
  const frames = 8;
  const frameSize = 128;
  const canvas = document.createElement('canvas');
  canvas.width = frameSize * frames;
  canvas.height = frameSize;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;

  const isPlasma = palette === 'plasma';

  // 固定種子偽隨機，讓多雲團在 8 幀間呈現連續膨脹翻滾感
  const puffs = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + (i % 3) * 0.25;
    puffs.push({
      ang: a,
      distFactor: 0.16 + ((i * 37) % 100) / 145,
      sizeFactor: 0.34 + ((i * 53) % 100) / 210,
      delay: ((i * 19) % 100) / 400,
    });
  }

  for (let f = 0; f < frames; f++) {
    const cx = f * frameSize + frameSize / 2;
    const cy = frameSize / 2;
    const prog = f / (frames - 1); // 0 -> 1
    const baseR = (0.24 + Math.pow(prog, 0.58) * 0.62) * (frameSize * 0.48);

    // 1. 外層翻滾濃煙雲團（第 2 幀起逐漸浮現，後段成為主體黑灰捲煙）
    const smokeAlpha = prog < 0.15 ? 0 : Math.min(0.88, (prog - 0.1) * 1.4) * (1 - Math.max(0, (prog - 0.68) / 0.32));
    if (smokeAlpha > 0.02) {
      for (const p of puffs) {
        const px = cx + Math.cos(p.ang + prog * 0.35) * baseR * p.distFactor * (0.7 + prog * 0.55);
        const py = cy + Math.sin(p.ang + prog * 0.35) * baseR * p.distFactor * (0.7 + prog * 0.55);
        const pr = baseR * p.sizeFactor * (0.85 + prog * 0.45);
        const sg = ctx.createRadialGradient(px, py, pr * 0.1, px, py, pr);
        if (isPlasma) {
          sg.addColorStop(0, `rgba(55, 16, 85, ${smokeAlpha})`);
          sg.addColorStop(0.6, `rgba(30, 10, 52, ${smokeAlpha * 0.65})`);
          sg.addColorStop(1, 'rgba(18, 6, 32, 0)');
        } else {
          sg.addColorStop(0, `rgba(34, 30, 32, ${smokeAlpha})`);
          sg.addColorStop(0.55, `rgba(54, 46, 44, ${smokeAlpha * 0.72})`);
          sg.addColorStop(1, 'rgba(28, 24, 24, 0)');
        }
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 2. 中層翻騰烈焰火球（第 0~5 幀最熾烈，第 6~7 幀冷卻為暗紅餘燼）
    const fireAlpha = Math.max(0, 1 - Math.pow(prog, 1.45));
    if (fireAlpha > 0.03) {
      for (let i = 0; i < puffs.length; i++) {
        const p = puffs[i];
        const spread = 0.42 + prog * 0.52;
        const px = cx + Math.cos(p.ang) * baseR * p.distFactor * spread;
        const py = cy + Math.sin(p.ang) * baseR * p.distFactor * spread;
        const pr = baseR * p.sizeFactor * (0.95 - prog * 0.25);

        const fg = ctx.createRadialGradient(px, py, pr * 0.05, px, py, pr);
        if (isPlasma) {
          fg.addColorStop(0, `rgba(255, 245, 255, ${fireAlpha})`);
          fg.addColorStop(0.32, `rgba(232, 121, 249, ${fireAlpha * 0.92})`);
          fg.addColorStop(0.68, `rgba(147, 51, 234, ${fireAlpha * 0.65})`);
          fg.addColorStop(1, 'rgba(88, 28, 135, 0)');
        } else {
          fg.addColorStop(0, `rgba(255, 252, 225, ${fireAlpha})`);
          fg.addColorStop(0.3, `rgba(255, 190, 55, ${fireAlpha * 0.94})`);
          fg.addColorStop(0.65, `rgba(235, 72, 18, ${fireAlpha * 0.72})`);
          fg.addColorStop(1, 'rgba(120, 20, 5, 0)');
        }
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. 瞬燃白熱核心（第 0~2 幀耀眼高溫爆心）
    if (prog < 0.42) {
      const coreA = 1 - prog / 0.42;
      const cr = baseR * (0.82 - prog * 0.4);
      const cg = ctx.createRadialGradient(cx, cy, 2, cx, cy, cr);
      cg.addColorStop(0, `rgba(255, 255, 255, ${coreA})`);
      cg.addColorStop(0.45, isPlasma ? `rgba(250, 210, 255, ${coreA * 0.85})` : `rgba(255, 242, 175, ${coreA * 0.88})`);
      cg.addColorStop(1, 'rgba(255, 180, 60, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(cx, cy, cr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.repeat.set(1 / frames, 1);
  return tex;
}

/**
 * 產生直覺軍武圖示道具徽章精靈：
 * - P_red（火神砲）：熾紅外框 + 三道扇形散射火神彈圖示
 * - P_blue（直線雷射）：青藍外框 + 雙道筆直高能雷射柱圖示
 * - P_purple（紫彎曲電漿）：霓虹紫外框 + 彎曲閃電電漿弧圖示
 * - M（直線飛彈）：金黃外框 + 雙直飛飛彈圖示
 * - H（追蹤導彈）：翡翠綠外框 + 準星追蹤導彈圖示
 * - B（集束炸彈）：參考左下角浮雕炸彈鈕，繪製傾斜立體金屬空投炸彈圖示
 * - MEDAL（勳章）：金色立體五芒星
 */
export function createPickupSpriteTexture(kindKey, colorHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  // 外層發光光暈
  const glow = ctx.createRadialGradient(64, 64, 18, 64, 64, 62);
  glow.addColorStop(0, colorHex);
  glow.addColorStop(0.62, colorHex + '88');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);

  // 八角形街機膠囊外框
  ctx.beginPath();
  const r = 44;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const x = 64 + Math.cos(a) * r;
    const y = 64 + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = '#0c1324';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = colorHex;
  ctx.stroke();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.stroke();

  ctx.save();
  ctx.shadowColor = colorHex;
  ctx.shadowBlur = 10;

  if (kindKey === 'P_red') {
    // 紅火神砲：三道扇形散射曳光彈
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#ff6b4a';
    const rays = [-0.42, 0, 0.42];
    for (const ang of rays) {
      ctx.save();
      ctx.translate(64, 88);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(0, -52);
      ctx.lineTo(6, -34);
      ctx.lineTo(2.5, -10);
      ctx.lineTo(-2.5, -10);
      ctx.lineTo(-6, -34);
      ctx.closePath();
      ctx.fillStyle = '#fff3d1';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ff4757';
      ctx.stroke();
      ctx.restore();
    }
  } else if (kindKey === 'P_blue') {
    // 藍直線雷射：雙道平行粗亮高能雷射光束
    for (const bx of [52, 76]) {
      ctx.fillStyle = '#26d9ff';
      ctx.fillRect(bx - 6, 32, 12, 64);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(bx - 2.5, 34, 5, 60);
    }
  } else if (kindKey === 'P_purple') {
    // 紫彎曲電漿雷射：雙層高壓彎曲閃電電漿弧線
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(64, 92);
    ctx.lineTo(50, 74);
    ctx.lineTo(76, 58);
    ctx.lineTo(54, 44);
    ctx.lineTo(72, 32);
    ctx.lineWidth = 11;
    ctx.strokeStyle = '#c44dff';
    ctx.stroke();
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  } else if (kindKey === 'B') {
    // 集束炸彈：傾斜 42° 立體金屬空投炸彈浮雕（與左下角按鈕圖示一致）
    ctx.translate(64, 64);
    ctx.rotate(-Math.PI * 0.24);
    const metalGrad = ctx.createLinearGradient(-16, -24, 16, 28);
    metalGrad.addColorStop(0, '#ffffff');
    metalGrad.addColorStop(0.5, '#cbd5e1');
    metalGrad.addColorStop(1, '#64748b');
    ctx.fillStyle = metalGrad;
    // 尾翼
    ctx.beginPath();
    ctx.moveTo(-14, -26);
    ctx.lineTo(14, -26);
    ctx.lineTo(9, -15);
    ctx.lineTo(-9, -15);
    ctx.closePath();
    ctx.fill();
    // 彈體
    ctx.beginPath();
    ctx.moveTo(-11, -15);
    ctx.bezierCurveTo(-15, -5, -14, 14, -5, 24);
    ctx.lineTo(0, 30);
    ctx.lineTo(5, 24);
    ctx.bezierCurveTo(14, 14, 15, -5, 11, -15);
    ctx.closePath();
    ctx.fill();
    // 炸彈環紋
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-11, -1);
    ctx.lineTo(11, -1);
    ctx.moveTo(-10, 8);
    ctx.lineTo(10, 8);
    ctx.stroke();
  } else if (kindKey === 'M') {
    // 副武器 M：雙直飛高爆飛彈
    for (const mx of [51, 77]) {
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(mx - 4, 48, 8, 36);
      ctx.fillStyle = '#ff4757';
      ctx.beginPath();
      ctx.moveTo(mx, 34);
      ctx.lineTo(mx + 5, 48);
      ctx.lineTo(mx - 5, 48);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffaa33';
      ctx.fillRect(mx - 3, 84, 6, 8);
    }
  } else if (kindKey === 'H') {
    // 副武器 H：雷達追蹤準星 + 導彈
    ctx.strokeStyle = '#3dff99';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(64, 64, 24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(64, 34); ctx.lineTo(64, 46);
    ctx.moveTo(64, 82); ctx.lineTo(64, 94);
    ctx.moveTo(34, 64); ctx.lineTo(46, 64);
    ctx.moveTo(82, 64); ctx.lineTo(94, 64);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(64, 64, 6, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // MEDAL 金色立體五芒星
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const rad = i % 2 === 0 ? 26 : 11;
      const x = 64 + Math.cos(a) * rad;
      const y = 64 + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 備用 2D 向量俯視預覽圖（當外部立繪載入失敗時自動 fallback）
 */
export function renderFighterPreviewToDataURL(fighterId) {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0c1830';
  ctx.fillRect(0, 0, 160, 160);
  ctx.fillStyle = fighterId === 'falcon' ? '#e63946' : fighterId === 'phantom' ? '#0ea5e9' : '#9333ea';
  ctx.beginPath();
  ctx.moveTo(80, 24);
  ctx.lineTo(132, 118);
  ctx.lineTo(80, 96);
  ctx.lineTo(28, 118);
  ctx.closePath();
  ctx.fill();
  return canvas.toDataURL('image/png');
}

function shadeColor(hex, percent) {
  const num = parseInt(hex.replace('#', ''), 16);
  const r = Math.min(255, Math.max(0, (num >> 16) + percent));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 0xff) + percent));
  const b = Math.min(255, Math.max(0, (num & 0xff) + percent));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}
