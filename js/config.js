/**
 * SkyThunder 2.5D — 全域遊戲常數與平衡參數
 * 所有空中戰機、子彈、碰撞判定皆嚴格鎖定在同一個 XZ 邏輯平面，避免 2.5D 斜角誤判。
 */

export const WORLD = {
  // 邏輯戰場範圍（單位：Three.js 世界座標）
  MIN_X: -10.5,
  MAX_X: 10.5,
  MIN_Z: -17.5, // 畫面上方（遠端）
  MAX_Z: 13.5,  // 畫面下方（近端）

  // 視覺分層高度（僅用於渲染，碰撞判定統一於 XZ 平面）
  AIR_Y: 2.0,
  GROUND_Y: 0.0,

  // 地形捲動速度（單位/秒）
  SCROLL_SPEED: 9.5,
  CHUNK_LENGTH: 36,
  CHUNK_COUNT: 3,
};

export const PLAYER_CFG = {
  // 戰機核心判定半徑（極精準街機擦彈點，配合精巧化機體比例讓閃避更靈活）
  HITBOX_RADIUS: 0.3,
  PICKUP_RADIUS: 1.5,
  // 戰機 3D 視覺縮放比例（縮小體積，拉開彈幕閃避空間）
  MODEL_SCALE: 0.62,
  // 鍵盤移動速度
  KEY_SPEED: 17.5,
  // 觸控/滑鼠跟隨平滑係數（高跟手度、低延遲）
  TOUCH_LERP: 28.0,
  // 初始殘機與炸彈（預設 6 顆，上限 6 顆）
  START_LIVES: 5,
  START_BOMBS: 6,
  MAX_BOMBS: 6,
  INVULN_DURATION: 2.6,
  RESPAWN_DELAY: 1.1,
};

export const WEAPON_TYPES = {
  RED: 'red',       // Vulcan 火神砲
  BLUE: 'blue',     // Laser 直線雷射
  PURPLE: 'purple', // Plasma 電漿追蹤雷射
};

/**
 * 3 架可選戰機機庫設定（外觀、速度、初始武器、初始炸彈數與卡片數值）
 */
export const FIGHTER_ROSTER = [
  {
    id: 'falcon',
    code: 'MK-II',
    name: '烈焰隼',
    role: '均衡泛用型',
    defaultWeapon: WEAPON_TYPES.RED,
    weaponLabel: '紅火神砲',
    speedMult: 1.0,
    startBombs: 6,
    primaryHex: '#e63946',
    accentHex: '#ff9f1c',
    stats: { speed: 78, power: 82, area: 92 },
  },
  {
    id: 'phantom',
    code: 'VX-9',
    name: '蒼穹影',
    role: '高速穿透型',
    defaultWeapon: WEAPON_TYPES.BLUE,
    weaponLabel: '藍直線雷射',
    speedMult: 1.18,
    startBombs: 6,
    primaryHex: '#1d6fe8',
    accentHex: '#38f2ff',
    stats: { speed: 96, power: 94, area: 68 },
  },
  {
    id: 'valkyrie',
    code: 'PX-0',
    name: '紫電翼',
    role: '電漿特化重裝',
    defaultWeapon: WEAPON_TYPES.PURPLE,
    weaponLabel: '紫彎曲電漿',
    speedMult: 0.92,
    startBombs: 6,
    primaryHex: '#9333ea',
    accentHex: '#f0abfc',
    stats: { speed: 70, power: 88, area: 96 },
  },
];

/**
 * 2P 友軍專屬王牌戰機（獨立 YF-23/F-14 融合美學：消光銀金匿蹤塗裝＋翼下飛彈掛載＋蝴蝶雙尾翼）
 */
export const P2_EXCLUSIVE_FIGHTER = {
  id: 'berkut_2p',
  code: 'YF-24',
  name: '銀翼蒼鷹',
  role: '2P 專屬五代匿蹤王牌',
  defaultWeapon: WEAPON_TYPES.BLUE,
  weaponLabel: '藍直線雷射',
  speedMult: 1.12,
  startBombs: 3,
  primaryHex: '#b8c4d4',
  accentHex: '#f59e0b',
};

