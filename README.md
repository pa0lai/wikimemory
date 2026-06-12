# WikiMemory

> 以 LLM Wiki 概念打造的研究型記憶工作台，基於 [rohitg00/agentmemory](https://github.com/rohitg00/agentmemory) 擴展實作。

把每篇 arXiv 論文當成 wiki 條目注入記憶系統，用知識圖譜串連概念與引用關係，讓 LLM 能在累積的研究文獻上做問答、比較與合成。

## 功能亮點

| 功能 | 說明 |
|---|---|
| **Open-Web Survey** | 輸入研究主題，即時查 Wikipedia + arXiv + Crossref |
| **論文全文匯入** | 勾選論文 → 自動抓 PDF → 解析為 Markdown → 進入記憶與圖譜 |
| **Chat 問答** | 多輪對話，混合記憶 + 知識圖譜 context，支援中文查詢 |
| **論文快速比較** | 勾選兩篇文件，LLM 自動產生結構化對比表 |
| **研究報告匯出** | 整合研究地圖、實驗整理、Lessons → 下載完整 Markdown 報告 |
| **互動式知識圖譜** | Canvas force simulation，支援節點 / 邊類型篩選 |
| **記憶生命週期** | Lessons、Crystals、Actions、Timeline 等完整 memory pipeline |

## 快速開始

### 1. 安裝依賴

```bash
npm install
uv sync          # Python 工具（需要 uv）
```

### 2. 環境設定

```bash
cp .env.example .env
# 填入 GEMINI_API_KEY（或其他 provider 的 key）
```

### 3. 啟動

```bash
npx iii --config iii-config.yaml   # 啟動 API server（port 3111）
node dist/index.mjs                # 啟動 viewer（port 3113）
```

或用 Docker：

```bash
docker compose up
```

瀏覽器開 `http://localhost:3113`。

## 專案結構

```
src/
├── viewer/index.html     研究工作台前端（16 個分頁）
├── viewer/server.ts      Viewer HTTP server + proxy
├── triggers/api.ts       所有 REST API（survey、chat、documents、graph…）
├── functions/            memory、graph、embedding 等核心函式
└── providers/            LLM / embedding provider 抽象層

wikimemory_py/            Python CLI 輔助工具
imported_markdown/        匯入論文的 Markdown 存放位置（gitignored）
data/                     KV 資料庫（gitignored）
```

## 環境變數

| 變數 | 說明 | 範例 |
|---|---|---|
| `GEMINI_API_KEY` | Gemini API 金鑰 | `AIza...` |
| `GEMINI_MODEL` | LLM 模型 | `gemini-3.1-flash-lite` |
| `EMBEDDING_PROVIDER` | embedding provider | `gemini` |
| `GEMINI_EMBEDDING_MODEL` | embedding 模型 | `gemini-embedding-2` |
| `GEMINI_EMBEDDING_DIMENSIONS` | 向量維度 | `768` |
| `GRAPH_EXTRACTION_ENABLED` | 啟用 LLM 圖譜抽取 | `true` |
| `CONSOLIDATION_ENABLED` | 啟用記憶鞏固 | `true` |

完整設定請參考 `.env.example`。

## Python CLI

```bash
uv run wikimemory-quickstart
uv run wikimemory-observe
uv run wikimemory-survey --topic "LLM memory for research workflows"
```

## 與原始 agentmemory 的差異

詳細改動說明見 [CUSTOM_CHANGES_TW.md](CUSTOM_CHANGES_TW.md)。

主要擴展：
- 研究導向 API（survey、chat、research-map、experiments、suggestions）
- 確定性論文圖譜建構器（paper / source 節點型別）
- 中文查詢 BM25 fallback + arXiv ID boosting
- 16 分頁 Research Dashboard Viewer（Markdown + KaTeX 渲染）
- 論文比較、報告匯出、圖譜邊篩選等前端功能

## License

Apache-2.0，同上游 [rohitg00/agentmemory](https://github.com/rohitg00/agentmemory)。
