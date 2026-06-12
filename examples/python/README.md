# Python usage via `uv`

WikiMemory 現在提供一套 `uv` 管理的 Python 專案設定，適合跑範例、研究腳本與開網 survey CLI。

## Install

先安裝 `uv`：

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

接著在 repo 根目錄同步 Python 環境：

```bash
uv sync
```

## Quickstart

先啟動 WikiMemory / AgentMemory daemon：

```bash
npx -y @agentmemory/agentmemory
```

再執行 Python 範例：

```bash
uv run wikimemory-quickstart
uv run wikimemory-observe
uv run wikimemory-survey --topic "LLM memory for research workflows"
```

## Files

- `quickstart.py` — minimal save-then-search loop
- `observe_and_recall.py` — observation ingest + context rendering
- `../../wikimemory_py/web_survey.py` — open-web survey CLI
