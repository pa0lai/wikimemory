import { lstat, readFile } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import JSZip from "jszip";
import { PDFParse } from "pdf-parse";
import type { ISdk } from "iii-sdk";
import { recordAudit } from "./audit.js";
import { logger } from "../logger.js";
import type { StateKV } from "../state/kv.js";

type IngestResult = {
  path: string;
  chunks: number;
  memoriesSaved: number;
  memoryIds: string[];
  skipped?: string;
  error?: string;
};

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function xmlToPlainText(xml: string): string {
  const withBreaks = xml
    .replace(/<a:br\s*\/>/g, "\n")
    .replace(/<w:br\s*\/>/g, "\n")
    .replace(/<w:tab\s*\/>/g, "\t")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<\/a:p>/g, "\n");
  const noTags = withBreaks.replace(/<[^>]+>/g, " ");
  const decoded = decodeXmlEntities(noTags);
  return decoded
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function chunkText(text: string, chunkChars: number): string[] {
  const content = text.trim();
  if (!content) return [];
  if (content.length <= chunkChars) return [content];
  const chunks: string[] = [];
  let start = 0;
  while (start < content.length) {
    const hardEnd = Math.min(content.length, start + chunkChars);
    let end = hardEnd;
    const breakAt = content.lastIndexOf("\n\n", hardEnd);
    if (breakAt > start + Math.floor(chunkChars * 0.5)) {
      end = breakAt;
    }
    const piece = content.slice(start, end).trim();
    if (piece) chunks.push(piece);
    if (end >= content.length) break;
    start = Math.max(end - 240, start + 1);
  }
  return chunks;
}

export function parseDocumentText(ext: string, content: string | Buffer): Promise<string> {
  const normalizedExt = ext.toLowerCase();
  if (
    normalizedExt === ".txt" ||
    normalizedExt === ".md" ||
    normalizedExt === ".markdown" ||
    normalizedExt === ".csv" ||
    normalizedExt === ".json"
  ) {
    return Promise.resolve(
      (typeof content === "string" ? content : content.toString("utf-8")).trim(),
    );
  }
  if (!Buffer.isBuffer(content)) {
    return Promise.reject(new Error(`binary content required for ${normalizedExt}`));
  }
  if (normalizedExt === ".pdf") return parsePdfBuffer(content);
  if (normalizedExt === ".docx") return parseDocxBuffer(content);
  if (normalizedExt === ".pptx") return parsePptxBuffer(content);
  return Promise.reject(new Error(`unsupported extension: ${normalizedExt}`));
}

async function parsePdfBuffer(bin: Buffer): Promise<string> {
  const parser = new PDFParse({ data: bin });
  try {
    const parsed = await parser.getText();
    return (parsed.text || "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  } finally {
    await parser.destroy().catch(() => {});
  }
}

async function parseDocxBuffer(bin: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(bin);
  const names = Object.keys(zip.files)
    .filter((n) =>
      /^word\/(document|header\d+|footer\d+|footnotes|endnotes)\.xml$/i.test(n),
    )
    .sort();
  const parts: string[] = [];
  for (const name of names) {
    const f = zip.file(name);
    if (!f) continue;
    const xml = await f.async("string");
    const txt = xmlToPlainText(xml);
    if (txt) parts.push(txt);
  }
  return parts.join("\n\n").trim();
}

async function parsePptxBuffer(bin: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(bin);
  const names = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/i.test(n))
    .sort((a, b) => slideNumber(a) - slideNumber(b));
  const slides: string[] = [];
  for (const name of names) {
    const f = zip.file(name);
    if (!f) continue;
    const xml = await f.async("string");
    const txt = xmlToPlainText(xml);
    if (txt) slides.push(txt);
  }
  return slides.join("\n\n").trim();
}

async function parseDocx(filePath: string): Promise<string> {
  return parseDocxBuffer(await readFile(filePath));
}

function slideNumber(path: string): number {
  const match = path.match(/slide(\d+)\.xml$/i);
  return match ? parseInt(match[1], 10) : Number.MAX_SAFE_INTEGER;
}

async function parsePptx(filePath: string): Promise<string> {
  return parsePptxBuffer(await readFile(filePath));
}

