# AgentMemory Custom 功能與技術細節說明

更新日期：2026-05-22  
適用版本：`@agentmemory/agentmemory` `0.9.12`（本 repo 實際運行版本）

---

## 1. 系統定位

本專案是以 `iii-engine` 為底層的「可持久化記憶系統 + 檢索 + 編排層」，同時提供：

- REST API（Web / 服務整合）
- MCP Tools（給 Agent 直接調用）
- Viewer（前端可視化與操作）

核心能力是把 session 內的觀察資料轉為可重用記憶，並在問答/工具調用時做檢索、注入與治理。

---

## 2. 目前部署拓樸（你現在這套）

### 2.1 External（對外）

- Viewer: `3113`
- iii REST: `3111`（容器內路由）
- iii Streams: `3112`
- 文件來源：`/workspace/docs_external`

對應檔案：`docker-compose.yml`

### 2.2 Internal（內部）

- Viewer: `3213`
- iii REST: `3211`
- iii Streams: `3212`
- 文件來源：`/workspace/docs_internal`

對應檔案：`docker-compose.internal-qa.yml`

---

## 3. 架構分層

### 3.1 事件與資料層

- Session lifecycle：`session_start` / `session_end` / `stop`
- Observation ingestion：各 hook 事件進入 `mem::observe`
- KV 儲存：`src/state/schema.ts` 定義完整 state scopes

### 3.2 記憶層

- Episodic（觀察）
- Semantic / Procedural（語義與程序性記憶）
- Lessons / Insights / Crystals（治理與抽象層）
- Slots（可編輯固定記憶）

### 3.3 檢索層

- BM25
- Vector（embedding provider）
- Graph（可選）
- Hybrid Search（加權融合）

### 3.4 編排層（Orchestration）

- Actions / Frontier / Leases
- Routines / Signals / Checkpoints
- Sentinels / Sketches / Facets

### 3.5 服務介面層

- REST endpoints（133）
- MCP tools（52）
- Viewer tabs

---

## 4. 核心資料模型（重點）

主要型別定義於 `src/types.ts`：

- `Session`
- `CompressedObservation`
- `Memory`
- `SessionSummary`
- `MemorySlot`
- `Action` / `ActionEdge`
- `Crystal`
- `Lesson`
- `Insight`
- `GraphNode` / `GraphEdge`

KV scope 定義於 `src/state/schema.ts`，例如：

- `mem:sessions`
- `mem:memories`
- `mem:obs:<sessionId>`
- `mem:graph:nodes` / `mem:graph:edges`
- `mem:actions` / `mem:crystals` / `mem:lessons` / `mem:insights`
- `mem:slots` / `mem:slots:global`

---

## 5. 問答（Web QA）實際流程

對應：`/agentmemory/chat` 與 `src/triggers/api.ts`

1. 收到問題（含 sessionId/project/messages）
2. 做記憶 + 圖檢索（依開關）
3. 呼叫 LLM 生成答案
4. 後處理：
   - `mem::observe`
   - 可選 `mem::graph-extract`
   - 可選 `mem::slot-reflect`
   - 可選 `mem::consolidate-pipeline`
   - WebQA 治理鏈（已客製）

### 5.1 目前已客製的 WebQA 治理鏈

- 開關：`AGENTMEMORY_WEBQA_GOVERNANCE`（預設開）
- 只有「高價值回答」才建 action（避免每題都建）
- 高價值條件（任一成立）：
  - 回答長度 >= 700 字
  - 有明確步驟結構（編號/條列）
  - 引用 >= 2 且非不確定語氣

鏈路：

- `action-create` → `action-update(done)` → `crystallize` → `lesson-save`

---

## 6. Viewer（前端）目前行為

對應：`src/viewer/index.html`

### 6.1 全域 UI 元件

- Header
  - 顯示產品名、版本、日期
  - 提供 `LIGHT / DARK` 主題切換
  - 顯示 WebSocket live update 狀態
- Feature strip
  - 顯示目前核心功能是否開啟：
    - `graph`
    - `auto-compress`
    - `consolidation`
    - `inject-context`
    - `slots`
    - `reflect`
- Tab help
  - 顯示目前分頁的用途說明

### 6.2 Quick Actions（頁面上方快捷按鈕）

