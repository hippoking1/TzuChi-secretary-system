# 慈濟小祕書系統 2.0 (Tzu Chi Secretary System)

本系統為專為慈濟志工與組隊幹部打造的現代化全方位作業平台，涵蓋**活動報名與名冊分頁匯出、現場簽到點名、會議出席管理、道場值班排程、LINE 官方帳號定時推播、組織與志工名冊維護、細粒度 RBAC 權限管理**及 **Google Sheets 雙向備份中心**。

系統架構採用 **Vue 3 SPA (託管於 GitHub Pages) + Cloud Firestore + Firebase Cloud Functions v2 (Node.js 22) + LINE Messaging API**。

---

## 🌟 核心功能模組

### 1. 📅 活動管理與智慧報名系統
* **多分類與多場次發佈**：支援共修精進、法親聯誼、環保志業、慈善訪視、醫療服務、教育人文等多元分類，自訂報名起訖與名額限制（預設不限人數）。
* **志工核身與報名人數自訂**：
  * 志工依「和氣 / 互愛 / 協力」階層與姓名快速核身。
  * 報名表單可填寫「**報名人數**」（預設 1 位，可包含同行志工或家人大德）。
* **高併發防超額與自動遞補機制**：
  * 採用 Cloud Firestore Transaction 交易鎖定，精準計算剩餘名額。
  * 名額額滿自動轉為「**候補中**」；正取成員取消報名時，系統自動將第一順位候補成員依序遞補為「**已確認 (正取)**」。
* **一鍵分享功能**：
  * 點擊「📤 分享」自動產生活動專屬報名 QR Code、支援手機長按存圖。
  * 提供一鍵複製報名連結與一鍵轉傳至 LINE 聊天室/群組。
* **各活動專屬 Excel 名冊匯出 (依「各協力」獨立分頁)**：
  * 採用 `xlsx` 引擎，後台一鍵匯出該活動報名成功（已確認正取）之名單。
  * **第一頁【全部正取總表】**：彙整全體正取成員。
  * **第二頁至第 N 頁【各協力獨立工作頁】**：系統自動依志工所屬「協力」（如宜蘭協力一、宜蘭協力二、羅東協力一等）分組建立獨立分頁與人數小計，方便幹部直接發送名冊。
* **報名查詢與自助手動取消**：
  * 前台「查詢報名紀錄」支援以姓名查詢（電話末 4 碼改為選填），並可直接在線上取消報名。
* **LINE 活動行前提醒推播**：
  * 後台支援一鍵推播行前提醒給該活動已確認且綁定 LINE 的志工。
  * 每日上午 **08:30** 由 Cloud Scheduler 自動檢查隔天舉辦的活動並發送提醒訊息。

---

### 2. ✅ 現場點名簽到終端 (Check-In)
* **純淨報名成功名單**：嚴格過濾「已取消」與「候補中」紀錄，僅呈現報名成功的應到志工。
* **實時統計看板**：頂部指標與狀態標籤分別呈現「應到人數與表單數 / 已簽到 / 未簽到」。
* **極速點名與反向取消簽到**：大按鈕點名體驗，支援關鍵字即時搜尋，點錯可隨時取消簽到。
* **PWA & 離線持久化**：支援 IndexedDB 離線快取，無網路環境亦可順暢點名，連網自動同步。

---

### 3. 👥 組隊會議與出席點名
* **會議發佈與指定名單**：建立會議並自訂各協力預計出席之志工名單。
* **會議現場點名**：現場快速勾選出席狀況，掌握會議出席率。
* **LINE 開會通知推播**：一鍵向與會成員發送會議時間、地點與議程通知。

---

