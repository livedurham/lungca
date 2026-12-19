# 生成肺癌指引 PDF

維護者在 GitHub 的 Actions 選擇「生成指引 PDF 並更新網站」，按 **Run workflow**。留空版本欄位時使用台北當前季度，也可指定例如 SKH-LUNGCA-2026.04-DRAFT。勾選「只測試 PDF 排版」可執行預檢。

每季先將已查核且可公開的流程圖 HTML 登錄於 publication/source，檔名使用版本編號。HTML 中的 guideline-id、guideline-checked-on、頁首、頁尾及資料查核日須與該稿一致。底稿沿用 .page 及 footer 版型供列印檢查。更新同季內容使用 -R02-DRAFT 等新編號。

生成流程將 PDF 與版本登錄保存至 docs/guidelines，再更新 App。每個版本有固定下載路徑和 SHA-256。同一版重跑可沿用原檔，新增版本保留所有舊檔。草稿的 approval 為 null。

正式指引經院方核准公開後，登錄原始核准版 PDF、SHA-256、核准日期、核准依據與實際有效起迄日。有效期間以前後版本的核定紀錄為準。治療日期查詢讀取核准版資料。

公開網站與倉庫均可查閱。院方限制公開的 PDF 或資料須保存於院內受控文件空間。
