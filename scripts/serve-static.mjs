// Minimal static file server for the cross-browser e2e suite.
// Usage: node scripts/serve-static.mjs [port] [directory]
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const port = Number(process.argv[2] ?? 4180);
const root = path.resolve(process.argv[3] ?? ".output/public");
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".txt": "text/plain",
  ".ico": "image/x-icon",
};

createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    let filePath = path.join(root, decodeURIComponent(url.pathname));
    if (!filePath.startsWith(root)) throw new Error("outside root");
    if ((await stat(filePath)).isDirectory()) {
      filePath = path.join(filePath, "index.html");
    }
    const body = await readFile(filePath);
    response.writeHead(200, {
      "content-type": types[path.extname(filePath)] ?? "application/octet-stream",
    });
    response.end(body);
  } catch {
    // SPA fallback like the static host's 404 handling for app routes.
    try {
      const body = await readFile(path.join(root, "index.html"));
      response.writeHead(200, { "content-type": types[".html"] });
      response.end(body);
    } catch {
      response.writeHead(404);
      response.end("not found");
    }
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`Serving ${root} at http://127.0.0.1:${port}/`);
});