### 4. 🗓️ 道場值班排班系統
* **雙道場排班矩陣**：支援宜蘭園區與東港聯絡處全月排班矩陣與各時段席位管理。
* **依規則自動排班系統 (全新功能 🤖)**：
  * **和氣週輪值體系**：支援園區四個和氣每週依序輪流值班，可自訂基準週起點與循環次序。
  * **整組星期輪班演算法**：內建和氣二園區女眾班週一至週日組別名冊，依月份出現之星期次序循環自動指派整組志工。
  * **跨道場防連週與總頻率一致引擎 (全新升級 🛡️)**：
    * **嚴格道場優先序**：維持「**醫院志工 ＞ 宜蘭園區值班 ＞ 東港聯絡處值班**」優先權。
    * **滑動順延＋高優先級折抵免補（取代單點對換還班）**：聯絡處整組輪替遇園區或高優先級衝突時，原定組別依「跨道場總頻率一致」原則直接折抵免補、推進持久化滑動輪序指標，徹底根除過去單點對換導致「換班連兩週＋還班又連兩週」與 4/8 週固定共振問題。
    * **跨道場防連週冷卻護欄（前後 14 天延伸視窗）**：自動整合前序歷史出勤、當期已排與前後延伸 14 天跨場地排班，嚴格禁止「園區＋聯絡處同週重複或連續兩週值班」，並於跨道場總負載偏高時自動削峰填谷。
    * **男眾平假日雙軌最小間隔保護**：同步於平日/假日雙軌輪替全面導入跨道場最小間隔保護（硬護欄 $\ge 7$ 天、軟梯度優先拉開至 $\ge 14$ 天）與代班預支抵扣，涵蓋待補班、前瞻預拉、常規指派與代班挑選全流程。
    * **預設跨場地總量平衡與防連週儀表板**：自動排班預覽即時顯示「跨道場 0 連週」驗證狀態、全場域最小間隔天數、折抵順延與防連週冷卻順延次數統計。
  * **東港聯絡處男眾雙軌循序循環輪值 (全新 ✨)**：
    * **平日 (週一至週五)**：22 位志工名冊循序循環輪流指派。
    * **假日 (週六至週日)**：14 位志工名冊循序循環輪流指派。
    * **彈性名冊維護**：支援志工自由增刪、序號上下移動調整優先順序。
    * **跨場地衝突檢測與園區優先自動順延**：以宜蘭園區為優先，東港排班遇同日衝突時系統自動循序順延由下一位志工接替，並記錄調動提示。
  * **個人排班彈性限制與常態規則 (全新升級 ⚡)**：
    * **特定星期彈性規範**：支援為個別志工設定「**僅排星期**」（如排週一、排六日）、「**勿排星期**」（如勿排二四六、勿排一二四六）及「**優先星期**」（如排日為主，非優先日自動由下一位可用志工代班，本人於優先日補班；無人可替時仍可兜底）。
    * **臨時請假與免排區間**：支援設定個人指定起訖日期區間免排，並可切換「**順延優先補班**」或「**直接跳過免補班**」。
    * **同週受限志工前瞻預拉 (Lookahead)**：當日（如週一）若常規輪值人員不限星期，系統自動前瞻檢視同週順位內「僅能排當日星期」之受限志工並提前拉入值班，同步記錄預支代班額度，避免月底跨月欠班。
    * **名冊人員快速對調與標籤徽章**：名冊人員膠囊直覺呈現個人規則標籤（如 `[排日為主]`、`[勿排二四六]`、`[排週一]`），點擊 `⚙️` 即可直接彈窗維護；平日與假日名冊提供 `⇄` 一鍵對調移轉。
    * **排班防呆與即時提醒**：手動排班選單即時標示志工個人規則標籤；若手動排入違反個人規則之日期，席位下方與衝突面板即時警示。
  * **超額備用輪替機制自適應道場席次需求 (全新優化 ✨)**：徹底解除過去寫死 4 人之限制，各道場與班次依據基本需求席次（如東港聯絡處女眾班每日 2 位、園區女眾班 4 位、東港男眾班 1 位）自適應偵測超額人數；超過需求之組員即時呈現「備用輪替」徽章，並於自動排班時依跨月跨次指標自動遞補輪替，完美適應未來新加入道場與班次之通用性。
  * **一鍵刪除整週或整月排班 (全新 ✨)**：
    * **整月一鍵刪除**：一鍵清空當月所有已排席位並直接自 Firestore 資料庫同步刪除。
    * **整週獨立刪除**：排班表按週次清晰分組呈現，每週獨立提供「一鍵刪除此週排班」，支援彈性重置特定週次。
    * **雙軌刪除途徑**：可於頂部「🗑️ 刪除排班」視窗批次操作，亦可直接在月曆週次橫條即時清除。
  * **頂部固定控制列純色實心遮罩優化**：移除透明度改採純實心背景與實體邊界，徹底解決頁面滾動時底層文字透光疊影問題。
  * **後台規則全道場分類管理介面 (`/admin/duty-rules`)**：按道場（宜蘭園區、東港聯絡處）、眾別（男眾、女眾）、和氣（和氣一~四、全區）分類篩選與直覺導覽，提供平日/假日名冊管理與星期組別名冊管理，預留未來各和氣與各道場排班規則之擴充彈性。
