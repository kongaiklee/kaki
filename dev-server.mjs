// Zero-dependency local server: static files from this folder plus /api/session.
// Run: node dev-server.mjs   (then open http://localhost:3000)
// Reads app/.env (KEY=VALUE lines) into the environment. Never prints a value from it.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

// Load .env without overriding anything already set in the shell.
const envFile = path.join(ROOT, ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith("#")) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".geojson": "application/geo+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

// Files a browser must never be served, even locally.
const PRIVATE = [/^\.env/, /^\.git/, /^dev-server\.mjs$/, /^api\//, /^lib\//];

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (url.pathname === "/api/session") {
    // api/session.js exports Vercel's fetch form (export default { fetch(request) }): Request in, Response out.
    try {
      const mod = await import(pathToFileURL(path.join(ROOT, "api", "session.js")).href + `?t=${Date.now()}`);
      const handler = mod.default && typeof mod.default.fetch === "function" ? (r) => mod.default.fetch(r) : null;
      if (!handler) { res.statusCode = 500; return res.end("api/session.js has no default { fetch }"); }
      let body;
      if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
        const chunks = []; for await (const c of req) chunks.push(c); body = Buffer.concat(chunks);
      }
      const request = new Request(url.href, { method: req.method, headers: req.headers, body });
      const response = await handler(request);
      res.statusCode = response.status;
      response.headers.forEach((v, k) => res.setHeader(k, v));
      return res.end(Buffer.from(await response.arrayBuffer()));
    } catch (e) {
      res.statusCode = 500;
      return res.end(JSON.stringify({ error: "session handler failed: " + e.message }));
    }
  }
  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  if (rel === "" || rel.endsWith("/")) rel += "index.html";
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT) || PRIVATE.some((re) => re.test(rel))) {
    res.statusCode = 404;
    return res.end("Not found");
  }
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.statusCode = 404;
      return res.end("Not found");
    }
    res.setHeader("Content-Type", TYPES[path.extname(file).toLowerCase()] || "application/octet-stream");
    res.setHeader("Cache-Control", "no-store");
    res.end(buf);
  });
});

server.listen(PORT, () => {
  console.log(`Kaki dev server on http://localhost:${PORT}`);
  console.log(`OPENAI_API_KEY set: ${process.env.OPENAI_API_KEY ? "yes" : "NO - add it to app/.env"}`);
});
