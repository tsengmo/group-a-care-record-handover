# A 組 T1+T5：照顧紀錄與交班助理

## 簡介

本專案整合 T1「一次輸入、多處輸出照顧紀錄助理」與 T5「結構化 SBAR 交班摘要與家屬訊息草擬」，解決長照現場「同一事件多處登打」、「穩定長輩日誌重複鍵入」、「突發事件回溯」與「跨班交接遺漏」四大痛點。照服員只需在日常 LINE／Discord 工作群組回報，系統即自動去識別化、分類草擬 T1 三方紀錄（照顧日誌、護理紀錄、交班事項）與 T5 SBAR 交班摘要，並匯出多工作表 Excel 報表；所有 AI 產出皆為草擬稿，須經專業人員人工審閱確認後方可入檔或發送。本組是本次計畫中**唯一具備後端伺服器的組別**。

> ⚠️ **倫理原則**：嚴禁輸入長輩真實姓名與病歷；系統遵循「非診斷原則」與「AI 草擬、人工確認」機制，不作醫療診斷或用藥建議。

## 檔案說明

| 檔案 | 說明 |
| --- | --- |
| `index.html` | **瀏覽器展示版**（本專案根目錄）：純前端離線展示，去識別化＋T1 草擬＋T5 SBAR 皆在瀏覽器內運作，無須後端。詳見下方「瀏覽器展示版與伺服器版的差異」。 |
| `src/server.js` | Node.js HTTP 伺服器與排程進入點：首頁審閱面板、REST API（訊息接收、報表彙整、人工核稿、Excel 下載、Discord 同步）、每日定時彙整。預設埠號 3080。 |
| `src/aiProcessor.js` | T1＋T5 AI 草擬引擎：離線規則模板引擎（`classifyAndDraftT1Local`、`buildSbarSummaryLocal`），有設定 `GEMINI_API_KEY` 時以 Gemini API 潤飾 SBAR 摘要（僅傳送去識別化資料），失敗時自動降級回離線引擎。 |
| `src/anonymizer.js` | 去識別化模組：遮蔽身分證字號／手機號碼、標準化個案代號為 `Case_XXX`、標記未指名長輩稱呼為 `[待確認個案代號]`、工作人員代稱標準化為 `Staff_X`。 |
| `src/store.js` | 本機資料儲存：群組訊息寫入 `data/messages/<日期>.json`、草稿報表存於 `data/reports/`、呼叫 `xlsxWriter` 匯出 Excel 至 `data/exports/`。 |
| `src/scheduler.js` | 每日定時排程器：依 `DAILY_REPORT_TIME`（預設 17:00）自動觸發當日彙整與匯出。 |
| `src/xlsxWriter.js` | 純 Node.js 原生 `.xlsx`（OpenXML）產生器，無須安裝外部套件，直接以內建 `zlib` 產出多工作表 Excel。 |
| `src/adapters/lineWebhook.js` | LINE Messaging API Webhook：HMAC-SHA256 簽章驗證後接收群組文字訊息。 |
| `src/adapters/discordPoller.js` | Discord Bot REST API 輪詢：定時讀取指定頻道訊息（需 `DISCORD_BOT_TOKEN` 與 `DISCORD_CHANNEL_ID`）。 |
| `public/index.html` | 伺服器版人工審閱面板（需搭配伺服器 API 運作）：模擬群組回報、立即彙整與 Excel 下載、SBAR 顯示、T1 草稿人工確認核稿。 |
| `scripts/runDemo.js` | 一鍵模擬測試腳本：寫入 4 則範例群組訊息 → 去識別化 → 彙整 → 匯出 Excel。 |
| `package.json` | 專案設定（ESM、Node ≥ 18、零外部依賴）：`npm run demo`、`npm start`。 |
| `.env.example` | 環境變數範本（僅佔位符，無真實金鑰）。請複製為 `.env` 後填入，**切勿提交真實 `.env`**。 |
| `data/messages/2026-12-09.json` | 範例：2026-12-09 去識別化後群組訊息（8 筆，4 則情境各重複 2 次）。 |
| `data/reports/2026-12-09_report.json` | 範例：2026-12-09 T1＋T5 草稿報表（`aiMode: local-rule-engine`）。 |
| `data/exports/2026-12-09_照顧紀錄與SBAR交班報表.xlsx` | 範例：2026-12-09 多工作表 Excel 報表（原始訊息／T1 草稿／SBAR 摘要／家屬訊息／出勤異動）。 |
| `docs/程式及步驟.md` | 原始說明文件：系統特色與快速啟動步驟。 |

