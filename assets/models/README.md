# 外部寫實 3D 敵軍模型（GLB）導入指南

本遊戲已內建 Three.js `GLTFLoader` 自動載入、等比縮放與受傷閃白相容系統。您只需從 **Sketchfab** 下載免費寫實 `.glb` 模型放入此資料夾（`assets/models/`），並在 `manifest.json` 填上檔名即可生效。

## 1. Sketchfab 挑選與下載建議
前往 [Sketchfab](https://sketchfab.com) 搜尋時，請勾選篩選器：
- **Downloadable**（可下載）
- **Free**（免費，留意 CC0 或 CC-BY 授權）
- 下載格式選擇：**`glTF Binary (.glb)`**
- **檔案大小建議**：**3 MB 以內**（Low-Poly / Game-Ready 最佳，確保手機端維持 60 FPS）

### 推薦搜尋關鍵字
| 敵軍槽位 | 遊戲內角色 | 推薦搜尋關鍵字 |
| :--- | :--- | :--- |
| `scout` | 輕型編隊戰機 | `mig-29 low poly`, `f-16 game ready`, `fighter jet low poly` |
| `interceptor` | 重型雙尾翼截擊機 | `su-57 low poly`, `su-27 game ready`, `f-22 low poly` |
| `bomber` | 重裝轟炸機／武裝直升機 | `ah-64 apache low poly`, `ka-52 helicopter`, `b-2 bomber low poly` |
| `carrier` | 道具運輸機／運輸直升機 | `v-22 osprey low poly`, `ch-47 chinook`, `c-130 low poly` |
| `tank` | 地面主力戰車 | `m1a2 abrams low poly`, `t-90 tank game ready`, `leopard 2 low poly` |
| `turret` | 地面防空砲台 | `aa turret low poly`, `ciws phalanx`, `sam launcher low poly` |

## 2. 如何啟用
1. 將下載的 `.glb` 檔案放入 `assets/models/`，例如 `assets/models/apache.glb`。
2. 打開 `assets/models/manifest.json`，在對應欄位填入檔名：
   ```json
   "bomber": {
     "file": "apache.glb",
     "scale": 1.0,
     "rotY": 180,
     "rotX": 0,
     "offsetY": 0
   }
   ```
3. **朝向微調說明**：
   - 若敵機進場時機頭朝上飛反了，將 `"rotY"` 改成 `180`（或 `90` / `-90`）。
   - 若模型太小或太大，調整 `"scale"`（例如 `1.25` 放大 25%、`0.8` 縮小 20%）。