* **全月志工值班行事曆公開查閱 (全新 ✨)**：
  * 前台「個人值班」(`/duty-search`) 全新支援「全月志工值班行事曆」公開瀏覽。
  * 志工無需管理員權限即可查閱當月全體值班名單、班次時段、所屬組織（和氣/互愛/協力）與聯絡電話，並支援姓名即時檢索高亮，方便在 LINE 官方帳號發起調班換班。
  * 保留「個人值班時段速查」分頁，兼顧個人出勤與整體協調需求。
* **整月志工值班名冊多維度輸出 (Excel / PDF 依協力分頁，支援眾別篩選) (全新 ✨)**：
  * **雙格式匯出**：支援原生活頁簿 Excel (`.xlsx`) 與專屬版面預覽列印 / 另存為 PDF (`.pdf`)。
  * **和氣篩選機制**：可自選「全部和氣」或個別和氣（和氣一、和氣二、和氣三、和氣四），亦支援一鍵批次產出各和氣獨立檔案。
  * **眾別彈性篩選 (全新 ✨)**：匯出時可自由選擇「全部志工 (男眾+女眾)」、「僅男眾 (男眾班)」或「僅女眾 (女眾班)」，名冊工作表、檔名與表頭標題精準自動標記眾別標籤，便於組隊個別掌握名冊。
  * **依「互愛及協力」獨立分頁**：Excel 檔案內除總表外，自動依各「互愛-協力」建立獨立 Worksheet 工作表；PDF 則依協力分頁排版與出勤簽章欄，幹部可直接列印發送。
  * **精準天文農曆對照 (`tyme4ts`)**：月曆式 PDF 值班表改採 `tyme4ts` 壽星天文曆引擎（對齊台灣中央氣象署 / 香港天文台 / GB/T 33661-2017 標準），徹底根除瀏覽器原生 `Intl` ICU 近似演算法在 2027 年春節（合朔 2/6 23:56 CST）與 2030 年春節等近午夜朔日產生之農曆偏移問題，並正確處理閏月節日判定。
  * **多入口支援**：前台值班查詢 (`/duty-search`)、後台值班月曆 (`/admin/duty-schedule`) 及資料匯出中心 (`/admin/export`) 皆可隨時一鍵匯出。
* **眾別智能過濾**：自動依男眾/女眾別過濾志工名單，快速完成每月輪值排班。
* **每日 08:30 LINE 綜合行程推播提醒**：Cloud Scheduler 每日定時向明日值班志工發送提醒推播。

---

### 5. 🔄 志工 LINE 自助調班與雙向換班系統 (全新上線 ✨)
* **雙模式自助調班**：
  * **單向轉班 (委託代班)**：志工有事無法出勤時，可直接在 LINE 點選班次並輸入指定代班人發起轉班。
  * **雙向換班 (互換班次)**：雙方志工協商後，可在 LINE 點選各自欲互換的日期班次發起換班請求。
* **多層次業務防呆檢核**：
  * **時效截止防呆**：規定必須在「值班日前一天 **20:00 (UTC+8)**」前完成確認；換班自動取兩班次較早者的前一日 20:00 為期限。
  * **性別限制檢核**：嚴格限制男眾班僅能由男眾志工接替、女眾班僅由女眾志工接替。
  * **排班衝突檢核**：自動檢查接班志工在該日是否已有同場地或跨場地的排班衝突。
  * **LINE 綁定與重複防呆**：確認接班人已綁定 LINE 以確保收到卡片通知，同一席位不可重複發起待確認申請。
* **雙方確認即時生效 (Transaction 原子交易)**：
  * 對方在 LINE 點選「✅ 同意代班 / 同意換班」後，系統透過 Firestore Transaction 瞬間完成排班席位更新，確保隔日 08:00 正確推播給最新值班志工。
* **逾期自動清理排程**：
  * 每日 **20:30 (Asia/Taipei)** 由 Cloud Scheduler 自動掃描過期申請，標記失效並推播通知雙方。
* **後台調班紀錄與管理員撤銷機制**：
  * 後台提供「🔄 志工調班紀錄查詢」(`/admin/shift-swap-log`) 介面，支援狀態、類型與關鍵字篩選。
  * 管理員享有最高權限，可於後台一鍵「↩️ 撤銷調班」並自動回復原排班席位。
