# LINE 群組懶人包 BOT

這是一個部署在 Render 的 Node.js LINE BOT。使用者在 LINE 群組或 multi-person chat 中真正 tag BOT 並輸入小時數（可使用小數），例如：

```text
@BOT 3
```

BOT 會查詢最近 3 個實際小時內收到的訊息，使用 Gemini 產生少於 100 個 Unicode 字元的繁體中文白話摘要，再發回原聊天室。

可輸入 `0.5` 代表 30 分鐘，最低可輸入 1 分鐘（約 `0.01666667` 小時），最高為 168 小時。

## 重要限制

- LINE Messaging API 沒有讀取 BOT 加入前群組歷史訊息的功能。
- BOT 只能整理它加入聊天室後、成功收到 webhook 的訊息。
- 只有文字訊息會保存並送給 Gemini；圖片、貼圖、影片、音訊、檔案與其他非文字事件都不會寫入資料庫。
- 免費 Render Web Service 可能休眠，免費 Supabase 專案可能因低活躍而暫停。這個設定適合 MVP，不保證 24/7 生產穩定性。
- 免費 Gemini 額度用完時，不會自動啟用付費計費。

## 本地啟動

需求：Node.js 22 或更新版本。

```powershell
npm install
Copy-Item .env.example .env
node scripts/smoke-check.js
node src/index.js
```

把 `.env` 補上以下值：

```text
LINE_CHANNEL_ACCESS_TOKEN=
LINE_CHANNEL_SECRET=
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.1-flash-lite
DATABASE_URL=
MESSAGE_ENCRYPTION_KEY=
```

產生加密金鑰：

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## Supabase 設定

1. 建立 Supabase 免費專案。
2. 在 Database 的 Connect 選單中取得 **Session pooler** connection string。
   - 使用 Session pooler，不要使用 Direct connection。
   - Session pooler 通常是 `aws-0-<region>.pooler.supabase.com:5432`。
   - Render 與許多本地網路環境是 IPv4，Supabase Direct connection 預設是 IPv6，會造成 `DATABASE_ENOTFOUND`。
3. 將 connection string 放入 `DATABASE_URL`。
4. 程式啟動時會自動建立 `messages` 與 `summary_jobs` 資料表。
5. 每次收到 webhook 時會清理超過 14 天的訊息。

訊息文字、顯示名稱與 LINE user ID 會使用 AES-256-GCM 加密保存；日誌不會輸出訊息原文。

## Render 設定

1. 將此專案推送到 GitHub。
2. 在 Render 使用 Blueprint，選擇專案中的 `render.yaml`。
3. 於 Render Environment 補上：
   - `LINE_CHANNEL_ACCESS_TOKEN`
   - `LINE_CHANNEL_SECRET`
   - `GEMINI_API_KEY`
   - `DATABASE_URL`
   - `MESSAGE_ENCRYPTION_KEY`
4. 部署完成後取得 Render URL，例如：

```text
https://your-service.onrender.com
```

## LINE Developers 設定

在 Messaging API channel：

1. 開啟 Allow bot to join group chats。
2. 將 Webhook URL 設為：

```text
https://your-service.onrender.com/webhook
```

3. 開啟 Use webhook。
4. 將 BOT 邀請進 LINE 群組。
5. 使用真正的 LINE mention 測試：

```text
@BOT 3
```

## HTTP 端點

- `GET /`：基本服務狀態。
- `GET /health`：檢查應用程式與 Supabase PostgreSQL 連線。
- `POST /webhook`：LINE webhook，使用 LINE SDK 驗證簽章。

## 摘要流程

同一聊天室同時只能有一份摘要工作；所有聊天室合計最多同時處理 5 份工作。訊息過多時會切成最多 20 個區塊，先各自摘要，再合併成最終懶人包。

若同一聊天室目前正在整理，新的 tag 會靜默忽略。若 Render 重啟，未完成的工作會標記為失敗，使用者需要重新 tag。
