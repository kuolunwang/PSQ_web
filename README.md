# 兒童睡眠問卷 (PSQ) 線上版

JENESYS 2026 C 組行動計畫。純前端靜態網站，不需要伺服器程式，也不需要建置。

## 檔案

| 檔案 | 用途 |
|---|---|
| `index.html` | 網站本體（4 個步驟：說明 → 基本資料 → 問卷 → 結果） |
| `css/style.css` | 樣式（手機優先、桌機置中，含列印 / PDF 版面） |
| `js/data.js` | **所有可調整的設定與資料**：門檻、題目、BMI 表、注意事項 |
| `js/app.js` | 主程式（計分、BMI、報告、匯出） |
| `tests/harness.html` | 開發用自動化測試（不需部署） |

## 常見修改

- **陽性門檻**：`js/data.js` 的 `CONFIG.POSITIVE_CUTOFF`
- **「不知道」**：不設上限，僅 22 題全部「不知道」時無法計分，並顯示 `ALL_UNKNOWN_MESSAGE` 的觀察建議
- **BMI 表**：`js/data.js` 的 `BMI_ROWS`，抄錄自國健署 102 年 6 月 11 日公布之建議值（2.0～17.5 歲，每半歲一列）。
  依實際月齡取「不超過該年齡的最後一列」（如 8 歲 5 個月對照 8.0 列），不內插；18 歲沿用 17.5 列。
- **題目文字**：`js/data.js` 的 `QUESTIONS`

## 本機預覽

```
py -m http.server 8765 --directory psq-web
```
開啟 http://127.0.0.1:8765/ 。手機要在同一個 Wi-Fi 下測試時，改用 `--bind 0.0.0.0`，再用電腦 IP 開啟。

## 測試

瀏覽器開啟 http://127.0.0.1:8765/tests/harness.html ，畫面會列出 PASS / FAIL。

## 部署（GitHub Pages）

1. 建立 GitHub repo，把本資料夾內容（可不含 `tests/`）推上去
2. Settings → Pages → Source 選 `main` 分支根目錄
3. 取得 `https://<帳號>.github.io/<repo>/` 網址，再製作 QR Code 海報

## 使用統計（選用）

預設**不送出任何資料**。若要啟用無 cookie 的 GoatCounter：
1. 到 goatcounter.com 註冊，取得代碼（例如 `psq-tw`）
2. 在 `js/data.js` 設定 `var ANALYTICS = { provider: 'goatcounter', code: 'psq-tw' };`

只會記錄頁面瀏覽和事件名稱：`quiz-complete`、`export-pdf`、`export-image`，
**不包含任何作答內容或基本資料**。

## 隱私設計

- 不使用 localStorage、sessionStorage、cookie；資料只存在記憶體中，重新整理即消失
- 無任何後端；除選用的統計外，不會連線到外部網址
- 圖片由瀏覽器 Canvas 在本機產生；PDF 使用瀏覽器內建列印功能

## 待確認事項

- [x] 國健署 BMI 完整表格（每半歲）
- [ ] CPSQ 通訊作者授權，以及原始題目文字的確認（目前已修正附錄中的「爭扎」與「發動地」）