* **常駐圖文選單 (Rich Menu)**：
  * 採用溫馨慈濟人文綠與大地色系設計，聊天室底部常駐【綁定身分】、【值班查詢】、【調班換班】快捷按鈕。

---

### 6. 📒 組織架構與志工名冊維護
* **三層組織架構**：維護「和氣 ➔ 互愛 ➔ 協力」樹狀層級，支援無限延伸。
* **志工名冊管理**：支援個別建檔與 **Excel / CSV 批次複製貼上快速匯入**。
* **雙向電話號碼自動同步**：
  * 志工在報名活動時若填寫了電話，系統會**自動同步更新至志工名冊**（補齊空白或更新變更後的號碼）。
  * 進入志工名冊維護時亦會自動在背景追溯同步歷史活動報名之最新電話。
* **LINE 官方帳號綁定系統**：志工掃碼或輸入身分後透過 LINE Bot 完成安全綁定，支援推播測試。

---

### 7. 🛡️ 細粒度 RBAC 權限管理系統 (5 大功能模組自由授權)
* **多角色支援**：超級管理員 (`super_admin`)、一般管理員 (`admin`)、會議召集人 (`convener`)。
* **超級管理員自由指派權限**：
  * 超級管理員可自由指派其他管理員之 5 大功能模組權限：
    1. 📅 **活動管理** (`events`)
    2. 👥 **會議管理** (`meetings`)
    3. 🗓️ **道場值班管理** (`duty`)
    4. 📒 **組織與志工管理** (`members`)
    5. 📊 **報表與系統管理** (`export`)
* **動態選單與嚴格路由守衛**：
  * 後台導覽側邊欄與行動端捷徑按鈕依使用者被授予之模組動態呈現。
  * Vue Router `beforeEach` 嚴格把關路由權限，無權限存取時自動導向儀表板並提示。
* **視覺化編輯彈窗**：超級管理員可於「管理員權限設定」中點擊「✏️ 編輯權限」勾選模組並即時持久化至 Firestore。

---

### 8. 📊 報表與 Google Sheets 備份中心
* **多格式名冊匯出**：
  * 各活動專屬依協力分頁 Excel 試算表 (`.xlsx`)。
  * 活動報名總表 CSV。
  * 道場值班表 CSV。
* **Google Sheets 雙向備份**：保留原有 Google Sheets 作為永久外部備份，後台一鍵調用 Cloud Functions 將 Firestore 最新資料同步寫回指定試算表。

---

### 9. 📱 極致行動體驗與無感快取更新 (Anti-Cache Update)
* **手機完整後台操作**：
  * 手機瀏覽後台具備完整功能（非精簡版），配備側滑抽屜選單、橫向滑動快捷標籤與卡片化自適應表格。
* **自動無感版本更新**：
  * Vite PWA 配置 `autoUpdate`、`skipWaiting` 與 `NetworkFirst` 快取策略。
  * 每次系統發佈新版本時，使用者重新整理或切換分頁即可**自動載入最新版本，無需手動清除瀏覽器 Cookie 或快取**。

---

## 🛠️ 技術棧一覽

| 領域 | 技術 / 工具 | 說明 |
| :--- | :--- | :--- |
| **前端框架** | Vue 3 (Composition API / `<script setup>`) | 現代化響應式 UI 架構 |
| **建置工具** | Vite 5 | 極速 HMR 與代碼打包優化 |
| **狀態管理** | Pinia | 模組化全域狀態管理 (Auth, Events, Members, Regs 等) |
| **前端路由** | Vue Router 4 (Hash Mode) | 支援 RBAC 路由守衛與動態權限比對 |
| **樣式系統** | 慈濟品牌 CSS 規範 + Tailwind CSS 實用類 | 琉璃藍、環保綠、智慧紫、莊嚴金 |
| **離線支援** | Vite PWA (Workbox) + IndexedDB | 離線點名與無感自動更新 |
| **試算表處理** | SheetJS (`xlsx`) | 瀏覽器端多工作頁 Excel 試算表生成與匯出 |
| **農曆換算引擎** | `tyme4ts` (壽星天文曆) | 精準天文合朔農曆換算（符合中央氣象署 / 香港天文台標準），跨瀏覽器零時區與 ICU 偏移 |
| **雲端資料庫** | Google Cloud Firestore | NoSQL 雲端資料庫，支援 Transaction 防超額與調班原子更新 |
| **雲端函式** | Firebase Cloud Functions v2 (Node.js 22) | LINE Webhook、調班原子交易、定時排程推播與 Sheets 備份 |
| **定時排程** | Google Cloud Scheduler | 每日 08:00 值班提醒 / 08:30 活動提醒 / 20:30 調班過期清理 |
| **通訊服務** | LINE Messaging API (`@line/bot-sdk`) | Push / Multicast / Flex Message 互動與圖文選單 Rich Menu |
| **版本控制** | Git + GitHub Actions | 代碼推送自動建置並發佈至 GitHub Pages |