## 使用方式 / 安裝步驟

### 方式一：瀏覽器展示版（免安裝，適合快速體驗）

直接用瀏覽器開啟根目錄的 `index.html`（或部署至 GitHub Pages 等靜態主機）：

1. 點「載入 2026-12-09 範例訊息（4 則）」，或自行輸入群組訊息（支援範例快捷填入）。
2. 點「立即彙整 T1+T5 報表」，查看去識別化結果、T1 三方草稿與 SBAR 交班摘要。
3. 草稿可在頁面直接編輯，點「人工確認核稿」標記審閱狀態（僅本頁狀態，不寫入伺服器）。
4. 可下載報表 JSON 或 T1 草稿 CSV。

### 方式二：一鍵模擬測試（Node.js，不需金鑰）

```bash
node --version   # 需 Node.js ≥ 18
npm run demo
```

執行後會寫入當日範例訊息、產出草稿報表 JSON 與 Excel 至 `data/exports/`，並在終端機顯示 SBAR 摘要預覽。

### 方式三：啟動伺服器（完整功能）

```bash
# 1. 複製環境變數範本（第一次使用時）
cp .env.example .env

# 2. 依需求編輯 .env（全部選填，未設定時以離線模式運作；切勿提交真實 .env）
# 3. 啟動伺服器
npm start
# 開啟 http://localhost:3080 使用人工審閱面板
```

| 環境變數 | 必填 | 說明 |
| --- | --- | --- |
| `PORT` | 否 | 伺服器埠號，預設 `3080` |
| `DAILY_REPORT_TIME` | 否 | 每日自動彙整時間（`HH:MM`），預設 `17:00` |
| `EXPORT_DIR` | 否 | Excel 匯出目錄，預設 `./data/exports` |
| `GEMINI_API_KEY` | 否（選填） | Gemini API 金鑰；**未設定時自動使用內建離線規則與模板引擎**，功能完整可用；設定後 SBAR 摘要會再經 Gemini 潤飾（僅傳送去識別化資料），失敗時自動降級 |
| `GEMINI_MODEL` | 否 | Gemini 模型名稱，預設 `gemini-2.5-flash` |
| `LINE_CHANNEL_SECRET` | 否（選填） | LINE Channel Secret，用於 Webhook 簽章驗證；未設定則僅供本機開發測試 |
| `LINE_CHANNEL_ACCESS_TOKEN` | 否（選填） | LINE Channel Access Token |
| `DISCORD_BOT_TOKEN` | 否（選填） | Discord Bot Token，用於定時讀取頻道訊息 |
| `DISCORD_CHANNEL_ID` | 否（選填） | Discord 工作頻道 ID |

伺服器 API 一覽（`src/server.js`）：`GET /`（審閱面板）、`POST /webhook/line`、`POST /api/messages`、`GET /api/today`、`POST /api/generate-report`、`POST /api/review`、`GET /api/exports/<檔名>`、`POST /api/discord/sync`。

## 瀏覽器展示版與伺服器版的差異

根目錄 `index.html` 是**全新改寫的純前端版本**，並非直接沿用 `public/index.html`——因為 `public/index.html` 會呼叫 `/api/messages`、`/api/generate-report`、`/api/review`、`/api/today` 等伺服器 API，在 GitHub Pages 等靜態主機上無法運作；原始面板完整保留於 `public/index.html`，搭配伺服器使用。

