# 官網獨立補救模組（測試版）

- 健康檢查：每30分鐘。
- 網站 meta.json 的 at 超過90分鐘：若 deploy.yml 沒有執行中工作，且距上次補救嘗試至少60分鐘，提出補救。
- 超過240分鐘：同一異常期間通知一次，回到90分鐘內後重置。
- 資料來源異常數量獨立記錄；網站發布時間新鮮不代表所有試算表正常。
- meta 或 GitHub API 讀取失敗時停止本輪，交由 Apps Script 執行失敗紀錄處理；此版不將讀取失敗視為已知逾期。

## 測試與啟用
本分支不會部署 Pages。建立**獨立** Apps Script 專案，勿貼入點燈專案。複製 Code.gs，先手動執行 watchdogTick，查看執行紀錄；預設 DRY_RUN，不會寄信或觸發部署。若要測試定時健康檢查，再手動執行 installWatchdogDryRun。正式啟用須另行核准；未設定 WATCHDOG_MODE=LIVE 時不會執行外部寫入。

正式啟用前才在 Script Properties 設置 GITHUB_TOKEN（僅 longyan-dashboard，fine-grained PAT Actions: read/write）、ADMIN_EMAIL；憑證勿寫入 GitHub。確認只有授權管理者能編輯 Apps Script，且只有一個帳號安裝觸發器。先驗證 API、發布時間、觸發冷卻及通知。停用時移除該專案的 watchdogTick 觸發器，並將 WATCHDOG_MODE 改回 DRY_RUN。

已執行純決策函式11項模擬（90/240邊界、執行中、冷卻、已通知、無效時間等）；尚未執行 Apps Script 真實環境整合測試。不保證 Google 定時觸發準時，亦未涵蓋 API 中斷時的主動通知。
