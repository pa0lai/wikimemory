import {
  createServer,
  type Server,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { createReadStream, existsSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import WebSocket from "ws";
import { renderViewerDocument } from "./document.js";

const ALLOWED_ORIGINS = (
  process.env.VIEWER_ALLOWED_ORIGINS ||
  "*"
)
  .split(",")
  .map((o) => o.trim());

function getProxyTimeoutMs(): number {
  const raw = process.env.VIEWER_PROXY_TIMEOUT_MS;
  const parsed = raw ? parseInt(raw, 10) : NaN;
  if (!Number.isFinite(parsed)) return 120000;
  return Math.max(1000, Math.min(parsed, 600000));
}

function corsHeaders(req: IncomingMessage): Record<string, string> {
  const origin = req.headers.origin || "";
  const allowed = ALLOWED_ORIGINS.includes("*")
    ? origin || "*"
    : ALLOWED_ORIGINS.includes(origin)
    ? origin
    : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    Vary: "Origin",
  };
}

function json(
  res: ServerResponse,
  status: number,
  data: unknown,
  req?: IncomingMessage,
): void {
  const body = JSON.stringify(data);
  const cors = req
    ? corsHeaders(req)
    : { "Access-Control-Allow-Origin": ALLOWED_ORIGINS[0], Vary: "Origin" };
  res.writeHead(status, { ...cors, "Content-Type": "application/json" });
  res.end(body);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 1_000_000) {
        req.destroy();
        reject(new Error("too large"));
        return;
      }
      data += chunk.toString();
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

export function startViewerServer(
  port: number,
  _kv: unknown,
  _sdk: unknown,
  secret?: string,
  restPort?: number,
): Server {
  const resolvedRestPort = restPort ?? port - 2;
  const resolvedStreamsPort = resolvedRestPort + 1;
  const restHost = process.env.VIEWER_REST_HOST || "127.0.0.1";
  const host = process.env.VIEWER_HOST || "127.0.0.1";
  const katexRoot = normalize(resolve(process.cwd(), "node_modules", "katex", "dist"));

  const server = createServer(async (req, res) => {
    const raw = req.url || "/";
    const qIdx = raw.indexOf("?");
    const pathname = qIdx >= 0 ? raw.slice(0, qIdx) : raw;
    const qs = qIdx >= 0 ? raw.slice(qIdx + 1) : "";
    const method = req.method || "GET";

    if (method === "OPTIONS") {
      res.writeHead(204, {
        ...corsHeaders(req),
        "Access-Control-Max-Age": "86400",
      });
      res.end();
      return;
    }

    if (
      method === "GET" &&
      (pathname === "/" ||
        pathname === "/viewer" ||
        pathname === "/agentmemory/viewer")
    ) {
      const rendered = renderViewerDocument();
      if (rendered.found) {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": rendered.csp,
          "Cache-Control": "no-cache",
        });
        res.end(rendered.html);
        return;
      }
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("viewer not found");
      return;
    }

    if (method === "GET" && pathname === "/agentmemory/live") {
      try {
        await proxyLiveStream(restHost, resolvedStreamsPort, req, res);
      } catch (err) {
        console.error("[viewer] live stream proxy error:", err);
        if (!res.headersSent) {
          json(res, 502, { error: "live stream unavailable" }, req);
        } else {
          res.end();
        }
      }
      return;
    }

    if (method === "GET" && pathname.startsWith("/vendor/katex/")) {
      const rel = pathname.slice("/vendor/katex/".length);
      const filePath = normalize(join(katexRoot, rel));
      if (!filePath.startsWith(katexRoot) || !existsSync(filePath)) {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("not found");
        return;
      }
      const contentType =
        extname(filePath) === ".css" ? "text/css; charset=utf-8" :
        extname(filePath) === ".js" ? "application/javascript; charset=utf-8" :
        extname(filePath) === ".woff2" ? "font/woff2" :
        extname(filePath) === ".woff" ? "font/woff" :
        extname(filePath) === ".ttf" ? "font/ttf" :
        "application/octet-stream";
      res.writeHead(200, {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=86400",
      });
      createReadStream(filePath).pipe(res);
      return;
    }

    try {
      await proxyToRestApi(restHost, resolvedRestPort, pathname, qs, method, req, res, secret);
    } catch (err) {
      console.error(`[viewer] proxy error on ${method} ${pathname}:`, err);
      json(res, 502, { error: "upstream error" }, req);
    }
  });

  server.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") {
      console.warn(`[agentmemory] Viewer port ${port} already in use, skipping viewer.`);
    } else {
      console.error(`[agentmemory] Viewer error:`, err.message);
    }
  });

  server.listen(port, host, () => {
    const shownHost = host === "0.0.0.0" ? "localhost" : host;
    console.log(`[agentmemory] Viewer: http://${shownHost}:${port}`);
  });

  return server;
}