| 功能 | 瀏覽器展示版（根目錄 `index.html`） | 伺服器版（Node.js） |
| --- | --- | --- |
| 去識別化（遮蔽個資、標準化代號） | ✅ 移植 `src/anonymizer.js`，瀏覽器內運作 | ✅ |
| T1 分類與三方草稿（離線規則引擎） | ✅ 移植 `src/aiProcessor.js` | ✅ |
| T5 SBAR 交班摘要（離線規則引擎） | ✅ 移植 `src/aiProcessor.js` | ✅ |
| 範例資料（2026-12-09 四則情境） | ✅ 內嵌於頁面 | ✅（`scripts/runDemo.js`、`data/`） |
| 草稿編輯、人工確認核稿 | ✅ 僅本頁狀態 | ✅ 寫回報表並重新匯出 Excel |
| 報表下載 | JSON / CSV 下載 | ✅ 多工作表 `.xlsx` 下載 |
| Gemini API 潤飾 SBAR | ❌ 瀏覽器無法安全存放 API 金鑰 | ✅（設定 `GEMINI_API_KEY`，選填） |
| LINE Webhook 接收訊息 | ❌ 需伺服器驗證簽章 | ✅ |
| Discord 頻道輪詢 | ❌ 需伺服器以 Bot Token 呼叫 API | ✅ |
| 訊息／報表寫入 `data/` | ❌ 瀏覽器無檔案系統寫入 | ✅ |
| 每日定時自動彙整（預設 17:00） | ❌ | ✅ |

移植時修正一個伺服器版原碼的小陷阱：`src/anonymizer.js` 以全域 `/g` 正則搭配 `.test()` 判讀身分證／電話時，`lastIndex` 狀態會使連續呼叫偶爾漏判；瀏覽器版在每次判讀前重設 `lastIndex`，其餘邏輯與伺服器版一致。

## 技術棧

- **語言／執行環境**：JavaScript（ES Modules）、Node.js ≥ 18
- **後端**：Node.js 內建 `node:http`（零外部依賴，無需 `npm install`）、`node:crypto`（LINE HMAC-SHA256 簽章驗證）、`node:zlib`（.xlsx 壓縮）
- **前端**：原生 HTML／CSS／JavaScript（審閱面板與瀏覽器展示版皆無框架、無打包步驟）
- **AI**：Google Gemini API（`gemini-2.5-flash`，選填；未設定時使用內建離線規則模板引擎，失敗自動降級）
- **訊息來源**：LINE Messaging API Webhook、Discord Bot REST API、網頁手動模擬
- **報表**：自研 OpenXML 產生器（`src/xlsxWriter.js`），輸出 5 個工作表：群組原始訊息（去識別化）、T1 照顧日誌與護理草稿、T5 SBAR 交班摘要、T5 家屬訊息草稿、人員出勤與行政提醒
- **資料儲存**：本機 JSON 檔案（`data/messages/`、`data/reports/`、`data/exports/`）

## 台語語音模組（Breeze 4 整合方向）

老人長照場域很多長輩習慣講台語。本專案規劃整合 **Breeze 4** 台語語音辨識（台大學生發起、聯發創新基地與聯發科教育基金會支持的台語 ASR 共創計畫）：長輩用台語口述、辨識成文字後，串接 T1 照顧紀錄與 T5 交班摘要，一條龍從台語口述到紀錄與交班草稿。

- 計畫介紹：https://mashdigi.com/breeze-4-taiwanese-ai-project/
- **整合方式**：模型本體不塞進本 repo，改用 API 呼叫或官方下載連結取得模型後推論；本專案只負責錄音、接收辨識文字與後續處理。
- **狀態**：待 Breeze 4 釋出可用模型／API 後接上，目前功能不受影響。

## 展示與下載

- 線上展示（GitHub Pages）：https://tsengmo.github.io/group-a-care-record-handover/
- 下載最新版（APK／EXE）：https://github.com/tsengmo/group-a-care-record-handover/releases/latest