- `重建 KG`
  - 直接觸發從記憶重建知識圖譜
- `刷新圖譜`
  - 重新載入圖譜畫面與統計，不做重建
- `文件問答`
  - 直接切到 `問答` 分頁
- `查看記憶`
  - 直接切到 `記憶` 分頁
- `索引維護`
  - 直接切到 `索引` 分頁
- `顯示進階分頁`
  - 顯示或隱藏進階 tabs

### 6.3 主要 Tabs 與用途

- `問答`
  - 文件 QA 主入口，帶 session、記憶檢索、圖譜檢索與來源引用
- `文件`
  - 顯示文件清單、文件內容與單篇摘要
- `索引`
  - 顯示模型、embedding、文件數、記憶數與索引狀態
  - 可執行 KG 重建與刷新
- `總覽`
  - 顯示 health、sessions、memories、graph、audit、lessons、crystals 等總覽數據
- `圖譜`
  - 顯示互動式知識圖譜
- `記憶`
  - 顯示記憶條目與欄位資訊

### 6.4 進階 Tabs（顯示進階分頁後）

- `時間軸`
  - 依時間序列查看 observation / event 演進
- `會話`
  - 查看 session 清單與單次 session 細節
- `Lessons`
  - 查看沉澱後的規則與教訓
- `Actions`
  - 查看待辦、阻塞、完成狀態與 frontier
- `Crystals`
  - 查看被壓縮後的成果摘要
- `Audit`
  - 查看治理與系統操作紀錄
- `活動`
  - 查看跨 session 的近期活動流
- `Profile`
  - 查看專案側寫、熱點與摘要
- `Replay`
  - 回放單次 session 的觀察與決策歷程

### 6.5 Viewer 中仍有實作但目前未放在主 tab bar 的功能

- `研究地圖`
  - 根據內容整理主題與觀點脈絡
- `實驗整理`
  - 抽取實驗元素與結論形成報告
- `反向提問`
  - 從現有內容反推出下一步值得問的問題

這三個 view 目前在前端程式仍存在，也有 API 呼叫邏輯，但現在的 SOP QA 介面沒有把它們放在主 tab bar。

### 6.6 Ask 頁面（已客製）

- 對話採「累積回合」顯示（像 OpenWebUI）
- 新問答不覆蓋舊答案
- 每回合 Sources 獨立顯示
- Sources 預設收合（`<details>` 不預設 `open`）

### 6.7 Session 行為

- Ask sessionId 會寫入 localStorage
- 視窗關閉/離開頁面會送 `/agentmemory/session/end`（beacon/fetch keepalive）

---

## 7. 功能模組地圖（註冊於 `src/index.ts`）

系統啟動時註冊的主要功能群：

- 搜尋與上下文：search/context/summarize/file-index/smart-search
- 記憶演化：remember/enrich/evict/evolve/relations/profile/timeline
- 圖譜與彙整：graph/consolidation/consolidation-pipeline/reflect
- 治理：audit/governance/retention/verify/cascade
- 編排：actions/frontier/leases/routines/signals/checkpoints
- 協作：team/mesh/branch-aware
- 知識工件：crystallize/lessons/insights/obsidian-export
- 進階：facets/sentinels/sketches/flow-compress/replay/doc-ingest

---

## 8. 主要 Feature Flags / 環境變數

常用開關：

- `GRAPH_EXTRACTION_ENABLED`
- `CONSOLIDATION_ENABLED`
- `AGENTMEMORY_AUTO_COMPRESS`
- `AGENTMEMORY_INJECT_CONTEXT`
- `AGENTMEMORY_SLOTS`
- `AGENTMEMORY_REFLECT`
- `AGENTMEMORY_PAPER_GRAPH_ENABLED`
- `AGENTMEMORY_WEBQA_GOVERNANCE`

運維相關：

- `AGENTMEMORY_SECRET`
- `AGENTMEMORY_URL`
- `AGENTMEMORY_VIEWER_URL`
- `AGENTMEMORY_III_VERSION`
- `AUTO_FORGET_ENABLED`
- `AUTO_FORGET_INTERVAL_MS`
- `CONSOLIDATION_INTERVAL_MS`
- `LESSON_DECAY_ENABLED`
- `INSIGHT_DECAY_ENABLED`

