# 官網獨立補救模組（測試版）

- 健康檢查：每30分鐘。
- 網站 meta.json 的 at 超過90分鐘：若 deploy.yml 沒有執行中工作，且距上次補救嘗試至少60分鐘，提出補救。
- 超過240分鐘：同一異常期間通知一次，回到90分鐘內後重置。
- 七類資料來源各自追蹤 failed/fallback 狀態，持續觀測異常超過240分鐘通知一次，正常後重置。網站發布時間新鮮不代表所有試算表正常。
- meta 與 GitHub API 分開監控；持續無法讀取超過240分鐘各通知一次。任何一方不可用均禁止補救觸發；若 meta 可讀，仍能檢查發布逾期及來源異常。通知失敗不阻斷其他判斷，下一輪重試。異常計時以首次觀測時間為準，非確切故障起點。

## 測試與啟用
本分支不會部署 Pages。建立**獨立** Apps Script 專案，勿貼入點燈專案。複製 Code.gs，先手動執行 watchdogTick，查看執行紀錄；預設 DRY_RUN，不會寄信或觸發部署。若要測試定時健康檢查，再手動執行 installWatchdogDryRun。正式啟用須另行核准；未設定 WATCHDOG_MODE=LIVE 時不會執行外部寫入。

正式啟用前才在 Script Properties 設置 GITHUB_TOKEN（僅 longyan-dashboard，fine-grained PAT Actions: read/write）、ADMIN_EMAIL；憑證勿寫入 GitHub。確認只有授權管理者能編輯 Apps Script，且只有一個帳號安裝觸發器。先驗證 API、發布時間、觸發冷卻及通知。停用時移除該專案的 watchdogTick 觸發器，並將 WATCHDOG_MODE 改回 DRY_RUN。

已執行19項純函式模擬（發布門檻、持續異常、資料格式）；尚未執行 Apps Script 真實環境整合測試。不保證 Google 定時觸發準時。七類來源各自通知，全面失效時可能產生多封通知；上線前應驗證通知彙整及配額。