async function proxyToRestApi(
  restHost: string,
  restPort: number,
  pathname: string,
  qs: string,
  method: string,
  req: IncomingMessage,
  res: ServerResponse,
  secret?: string,
): Promise<void> {
  const upstreamPath = pathname.startsWith("/agentmemory/")
    ? pathname
    : `/agentmemory${pathname.startsWith("/") ? pathname : "/" + pathname}`;

  const upstreamUrl = `http://${restHost}:${restPort}${upstreamPath}${qs ? "?" + qs : ""}`;

  const headers: Record<string, string> = {};
  if (secret) {
    headers["Authorization"] = `Bearer ${secret}`;
  }
  const ct = req.headers["content-type"];
  if (ct) {
    headers["Content-Type"] = ct;
  }

  let body: string | undefined;
  if (method === "POST" || method === "PUT" || method === "DELETE" || method === "PATCH") {
    body = await readBody(req);
  }

  const controller = new AbortController();
  const fetchTimeout = setTimeout(() => controller.abort(), getProxyTimeoutMs());
  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, {
      method,
      headers,
      body: body || undefined,
      signal: controller.signal,
    });
    clearTimeout(fetchTimeout);
  } catch (err) {
    clearTimeout(fetchTimeout);
    if (err instanceof Error && err.name === "AbortError") {
      json(res, 504, { error: "upstream timeout" }, req);
      return;
    }
    throw err;
  }

  const cors = corsHeaders(req);
  const responseBody = await upstream.text();
  const responseHeaders: Record<string, string> = {
    ...cors,
  };
  const upstreamCt = upstream.headers.get("content-type");
  if (upstreamCt) {
    responseHeaders["Content-Type"] = upstreamCt;
  }

  res.writeHead(upstream.status, responseHeaders);
  res.end(responseBody);
}

async function proxyLiveStream(
  restHost: string,
  streamsPort: number,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const cors = corsHeaders(req);
  res.writeHead(200, {
    ...cors,
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write(": connected\n\n");
  res.write(
    `data: ${JSON.stringify({
      type: "stream",
      timestamp: Date.now(),
      streamName: "mem-live",
      groupId: "viewer",
      id: null,
      event: { type: "sync", data: [] },
    })}\n\n`,
  );

  const upstreamUrl = `ws://${restHost}:${streamsPort}`;
  const upstream = new WebSocket(upstreamUrl);
  const heartbeat = setInterval(() => {
    try {
      res.write(": heartbeat\n\n");
    } catch {}
  }, 15000);

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    try { upstream.close(); } catch {}
    try { res.end(); } catch {}
  };

  upstream.onopen = () => {
    upstream.send(JSON.stringify({
      type: "join",
      data: {
        subscriptionId: `viewer-${Date.now()}`,
        streamName: "mem-live",
        groupId: "viewer",
      },
    }));
  };

  upstream.onmessage = (event) => {
    const payload =
      typeof event.data === "string"
        ? event.data
        : Buffer.isBuffer(event.data)
        ? event.data.toString("utf-8")
        : String(event.data);
    try {
      res.write(`data: ${payload}\n\n`);
    } catch {
      cleanup();
    }
  };

  upstream.onerror = () => {
    cleanup();
  };

  upstream.onclose = () => {
    cleanup();
  };

  req.on("close", cleanup);
  req.on("aborted", cleanup);
}