完整掃描到的變數名見附錄 B。

---

## 9. MCP Tools（52）

本專案目前對外暴露 52 個 MCP tools，範圍包含：

- 記憶檢索與寫入
- 圖譜、關聯與審計
- 任務編排（action/frontier/lease/routine/signal/checkpoint）
- 治理（lesson/reflect/insight/crystal/facet/verify）
- 匯出、快照、團隊同步、slot 管理

完整名稱見附錄 A。

---

## 10. REST API（133）

`src/triggers/api.ts` 目前註冊 133 條 REST endpoints。包含：

- 問答與檢索：`/chat` `/ask` `/search` `/smart-search`
- 文件流：`/documents` `/documents/read` `/documents/summary`
- 記憶流：`/observe` `/remember` `/forget` `/memories`
- 圖譜流：`/graph/*`
- 編排流：`/actions/*` `/frontier` `/next` `/leases/*`
- 治理流：`/audit` `/governance/*` `/lessons/*` `/insights/*`
- 運維流：`/health` `/livez` `/index/status` `/config/flags`
- 客製端點：`/webqa/cleanup-tests`

完整列表見附錄 C。

---

## 11. 近期客製內容（你這套）

1. External / Internal 雙容器分離（3113 / 3213）
2. Web QA 流程接入 slots/reflect/consolidation/governance
3. 高價值回答才建 Action
4. Viewer Ask 改成對話累積顯示、Sources 預設收合
5. 新增測試資料清理端點：`POST /agentmemory/webqa/cleanup-tests`
6. Session 列表容錯（過濾壞資料避免卡 `Loading sessions...`）

---

## 12. 風險與注意事項

- `AGENTMEMORY_AUTO_COMPRESS=true`：LLM token 消耗會明顯增加
- `AGENTMEMORY_INJECT_CONTEXT=true`：每回合注入上下文，token 成本再上升
- `CONSOLIDATION/REFLECT` 需要足夠資料量，資料稀疏時會顯示 `skipped`
- `paperGraph` 關閉時，論文圖功能不會產生內容

---

## 附錄 A：MCP Tools 清單（52）

```text
memory_recall
memory_compress_file
memory_save
memory_ingest_docs
memory_file_history
memory_patterns
memory_sessions
memory_smart_search
memory_vision_search
memory_timeline
memory_profile
memory_export
memory_relations
memory_claude_bridge_sync
memory_graph_query
memory_consolidate
memory_team_share
memory_team_feed
memory_audit
memory_governance_delete
memory_snapshot_create
memory_action_create
memory_action_update
memory_frontier
memory_next
memory_lease
memory_routine_run
memory_signal_send
memory_signal_read
memory_checkpoint
memory_mesh_sync
memory_sentinel_create
memory_sentinel_trigger
memory_sketch_create
memory_sketch_promote
memory_crystallize
memory_diagnose
memory_heal
memory_facet_tag
memory_facet_query
memory_verify
memory_lesson_save
memory_lesson_recall
memory_obsidian_export
memory_reflect
memory_insight_list
memory_slot_list
memory_slot_get
memory_slot_create
memory_slot_append
memory_slot_replace
memory_slot_delete
```

## 附錄 B：環境變數清單（掃描）

```text
AGENTMEMORY_ALLOW_AGENT_SDK
AGENTMEMORY_AUTO_COMPRESS
AGENTMEMORY_DEBUG
AGENTMEMORY_DROP_STALE_INDEX
AGENTMEMORY_EXPORT_ROOT
AGENTMEMORY_FORCE_PROXY
AGENTMEMORY_GRAPH_WEIGHT
AGENTMEMORY_III_VERSION
AGENTMEMORY_IMAGE_EMBEDDINGS
AGENTMEMORY_IMAGE_STORE_MAX_BYTES
AGENTMEMORY_INJECT_CONTEXT
AGENTMEMORY_PAPER_GRAPH_ENABLED
AGENTMEMORY_PROBE_TIMEOUT_MS
AGENTMEMORY_REFLECT
AGENTMEMORY_SDK_CHILD
AGENTMEMORY_SECRET
AGENTMEMORY_SLOTS
AGENTMEMORY_TOOLS
AGENTMEMORY_URL
AGENTMEMORY_VIEWER_NONCE__
AGENTMEMORY_VIEWER_URL
AGENTMEMORY_WEBQA_GOVERNANCE
AUTO_FORGET_ENABLED
AUTO_FORGET_INTERVAL_MS
CONSOLIDATION_ENABLED
CONSOLIDATION_INTERVAL_MS
GRAPH_EXTRACTION_ENABLED
INSIGHT_DECAY_ENABLED
LESSON_DECAY_ENABLED
```

