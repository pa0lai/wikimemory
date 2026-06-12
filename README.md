# WikiMemory: 基於 AgentMemory 的 LLM Wiki 式研究記憶工作台

WikiMemory 是把 AgentMemory 的長期記憶能力，重新整理成適合研究工作與期末報告展示的版本。核心流程是：

- 用 `viewer` 做研究工作台與 live demo
- 用開網 survey 盤點主題、論文與參考來源
- 把選中的 arXiv 論文抓全文 PDF、用 parser 轉成文件
- 把文件內容餵回記憶與圖譜，做後續問答與關聯探索

## 這次保留的重點

- `src/viewer/index.html`
  現在是主要前端，已改成 `WikiMemory Research Dashboard`
- `Survey` 分頁
  可查 Wikipedia、arXiv、Crossref，並可勾選要匯入的論文
- 論文全文匯入
  會抓 arXiv PDF、解析全文、存成 `imported_markdown/uploaded/*.pdf.md`
- 知識圖譜串接
  匯入後會走既有 ingest 流程，讓文件能進記憶與 graph
- `uv` Python 工具
  提供簡單 CLI，方便做 quickstart、observe、survey 腳本

## 專案結構

```text
project/
├── src/
│   ├── viewer/              主展示介面
│   ├── triggers/api.ts      survey / documents / import API
│   └── functions/           ingest、memory、graph 等核心功能
├── wikimemory_py/           uv 管理的 Python CLI
├── examples/python/         Python wrapper 範例
├── .env.example
├── pyproject.toml
└── README.md
```

## 快速開始

### 1. 安裝 Node 依賴

```bash
npm install
```

### 2. 使用 uv 準備 Python 環境

```bash
uv sync
```

### 3. 準備環境變數

```bash
cp .env.example .env
```

如果要啟用實際模型，再補上自己的 provider key。

### 4. 啟動 WikiMemory

```bash
npx @agentmemory/agentmemory
```

啟動後可直接打開：

- Viewer: `http://127.0.0.1:3113`
- API: `http://127.0.0.1:3111/agentmemory/*`

## Survey 流程

在 viewer 的 `Survey` 分頁中：

1. 輸入研究主題
2. 查詢 Wikipedia / arXiv / Crossref
3. 勾選想加入的論文
4. 匯入後由後端抓全文 PDF
5. 用 parser 解析並存進文件
6. 觸發記憶與圖譜更新

## Python CLI

```bash
uv run wikimemory-quickstart
uv run wikimemory-observe
uv run wikimemory-survey --topic "LLM memory for research workflows"
```

## 適合展示的主題

- LLM 長期記憶工作台
- 文獻 survey 到知識圖譜的串接流程
- 研究資料如何被保存、回查、重用
- AgentMemory 如何轉成研究導向的 Wiki 式工作台