---

## 📁 專案目錄架構

```
tzuchi-secretary-system/
├── .github/workflows/
│   └── deploy.yml              # GitHub Actions 自動建置與 Pages 部署工作流
├── functions/                  # Firebase Cloud Functions 後端
│   ├── assets/                 # Rich Menu 高解析度圖文選單圖片
│   ├── index.js                # Functions 進入點 (含 revertDutySwap 等 Callable)
│   ├── lineWebhook.js          # LINE Webhook (含 HMAC-SHA256 驗證、狀態機與指令)
│   ├── shiftSwap.js            # 志工自助調班核心業務邏輯、檢核與 Flex 產生器
│   ├── setupRichMenu.js        # LINE 圖文選單一鍵建立與預設設定腳本
│   ├── scheduledTasks.js       # Cloud Scheduler 定時任務 (08:00值班 / 08:30活動 / 20:30調班逾期)
│   ├── googleSheetsBackup.js   # Google Sheets 雙向備份同步
│   └── package.json
├── src/
│   ├── components/
│   │   ├── layout/             # Header, Footer, AdminSidebar, AdminLayout
│   │   ├── shared/             # ShareModal (QR Code / LINE 轉傳彈窗)
│   │   └── ui/                 # OrgCascader (三層組織連動選單)
│   ├── composables/            # useToast, useExport 等
│   ├── firebase/
│   │   ├── config.js           # Firebase App, Auth, Firestore 初始化 (含離線快取)
│   │   ├── auth.js             # 登入、註冊、密碼重設
│   │   └── db.js               # Firestore CRUD、Transaction 報名遞補與電話同步
│   ├── router/                 # 路由定義與 RBAC 權限攔截守衛 (含 /admin/shift-swap-log)
│   ├── stores/                 # Pinia Stores (auth, events, registrations, members, orgs, duty, meetings)
│   ├── styles/                 # 全域樣式與色彩變數
│   ├── utils/
│   │   ├── dutySchedulerEngine.js # 跨道場防連週與頻率一致自動排班核心引擎 (純計算模組)
│   │   ├── dutyExport.js       # 道場值班表 Excel / 標準月曆 PDF 匯出與精準農曆換算
│   │   └── excelExport.js      # 多工作頁 (依協力分頁) Excel 匯出核心邏輯
│   ├── views/
│   │   ├── public/             # 前台頁面 (活動列表、詳情、報名、個人報名查詢、值班查詢、LINE綁定)
│   │   └── admin/              # 後台頁面 (儀表板、活動、名單、簽到、值班、調班紀錄、會議、志工、組織、權限、匯出)
│   ├── App.vue
│   └── main.js                 # PWA Service Worker 更新監聽與 App 掛載
├── firestore.rules             # Cloud Firestore 安全性規則 (嚴格 RBAC、shiftSwapRequests 規則)
├── firestore.indexes.json      # Firestore 複合查詢索引
├── vite.config.js              # Vite 建置配置、PWA Workbox 快取規則
└── README.md
```

---

## 🚀 完整部署與上線指南 (Deployment Guide)

### 第一步：環境準備與安裝
請確保本機已安裝 **Node.js (v20 或 v22)** 與 **Git**。

```bash
# 1. 複製專案儲存庫
git clone https://github.com/hippoking1/TzuChi-secretary-system.git
cd TzuChi-secretary-system

# 2. 安裝前端依賴套件
npm install

# 3. 安裝 Cloud Functions 依賴套件
cd functions
npm install
cd ..

# 4. 安裝 Firebase CLI (若尚未安裝)
npm install -g firebase-tools
```

---