## 附錄 C：REST Endpoints 完整清單（133）

> 來源：`src/triggers/api.ts` 自動抽取（method + api_path）

```text
GET    /agentmemory/actions
POST   /agentmemory/actions
POST   /agentmemory/actions/edges
GET    /agentmemory/actions/get
POST   /agentmemory/actions/update
POST   /agentmemory/ask
GET    /agentmemory/audit
POST   /agentmemory/auto-forget
GET    /agentmemory/branch/detect
GET    /agentmemory/branch/sessions
GET    /agentmemory/branch/worktrees
POST   /agentmemory/cascade-update
POST   /agentmemory/chat
GET    /agentmemory/checkpoints
POST   /agentmemory/checkpoints
POST   /agentmemory/checkpoints/resolve
GET    /agentmemory/claude-bridge/read
POST   /agentmemory/claude-bridge/sync
POST   /agentmemory/compress-file
GET    /agentmemory/config/flags
POST   /agentmemory/consolidate
POST   /agentmemory/consolidate-pipeline
POST   /agentmemory/context
GET    /agentmemory/crystals
POST   /agentmemory/crystals/auto
POST   /agentmemory/crystals/create
POST   /agentmemory/diagnostics
POST   /agentmemory/diagnostics/heal
GET    /agentmemory/documents
GET    /agentmemory/documents/read
POST   /agentmemory/documents/summary
POST   /agentmemory/enrich
POST   /agentmemory/evict
POST   /agentmemory/evolve
POST   /agentmemory/experiments
GET    /agentmemory/export
GET    /agentmemory/facets
POST   /agentmemory/facets
POST   /agentmemory/facets/query
POST   /agentmemory/facets/remove
GET    /agentmemory/facets/stats
POST   /agentmemory/file-context
POST   /agentmemory/flow/compress
POST   /agentmemory/forget
GET    /agentmemory/frontier
POST   /agentmemory/generate-rules
POST   /agentmemory/governance/bulk-delete
DELETE /agentmemory/governance/memories
POST   /agentmemory/graph/build-papers
POST   /agentmemory/graph/extract
POST   /agentmemory/graph/query
POST   /agentmemory/graph/rebuild-from-memories
GET    /agentmemory/graph/stats
GET    /agentmemory/health
POST   /agentmemory/import
GET    /agentmemory/index/status
GET    /agentmemory/insights
POST   /agentmemory/insights/search
POST   /agentmemory/leases/acquire
POST   /agentmemory/leases/release
POST   /agentmemory/leases/renew
GET    /agentmemory/lessons
POST   /agentmemory/lessons
POST   /agentmemory/lessons/search
POST   /agentmemory/lessons/strengthen
GET    /agentmemory/livez
GET    /agentmemory/memories
GET    /agentmemory/memories/:id
GET    /agentmemory/mesh/export
GET    /agentmemory/mesh/peers
POST   /agentmemory/mesh/peers
POST   /agentmemory/mesh/receive
POST   /agentmemory/mesh/sync
POST   /agentmemory/migrate
GET    /agentmemory/next
GET    /agentmemory/observations
POST   /agentmemory/observe
POST   /agentmemory/obsidian/export
POST   /agentmemory/patterns
GET    /agentmemory/procedural
GET    /agentmemory/profile
POST   /agentmemory/reflect
GET    /agentmemory/relations
POST   /agentmemory/relations
POST   /agentmemory/remember
POST   /agentmemory/replay/import-jsonl
GET    /agentmemory/replay/load
GET    /agentmemory/replay/sessions
POST   /agentmemory/research-map
GET    /agentmemory/routines
POST   /agentmemory/routines
POST   /agentmemory/routines/run
GET    /agentmemory/routines/status
POST   /agentmemory/search
GET    /agentmemory/semantic
GET    /agentmemory/sentinels
POST   /agentmemory/sentinels
POST   /agentmemory/sentinels/cancel
POST   /agentmemory/sentinels/check
POST   /agentmemory/sentinels/trigger
POST   /agentmemory/session/end
POST   /agentmemory/session/start
GET    /agentmemory/sessions
GET    /agentmemory/signals
POST   /agentmemory/signals/send
GET    /agentmemory/sketches
POST   /agentmemory/sketches
POST   /agentmemory/sketches/add
POST   /agentmemory/sketches/discard
POST   /agentmemory/sketches/gc
POST   /agentmemory/sketches/promote
DELETE /agentmemory/slot
GET    /agentmemory/slot
POST   /agentmemory/slot
POST   /agentmemory/slot/append
POST   /agentmemory/slot/reflect
POST   /agentmemory/slot/replace
GET    /agentmemory/slots
POST   /agentmemory/smart-search
POST   /agentmemory/snapshot/create
POST   /agentmemory/snapshot/restore
GET    /agentmemory/snapshots
POST   /agentmemory/suggestions
POST   /agentmemory/summarize
GET    /agentmemory/team/feed
GET    /agentmemory/team/profile
POST   /agentmemory/team/share
POST   /agentmemory/timeline
POST   /agentmemory/verify
GET    /agentmemory/viewer
POST   /agentmemory/vision-embed
POST   /agentmemory/vision-search
POST   /agentmemory/webqa/cleanup-tests
```

