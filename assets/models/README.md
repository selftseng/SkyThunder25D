# 外部寫實 3D 敵軍與 8 關 Boss 模型（GLB）導入指南

本遊戲已內建 Three.js `GLTFLoader` 自動載入、等比縮放與受傷閃白相容系統（同時支援**一般敵軍**與**全 8 關 Boss**）。您只需從 **Sketchfab** 下載免費寫實 `.glb` 模型放入 `assets/models/`，並在 `manifest.json` 填上檔名即可自動替換。

## 1. Sketchfab 挑選與下載建議
前往 [Sketchfab](https://sketchfab.com) 搜尋時，請勾選篩選器：
- **Downloadable**（可下載）
- **Free**（免費，留意 CC0 或 CC-BY 授權）
- 下載格式選擇：**`glTF Binary (.glb)`**
- **檔案大小建議**：一般敵軍 **1～3 MB 以內**、Boss **5 MB 以內**（Low/Mid-Poly Game-Ready 最佳，確保手機端維持 60 FPS）

## 2. 一般敵軍推薦搜尋關鍵字（`enemies`）
| 槽位 | 遊戲內角色 | 推薦搜尋關鍵字 |
| :--- | :--- | :--- |
| `scout` | 輕型編隊戰機 | `mig-29 low poly`, `f-16 game ready`, `fighter jet low poly` |
| `interceptor` | 重型雙尾翼截擊機 | `su-57 low poly`, `su-27 game ready`, `f-22 low poly` |
| `bomber` | 重裝轟炸機／武裝直升機 | `ah-64 apache low poly`, `ka-52 helicopter`, `b-2 bomber low poly` |
| `carrier` | 道具運輸機／運輸直升機 | `v-22 osprey low poly`, `ch-47 chinook`, `c-130 low poly` |
| `tank` | 地面主力戰車 | `m1a2 abrams low poly`, `t-90 tank game ready`, `leopard 2 low poly` |
| `turret` | 地面防空砲台 | `aa turret low poly`, `ciws phalanx`, `sam launcher low poly` |

## 3. 八大關卡專屬 Boss 推薦搜尋關鍵字（`bosses`）
| 關卡槽位 | Boss 名稱與定位 | 推薦搜尋關鍵字 |
| :--- | :--- | :--- |
| `city` | S1 都市・雙足步行坦克 `IRON STRIDER` | `mech walker low poly`, `bipedal tank mech`, `at-st mech` |
| `skyfort` | S2 高空・超巨型空中要塞 `VALKYRIE ARK` | `helicarrier low poly`, `flying fortress`, `futuristic sky carrier` |
| `desert` | S3 沙漠・重裝移動要塞 `SANDSTORM FORTRESS` | `super heavy tank`, `mammoth tank`, `mobile fortress tank` |
| `maglev` | S4 磁浮・裝甲砲車 `HYPERION EXPRESS` | `armored train sci-fi`, `cyberpunk maglev train`, `gunship train` |
| `ocean` | S5 航母・超級航空母艦 `AEGIS TITAN CVN-09` | `aircraft carrier low poly`, `nimitz carrier`, `warship battleship` |
| `volcano` | S6 火山・巨型鑽探機甲 `VULCAN DRILLER` | `drill mech`, `mining walker`, `heavy industrial mech` |
| `glacier` | S7 冰川・八足冰原巨蟹 `FROSTBITE CRAB` | `spider tank low poly`, `crab mech`, `hexapod walker` |
| `blackhole` | S8 黑洞・終極異星母體 `ECLIPSE OMEGA` | `alien mothership`, `sci-fi dreadnought`, `spaceship boss` |

## 4. 啟用與微調方式
1. 將下載的 `.glb` 放進 `assets/models/`（例如 `assets/models/carrier_boss.glb`）。
2. 在 `assets/models/manifest.json` 對應欄位填入檔名：
   ```json
   "ocean": { "file": "carrier_boss.glb", "scale": 1.15, "rotY": 180, "rotX": 0, "offsetY": 0 }
   ```
3. 若模型方向反了改 `"rotY": 180`（或 `90` / `-90`）；尺寸大小可調整 `"scale"`。