export const SUB_TYPES = {
  NONE: 'none',
  MISSILE: 'M', // 兩側直線高爆飛彈
  HOMING: 'H',  // 自動轉向追蹤導彈
};

export const WEAPON_CFG = {
  MAX_MAIN_LEVEL: 5,
  MAX_SUB_LEVEL: 4,

  // 紅：火神砲（高射速扇形散射）
  RED: {
    cooldown: 0.095,
    speed: 44,
    damageByLevel: [11, 12, 13, 14, 16],
    // 各等級散射角度（弧度）
    spreads: [
      [0],
      [-0.08, 0.08],
      [-0.17, 0, 0.17],
      [-0.25, -0.09, 0.09, 0.25],
      [-0.32, -0.16, 0, 0.16, 0.32],
    ],
  },

  // 藍：直線雷射（高威力穿透光束）
  BLUE: {
    cooldown: 0.125,
    speed: 62,
    damageByLevel: [24, 34, 46, 58, 74],
    widthByLevel: [0.34, 0.48, 0.64, 0.82, 1.05],
  },

  // 紫：電漿追蹤雷射（持續彎曲鎖定吸附傷害）
  PURPLE: {
    dpsByLevel: [105, 145, 195, 250, 320],
    rangeZ: 27,
    lockRangeX: 11.5,
    beamCountByLevel: [1, 1, 2, 2, 3],
  },

  // 副武器：M 高爆飛彈
  MISSILE: {
    cooldownByLevel: [0.75, 0.62, 0.5, 0.4],
    speed: 28,
    damageByLevel: [26, 34, 42, 52],
    blastRadius: 2.3,
  },

  // 副武器：H 追蹤導彈
  HOMING: {
    cooldownByLevel: [0.82, 0.68, 0.55, 0.44],
    speed: 23,
    turnRate: 6.2,
    damageByLevel: [18, 23, 29, 36],
  },

  // 集束炸彈
  BOMB: {
    fuseDelay: 0.6,        // 投擲後延遲 0.6 秒引爆
    travelSpeed: 15,       // 投擲前進速度
    clusterCount: 10,      // 連鎖爆破點數
    clusterDuration: 1.55, // 連鎖爆破總持續時間
    clearRadius: 7.5,      // 每個子爆點清彈半徑
    damagePerBurst: 46,    // 每個子爆點範圍傷害
    cooldown: 2.2,
  },
};

export const PICKUP_CFG = {
  COLOR_CYCLE_TIME: 2.8, // P 道具每 2.8 秒變換紅/藍/紫
  DRIFT_SPEED_Z: 3.1,
  DRIFT_SPEED_X: 1.9,
  MEDAL_SCORE: 1000,
  POWERUP_SCORE: 500,
};

export const ENEMY_CFG = {
  SCOUT: {
    hp: 26,
    radius: 1.05,
    score: 200,
    speed: 9.5,
    isGround: false,
  },
  INTERCEPTOR: {
    hp: 65,
    radius: 1.35,
    score: 500,
    speed: 6.5,
    isGround: false,
  },
  BOMBER: {
    hp: 260,
    radius: 2.15,
    score: 1800,
    speed: 3.8,
    isGround: false,
  },
  TANK: {
    hp: 85,
    radius: 1.3,
    score: 450,
    isGround: true,
  },
  TURRET: {
    hp: 70,
    radius: 1.2,
    score: 400,
    isGround: true,
  },
  CARRIER: {
    hp: 110,
    radius: 1.5,
    score: 800,
    speed: 5.5,
    isGround: false,
  },
  BOSS: {
    leftTurretHp: 1100,
    rightTurretHp: 1100,
    coreHp: 2600,
    turretScore: 5000,
    coreScore: 20000,
    turretRadius: 1.75,
    coreRadius: 2.25,
  },
};

