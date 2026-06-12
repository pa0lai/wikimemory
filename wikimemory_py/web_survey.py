"""Open-web survey CLI for WikiMemory.

Run with:
    uv run wikimemory-survey --topic "LLM memory for research workflows"
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import textwrap
from typing import Any
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from xml.etree import ElementTree

DEFAULT_HEADERS = {
    "User-Agent": "WikiMemory/0.1 (+https://github.com/pa0lai/wikimemory)",
}


def main() -> None:
    parser = argparse.ArgumentParser(description="Run an open-web survey for a research topic.")
    parser.add_argument("--topic", required=True, help="Research topic or keyword")
    parser.add_argument("--json", action="store_true", help="Print raw JSON instead of markdown")
    args = parser.parse_args()

    result = {
      "topic": args.topic,
      "overview": fetch_wikipedia(args.topic),
      "papers": fetch_arxiv(args.topic),
      "references": fetch_crossref(args.topic),
    }

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return

    print(f"# WikiMemory Survey: {args.topic}\n")
    render_section("Background Overview", result["overview"])
    render_section("Paper Leads", result["papers"])
    render_section("Reference Seeds", result["references"])


def render_section(title: str, items: list[dict[str, str]]) -> None:
    print(f"## {title}")
    if not items:
        print("- No results found.\n")
        return
    for item in items:
        line = f"- [{item['title']}]({item['url']})"
        if item.get("year"):
            line += f" ({item['year']})"
        print(line)
        print(textwrap.fill(item["summary"], width=92, initial_indent="  ", subsequent_indent="  "))
    print()


def fetch_json(url: str, headers: dict[str, str] | None = None) -> dict[str, Any]:
    request = Request(url, headers={**DEFAULT_HEADERS, **(headers or {})})
    with urlopen(request, timeout=20) as response:
        return json.loads(response.read().decode("utf-8"))


def fetch_text(url: str, headers: dict[str, str] | None = None) -> str:
    request = Request(url, headers={**DEFAULT_HEADERS, **(headers or {})})
    with urlopen(request, timeout=20) as response:
        return response.read().decode("utf-8")


def fetch_wikipedia(topic: str) -> list[dict[str, str]]:
    query = urlencode(
        {
            "action": "query",
            "list": "search",
            "format": "json",
            "utf8": "1",
            "origin": "*",
            "srlimit": "4",
            "srsearch": topic,
        }
    )
    data = fetch_json(
        f"https://en.wikipedia.org/w/api.php?{query}",
        {"accept": "application/json"},
    )
    items = []
    for item in data.get("query", {}).get("search", []):
        items.append(
            {
                "title": item["title"],
                "summary": clamp_text(strip_html(item.get("snippet", ""))),
                "url": f"https://en.wikipedia.org/?curid={item['pageid']}",
                "source": "Wikipedia",
            }
        )
    return items


def fetch_arxiv(topic: str) -> list[dict[str, str]]:
    query = urlencode(
        {
            "search_query": f"all:{topic}",
            "start": "0",
            "max_results": "4",
            "sortBy": "relevance",
            "sortOrder": "descending",
        }
    )
    xml = fetch_text(
        f"https://export.arxiv.org/api/query?{query}",
        {"accept": "application/atom+xml"},
    )
    root = ElementTree.fromstring(xml)
    ns = {"atom": "http://www.w3.org/2005/Atom"}
    items = []
    for entry in root.findall("atom:entry", ns):
        title = clean_space(entry.findtext("atom:title", default="", namespaces=ns))
        summary = clamp_text(clean_space(entry.findtext("atom:summary", default="", namespaces=ns)))
        link = entry.findtext("atom:id", default="", namespaces=ns)
        published = entry.findtext("atom:published", default="", namespaces=ns)
        items.append(
            {
                "title": title,
                "summary": summary,
                "url": link,
                "source": "arXiv",
                "year": published[:4] if published else "",
            }
        )
    return items


def fetch_crossref(topic: str) -> list[dict[str, str]]:
    query = urlencode(
        {
            "query.bibliographic": topic,
            "rows": "4",
            "select": "title,URL,DOI,published,created,container-title",
        }
    )
    data = fetch_json(
        f"https://api.crossref.org/works?{query}",
        {"accept": "application/json"},
    )
    items = []
    for item in data.get("message", {}).get("items", []):
        year = (
            item.get("published", {}).get("date-parts", [[None]])[0][0]
            or item.get("created", {}).get("date-parts", [[None]])[0][0]
        )
        container = (item.get("container-title") or [""])[0]
        items.append(
            {
                "title": (item.get("title") or [item.get("DOI") or "Untitled reference"])[0],
                "summary": clamp_text(
                    f"Indexed by Crossref. Journal / venue: {container}."
                    if container
                    else "Indexed by Crossref. Suitable as a follow-up reference seed."
                ),
                "url": item.get("URL") or (f"https://doi.org/{item['DOI']}" if item.get("DOI") else "#"),
                "source": "Crossref",
                "year": str(year) if year else "",
            }
        )
    return items


def strip_html(text: str) -> str:
    return clean_space(re.sub(r"<[^>]+>", "", text))


def clean_space(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def clamp_text(text: str, limit: int = 240) -> str:
    if len(text) <= limit:
        return text
    return text[: limit - 3].rstrip() + "..."


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # pragma: no cover
        print(f"wikimemory-survey failed: {exc}", file=sys.stderr)
        raise