### 第二步：Firebase 專案設定
1. 前往 [Firebase Console](https://console.firebase.google.com/) 建立專案（例如：`tzuchi-secretary-system`）。
2. 升級至 **Blaze (按量計費)** 方案（運行 Cloud Functions 與 Cloud Scheduler 必要，慈濟系統日常流量皆在免費額度內）。
3. **啟用 Cloud Firestore**：
   - 地點建議選擇 `asia-east1` (台灣) 或 `asia-northeast1` (東京)。
4. **啟用 Firebase Authentication**：
   - 啟用「電子郵件 / 密碼」登入方式。
5. **取得 Web 應用程式設定**：
   - 於專案設定 ➔ 一般 ➔ 應用程式 ➔ 新增 Web 應用程式，取得 `firebaseConfig` 憑證。

---

### 第三步：環境變數配置
在專案根目錄建立 `.env.production` 與 `.env.local`：

```env
VITE_FIREBASE_API_KEY=你的_API_KEY
VITE_FIREBASE_AUTH_DOMAIN=tzuchi-secretary-system.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=tzuchi-secretary-system
VITE_FIREBASE_STORAGE_BUCKET=tzuchi-secretary-system.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=你的_SENDER_ID
VITE_FIREBASE_APP_ID=你的_APP_ID
```

---

### 第四步：部署 Firestore 安全規則與索引

```bash
# 登入 Firebase
firebase login

# 切換至目標專案
firebase use tzuchi-secretary-system

# 部署 Firestore 規則與複合索引
firebase deploy --only firestore
```

---

### 第五步：建立初始超級管理員 (Super Admin)
1. 進入 Firebase Console ➔ **Authentication** ➔ **Users** 點擊「新增使用者」，輸入管理員 Email（例如 `admin@tzuchi.org`）與自訂密碼。
2. 複製該使用者的 **UID**。
3. 進入 **Firestore Database**，在 `adminUsers` 集合中新增文件，**Document ID 填入該 UID**：
   ```json
   {
     "name": "超級管理員",
     "email": "admin@tzuchi.org",
     "role": "super_admin",
     "permissions": ["events", "meetings", "duty", "members", "export"],
     "createdAt": "2026-08-27T00:00:00.000Z"
   }
   ```

---

### 第六步：部署 Firebase Cloud Functions (LINE Bot + 定時任務)
1. 在 LINE Developers Console 建立 Messaging API Channel，取得 **Channel Access Token** 與 **Channel Secret**。
2. 設定 Cloud Functions Secrets：
   ```bash
   firebase functions:secrets:set LINE_CHANNEL_ACCESS_TOKEN
   firebase functions:secrets:set LINE_CHANNEL_SECRET
   ```
3. 部署 Cloud Functions：
   ```bash
   firebase deploy --only functions
   ```
4. 將產生的 `lineWebhook` URL（例如 `https://asia-east1-tzuchi-secretary-system.cloudfunctions.net/lineWebhook`）填入 LINE Developers 的 Webhook URL 並開啟「Use Webhook」。
5. **啟用常駐圖文選單 (Rich Menu)**：
   ```bash
   cd functions
   node setupRichMenu.js 你的_LINE_CHANNEL_ACCESS_TOKEN
   ```

---

### 第七步：GitHub Pages 前端自動化部署
1. 將程式碼推送至 GitHub `main` 分支：
   ```bash
   git add .
   git commit -m "feat: release version 2.0"
   git push origin main
   ```
2. 進入 GitHub 儲存庫 ➔ **Settings** ➔ **Pages** ➔ **Build and deployment**：
   - Source 選擇 **GitHub Actions**。
3. 每次推送至 `main` 分支，GitHub Actions 將自動完成 Vite 打包並無縫部署至 GitHub Pages！

---

## 🔒 系統維護與安全規範

* **XSS 防護**：所有前台 Markdown 說明文字皆經過 `DOMPurify` 嚴格過濾清洗。
* **防搶票超賣與調班同步**：報名遞補與調班生效一律透過 Firestore runTransaction 交易鎖定。
* **LINE Webhook 資安**：採用 HMAC-SHA256 簽名驗證，防止非 LINE 伺服器的偽冒請求。
* **快取自動失效**：Service Worker 配置 NetworkFirst 與即時生命週期監聽，保證使用者每次皆取得最新版本。

---

*慈濟小祕書系統開發團隊 敬製*