export const DIFFICULTY_CFG = {
  easy: {
    id: 'easy',
    name: '新兵演訓',
    badge: 'EASY',
    enemyHpMult: 0.78,
    bulletSpeedMult: 0.82,
    fireRateMult: 1.25, // 越大開火間隔越長
    extraBullets: 0,
    scoreMult: 0.8,
    ai: {
      moveMult: 0.96,
      aggroZ: 8.5,
      dodgeRadius: 4.2,
      pickupRange: 10.5,
      fireBoost: 1.0,
      bombThreshold: 5,
      label: '穩健護航',
    },
  },
  normal: {
    id: 'normal',
    name: '街機標準',
    badge: 'NORMAL',
    enemyHpMult: 1.0,
    bulletSpeedMult: 1.0,
    fireRateMult: 1.0,
    extraBullets: 0,
    scoreMult: 1.0,
    ai: {
      moveMult: 1.15,
      aggroZ: 7.0,
      dodgeRadius: 4.8,
      pickupRange: 14.0,
      fireBoost: 1.15,
      bombThreshold: 4,
      label: '積極突擊',
    },
  },
  hard: {
    id: 'hard',
    name: '王牌煉獄',
    badge: 'HARD',
    enemyHpMult: 1.38,
    bulletSpeedMult: 1.22,
    fireRateMult: 0.76, // 越小開火越密集
    extraBullets: 2,
    scoreMult: 1.5,
    ai: {
      moveMult: 1.36,
      aggroZ: 5.5, // 更主動前壓搶攻敵機與 Boss 部位
      dodgeRadius: 5.5,
      pickupRange: 18.5,
      fireBoost: 1.32,
      bombThreshold: 3, // 遇高密彈幕更果斷放集束炸彈支援 1P
      label: '王牌獵殺',
    },
  },
};

function makeStageTimeline(bossTime, heavyBias = 0) {
  const t = [
    { time: 0.35, type: 'scout_v',          x: 0,    count: 5 },
    { time: 3.2,  type: 'tank_convoy',      x: -5.0, count: 2 + (heavyBias > 0 ? 1 : 0) },
    { time: 6.4,  type: 'scout_line',       x: 5.2,  count: 5 + heavyBias },
    { time: 9.0,  type: 'carrier',          x: 0,    drop: 'P' },
    { time: 11.5, type: 'interceptor_pair', x: 0 },
    { time: 14.5, type: 'turret_line',      x: 0,    count: 3 + (heavyBias > 0 ? 1 : 0) },
    { time: 17.5, type: 'scout_line',       x: -5.8, count: 6 },
    { time: 20.5, type: 'bomber',           x: 0,    drop: 'SUB' },
    { time: 24.5, type: 'tank_convoy',      x: 4.8,  count: 3 },
    { time: 27.5, type: 'scout_v',          x: -3.5, count: 5 },
    { time: 30.0, type: 'scout_v',          x: 3.5,  count: 5 },
    { time: 33.0, type: 'carrier',          x: -2.0, drop: 'P' },
    { time: 36.0, type: 'interceptor_pair', x: -3.5 },
    { time: 37.8, type: 'interceptor_pair', x: 3.5 },
    { time: 41.5, type: 'turret_line',      x: 0,    count: 4 + (heavyBias > 1 ? 1 : 0) },
    { time: 44.5, type: 'bomber',           x: -4.0, drop: 'P' },
    { time: 47.0, type: 'bomber',           x: 4.0,  drop: 'B' },
    { time: 51.5, type: 'tank_convoy',      x: -3.8, count: 3 },
    { time: 54.0, type: 'scout_line',       x: 0,    count: 7 },
    { time: 57.5, type: 'carrier',          x: 2.2,  drop: 'SUB' },
    { time: 60.5, type: 'bomber',           x: 0,    drop: 'P' },
    { time: bossTime, type: 'boss' },
  ];
  return t;
}