async function parseDocument(filePath: string): Promise<string> {
  const ext = extname(filePath).toLowerCase();
  if (ext === ".pdf") return parsePdfBuffer(await readFile(filePath));
  if (ext === ".docx") return parseDocx(filePath);
  if (ext === ".pptx") return parsePptx(filePath);
  if (
    ext === ".txt" ||
    ext === ".md" ||
    ext === ".markdown" ||
    ext === ".csv" ||
    ext === ".json"
  ) {
    const raw = await readFile(filePath, "utf-8");
    return raw.trim();
  }
  throw new Error(`unsupported extension: ${ext}`);
}

export function registerDocIngestFunction(sdk: ISdk, kv: StateKV): void {
  sdk.registerFunction(
    "mem::ingest-docs",
    async (data: {
      paths?: string[];
      type?: string;
      concepts?: string[];
      chunkChars?: number;
      maxChunksPerFile?: number;
      ttlDays?: number;
    }) => {
      const rawPaths = Array.isArray(data?.paths)
        ? data.paths.filter((p): p is string => typeof p === "string" && p.trim().length > 0)
        : [];
      if (rawPaths.length === 0) {
        return { success: false, error: "paths is required" };
      }

      const memoryType = typeof data.type === "string" ? data.type : "fact";
      const concepts = Array.isArray(data.concepts)
        ? data.concepts.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
        : [];
      const chunkChars = Math.max(1200, Math.min(20000, Number(data.chunkChars) || 5000));
      const maxChunksPerFile = Math.max(
        1,
        Math.min(200, Number(data.maxChunksPerFile) || 30),
      );
      const results: IngestResult[] = [];
      const savedMemoryIds: string[] = [];

      for (const p of rawPaths) {
        const abs = resolve(p.trim());
        try {
          const stat = await lstat(abs);
          if (stat.isSymbolicLink()) {
            results.push({
              path: abs,
              chunks: 0,
              memoriesSaved: 0,
              memoryIds: [],
              skipped: "symlinks are not supported",
            });
            continue;
          }

          const content = await parseDocument(abs);
          if (!content.trim()) {
            results.push({
              path: abs,
              chunks: 0,
              memoriesSaved: 0,
              memoryIds: [],
              skipped: "empty content after parsing",
            });
            continue;
          }

          const chunks = chunkText(content, chunkChars).slice(0, maxChunksPerFile);
          let saved = 0;
          const memoryIds: string[] = [];
          for (let i = 0; i < chunks.length; i++) {
            const chunk = chunks[i];
            const payload = [
              `Document: ${basename(abs)}`,
              `Path: ${abs}`,
              `Chunk: ${i + 1}/${chunks.length}`,
              "",
              chunk,
            ].join("\n");
            const rememberRes = (await sdk.trigger({
              function_id: "mem::remember",
              payload: {
                content: payload,
                type: memoryType,
                concepts,
                files: [abs],
                ttlDays: typeof data.ttlDays === "number" ? data.ttlDays : undefined,
              },
            })) as {
              success?: boolean;
              memory?: { id?: string };
            };
            if (rememberRes?.success) {
              saved += 1;
              if (rememberRes.memory?.id) {
                savedMemoryIds.push(rememberRes.memory.id);
                memoryIds.push(rememberRes.memory.id);
              }
            }
          }

          results.push({ path: abs, chunks: chunks.length, memoriesSaved: saved, memoryIds });
        } catch (err) {
          results.push({
            path: abs,
            chunks: 0,
            memoriesSaved: 0,
            memoryIds: [],
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      try {
        await recordAudit(kv, "observe", "mem::ingest-docs", savedMemoryIds, {
          filesRequested: rawPaths.length,
          filesSucceeded: results.filter((r) => !r.error && !r.skipped).length,
          memoriesSaved: savedMemoryIds.length,
        });
      } catch {}

      logger.info("Document ingest completed", {
        files: rawPaths.length,
        saved: savedMemoryIds.length,
      });
      return {
        success: true,
        filesRequested: rawPaths.length,
        memoriesSaved: savedMemoryIds.length,
        memoryIds: savedMemoryIds,
        results,
      };
    },
  );
}