---

## 附錄 D：Upstream AgentMemory vs This Customized Version

> Presentation-friendly summary in English Markdown.

| Area | Upstream `agentmemory` | This customized version |
|---|---|---|
| Product positioning | General-purpose memory engine and MCP memory substrate | SOP and document QA workbench built on top of the memory engine |
| Deployment topology | Usually deployed as a single environment | Split into `external` and `internal` environments (`3113 / 3213`) |
| Primary user experience | API- and tool-centric memory platform | End-user-facing document QA interface with operational workflows |
| Main usage scenario | Agent memory, retrieval, orchestration, governance | Shared knowledge workspace for SOP lookup, document QA, and internal knowledge operations |
| Document management | Core ingestion exists, but not centered on a document workbench UX | Document list, preview, summary, upload, delete, re-ingest, and per-document graph extraction |
| Web QA flow | Base chat / retrieval capability | Productized document QA flow with session handling, source display, and memory + graph retrieval |
| Retrieval strategy | Memory retrieval and optional graph capabilities | Hybrid retrieval for document QA, combining memory retrieval, graph retrieval, and source-oriented answer rendering |
| Knowledge graph updates | Graph features exist, often triggered separately | Supports incremental graph extraction after document upload and graph pruning after document deletion |
| Viewer experience | Generic viewer for memory and system inspection | Customized viewer focused on document QA, SOP workflows, and simplified navigation |
| Chat UX | Standard viewer interaction pattern | OpenWebUI-like cumulative chat, preserving previous turns instead of replacing them |
| Citation UX | Raw source visibility depends on the default viewer flow | Clickable citations such as `[M1]`, `[M1, M2]`, and `[G1]` with source drill-down behavior |
| Model control | Commonly controlled through configuration or environment variables | Frontend model selector plus `thinking effort` selector for QA runs |
| Live updates | Original stream-based update model | Same-origin live updates through `/agentmemory/live`, integrated into the customized viewer |
| Governance in QA | Governance tools exist as platform capabilities | Web QA pipeline directly integrates graph extraction, slots, reflect, consolidation, and governance |
| Action creation policy | Typically tool- or workflow-driven | Automatically creates actions only for high-value answers to reduce operational noise |
| Operational feedback after doc changes | Manual refresh is more common | Document actions trigger coordinated refresh of documents, graph, indexing, dashboard, and memories |
| Intended outcome | Flexible memory substrate for agents and tools | Ready-to-use knowledge workbench for teams running document-centric QA workflows |

### One-line summary

Upstream `agentmemory` is primarily a **general memory engine**, while this customized version is a **document QA product/workbench built on top of that engine**.