export const STAGES = [
  {
    id: 1,
    key: 'city',
    shortName: 'S1 都市',
    title: 'STAGE 1 — 霓虹都市前線',
    groundTexture: 'assets/city_ground.jpg',
    bossName: 'IRON STRIDER MK-I',
    bossSubtitle: '巨型雙足步行坦克接近中 — 先摧毀左右砲台！',
    bossHpMult: 1.0,
    timeline: makeStageTimeline(68.0, 0),
  },
  {
    id: 2,
    key: 'skyfort',
    shortName: 'S2 高空要塞',
    title: 'STAGE 2 — 萬米高空・超巨型空中要塞',
    groundTexture: 'assets/skyfort_ground.jpg',
    bossName: 'VALKYRIE ARK',
    bossSubtitle: '超巨型空中要塞主艦橋接近中 — 先摧毀雙反重力渦輪！',
    bossHpMult: 1.18,
    timeline: makeStageTimeline(66.0, 0),
  },
  {
    id: 3,
    key: 'desert',
    shortName: 'S3 沙漠基地',
    title: 'STAGE 3 — 沙漠軍事基地',
    groundTexture: 'assets/desert_ground.jpg',
    bossName: 'SANDSTORM FORTRESS',
    bossSubtitle: '沙漠重裝移動要塞接近中 — 先摧毀雙重型主砲塔！',
    bossHpMult: 1.35,
    timeline: makeStageTimeline(66.0, 1),
  },
  {
    id: 4,
    key: 'maglev',
    shortName: 'S4 磁浮列車',
    title: 'STAGE 4 — 賽博龐克・高空磁浮列車追擊戰',
    groundTexture: null, // 使用專屬高精細賽博龐克霓虹磁浮雙軌道程序化貼圖
    bossName: 'HYPERION EXPRESS',
    bossSubtitle: '超重型磁浮裝甲砲車全速逼近 — 先摧毀左右護衛砲翼！',
    bossHpMult: 1.52,
    timeline: makeStageTimeline(65.0, 1),
  },
  {
    id: 5,
    key: 'ocean',
    shortName: 'S5 航母',
    title: 'STAGE 5 — 太平洋・海上航空母艦艦隊',
    groundTexture: 'assets/ocean_ground.jpg?v=20270101i',
    bossName: 'AEGIS TITAN CVN-09',
    bossSubtitle: '超巨型雙艦島航空母艦接近中 — 先摧毀左右神盾艦砲塔！',
    bossHpMult: 1.68,
    timeline: makeStageTimeline(65.0, 1),
  },
  {
    id: 6,
    key: 'volcano',
    shortName: 'S6 火山熔岩',
    title: 'STAGE 6 — 火山熔岩・地熱軍工廠',
    groundTexture: 'assets/volcano_ground.jpg',
    bossName: 'VULCAN DRILLER',
    bossSubtitle: '地熱熔岩巨型鑽探機甲啟動 — 先擊毀雙電漿鑽頭臂！',
    bossHpMult: 1.85,
    timeline: makeStageTimeline(64.0, 2),
  },
  {
    id: 7,
    key: 'glacier',
    shortName: 'S7 極地冰川',
    title: 'STAGE 7 — 極地冰川・核動力破冰基地',
    groundTexture: 'assets/glacier_ground.jpg',
    bossName: 'FROSTBITE CRAB',
    bossSubtitle: '極地八足重裝冰原要塞出擊 — 先摧毀左右冷凍砲台！',
    bossHpMult: 2.05,
    timeline: makeStageTimeline(64.0, 2),
  },
  {
    id: 8,
    key: 'blackhole',
    shortName: 'S8 黑洞墳場',
    title: 'FINAL STAGE 8 — 黑洞邊緣・星際戰艦墳場',
    groundTexture: 'assets/blackhole_ground.jpg?v=20270101s',
    bossName: 'ECLIPSE OMEGA',
    bossSubtitle: '終極異星黑洞母體降臨 — 摧毀雙重力護盾生成器！',
    bossHpMult: 2.35,
    timeline: makeStageTimeline(64.0, 2),
  },
];

export const STAGE1_TIMELINE = STAGES[0].timeline;
