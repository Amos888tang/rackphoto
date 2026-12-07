# 成品架外借照片上傳系統（手機端 PWA）

部署於 GitHub Pages（`https://amos888tang.github.io/rackphoto/`）的行動版網頁應用程式，讓現場與外勤人員從手機 4G/5G 外部網路登入成品架管理系統帳號，選取外借單號並自動帶入單據資訊，拍照或從相簿批次上傳照片，直接歸檔至公司電腦對應的外借單號資料夾。

## 功能特色
- **串接現有帳密**：使用成品架管理系統帳號或工號登入，離職或停用帳號立即失效。
- **外借單查詢與核對**：支援關鍵字搜尋（單號、客戶、司機、車牌、架號），點選後自動帶入外借日期、客戶、司機、外借架數與完整外借架號。
- **手機拍照與智慧壓縮**：一鍵喚起後置鏡頭或相簿多選，前端自動校正方向並壓縮大檔，4G 網路上傳快速流暢。
- **自動依單號歸檔**：照片即時回傳公司電腦 XAMPP 後端，並以每張外借單號建立獨立資料夾存放。
- **PWA 體驗**：支援 iPhone / Android「加入主畫面」，全螢幕操作。

## 開發與建置
```bash
npm install
npm run dev      # 本機開發（預設連接 http://127.0.0.1:8080/rack-upload-api）
npm run build    # 建置 GitHub Pages 正式版
```

## 設定正式環境 API 網址
1. 編輯 `.env.production`，將 `VITE_API_BASE_URL` 設為您的 Tailscale Funnel 固定 HTTPS 網址（例如 `https://your-pc.tailxxxx.ts.net/rack-upload-api`），或於 GitHub Repository `Settings → Secrets and variables → Actions → Variables` 新增 `VITE_API_BASE_URL`。
2. 推送至 `main` 或 `master` 分支後，GitHub Actions 會自動建置並部署至 GitHub Pages。
