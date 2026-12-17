# 🏆 隊伍分數計分板 (TeamScore)

專為營隊活動設計的即時線上計分系統。支援多裝置透過網際網路同時連線，總控、隊輔、觀眾各用不同畫面，分數異動即時同步。

## 🌐 線上網址

| 畫面 | 網址 |
|------|------|
| 📺 投影顯示 | https://teamscore-e3094.web.app/index.html |
| ⚙️ 總控畫面 | https://teamscore-e3094.web.app/control.html |
| 🏃 隊輔加分 | https://teamscore-e3094.web.app/team.html |

## 建立與結束活動

1. 在 `control.html` 登入總控，填寫活動名稱（1–60 字）及隊伍數量（1–32 隊），按「開始活動」。同名場次各自保存，開場後隊數固定。
2. 可更換隊名、圖片，輸入 1–9999 的整數並加減分。`team.html` 讓隊輔自行選隊，切換活動後需要重選。`index.html` 供投影，三個畫面同步更新。
3. 「本場分數歸零」將現有餘額計入實扣並保留累計加分與操作紀錄。新一場請使用「結束並保存成績」。
4. 結束後禁止修改該場，投影保留最終成績直到下一場開始。總控可在「歷次活動成績」展開每場明細，按結束時間由新到舊排列，每頁 10 場。

每隊最終分數 = 起始分數 + 累計加分 − 實際扣分。若從 0 分加 20 分再扣 30 分，記錄加 20、實扣 20、最終 0。總控側欄顯示最近一場的最後 80 筆操作，累計數值涵蓋整場。

### 舊資料

首次建立時可選擇沿用舊版 `teams` 的隊名、圖片與分數。匯入分數列為起始分數。原始資料及舊紀錄保留唯讀，不會推測過去的活動分界。未勾選時從零開始。新版上線前請確認舊版活動已停止計分並備份資料。

## 🔑 密碼

| 角色 | 密碼 |
|------|------|
| 總控管理員 | `admin2026` |
| 紅隊對輔 | `red2026` |
| 藍隊對輔 | `blue2026` |
| 綠隊對輔 | `green2026` |
| 黃隊對輔 | `yellow2026` |

> 密碼存於 `firebase-config.js` 的 `PASSWORDS` 欄位，可自行修改後重新部署。

## 資料與權限

- `activeId` 指向最新一場，下一場只能在上一場結束後建立。
- `events/{id}` 保存 name、count、createdAt、endedAt、teams 和 logs。每隊保存 name、imageUrl、opening、score、added 和 deducted。計分及紀錄透過同一筆 Firebase Realtime Database 交易寫入。
- `js/scoring.js` 負責共用計分規則與即時監聽，`js/control.js` 負責總控操作及歷史成績。
- 沿用現有前端總控登入，隊輔選隊後直接操作。資料庫未驗證使用者角色。知道資料庫位置的人仍可操作進行中的活動，僅適合信任環境。
- 必須一起更新 Hosting 和 Realtime Database 規則。舊版用戶端無法再寫入舊路徑。

## 測試

使用 Node.js 22 以上，執行 `npm ci` 及 `npm test -- --runInBand --coverage`。
端對端測試另需可供 Node 載入的 Playwright 及 Chromium。啟動本機 Firebase Realtime Database 模擬器（127.0.0.1:9000），在專案根目錄執行 `node tests/activities.cjs`。測試會使用獨立的 demo 命名空間並載入本庫的規則。可用 CHROME_PATH 指定瀏覽器執行檔。
