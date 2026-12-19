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

### 調整隊伍圖片

在總控點隊伍圖片，選取 10 MB 以內的 JPG、PNG 或 WebP。用手指或滑鼠拖曳，或按方向鍵微調。使用滑桿縮放時，圓心會對準同一個位置。「完整顯示」能保留隊徽四角，留白處會填白。「重設置中」會回到預設構圖。

按「儲存圖片」才會同步到投影和隊輔畫面。按「取消」或 Esc 保留原圖。可用「調整現有圖片」重新定位已上傳的版本。若需要先前裁掉的範圍，請重新選取原始檔。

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

## CI/CD 與測試

每次分支推送或送往 main 的 PR 都會執行 [GitHub Actions](https://github.com/Jonhjon/TeamScore/actions/workflows/firebase-deploy.yml)。檢查涵蓋鎖定檔安裝、依賴掃描（高風險以上阻擋）、Jest、網站檔案檢查與 Chromium 端對端測試。

- 本機使用 Node.js 24，執行 `npm ci --ignore-scripts` 和 `npm run test:ci`。計分與裁切模組的行、敘述、函式和分支覆蓋率門檻各為 80%。
- 執行 `npx playwright install chromium`，啟動本機 Realtime Database 模擬器（127.0.0.1:9000），再執行 `npm run test:e2e`。測試使用獨立的 demo 命名空間。可用 CHROME_PATH 指定瀏覽器。
- 只有 main 推送或對 main 派送的流程通過測試才會部署。使用既有的 GitHub Actions Secret `FIREBASE_TOKEN`，依序發布 Hosting 與資料庫規則，並核對正式站內容。新增公開檔案時須同步更新 `.github/hosting.cjs` 的清單。
- 部署失敗時先查看 Actions 紀錄，確認目前 main 仍為該提交後可重新執行。若上線後需回復，請用還原提交走相同測試及部署流程。部署流程不還原資料庫內容。

### PR 自動合併

同一個儲存庫內有寫入權限的作者將非草稿 PR 送往 main，通過 `Test and validate` 後會自動合併。要暫停合併，請保留為草稿。準備好時改成 Ready for review 就會重新測試。外部 fork 的 PR 不會自動合併。

1. `Branch tests` 檢查分支。PR 的 `Test and validate` 負責合併前驗證。
2. `Merge verified PRs` 核對來源分支、最新提交和作者權限，遵守 main 分支保護。若分支落後或有衝突，先更新分支並解決衝突，再推送重測。
3. 機器人合併後派送 `TeamScore CI/CD` 對 main 重測、部署 Firebase 並比對正式網站檔案。若已合併但派送失敗，可到 Actions → TeamScore CI/CD → Run workflow 選 main 補跑。
