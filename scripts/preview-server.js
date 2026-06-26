const http = require("http");
const fs = require("fs");
const path = require("path");

const port = Number(process.env.PREVIEW_PORT || 8094);
const root = path.resolve(process.cwd(), process.env.PREVIEW_ROOT || "dist-preview");
const logFile = path.resolve(process.cwd(), "preview-8094.log");

function log(message) {
  fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${message}\n`);
}

process.on("uncaughtException", (error) => {
  log(`uncaughtException: ${error.stack || error.message || error}`);
});

process.on("unhandledRejection", (error) => {
  log(`unhandledRejection: ${error?.stack || error?.message || error}`);
});

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf"
};

function resolveFile(requestUrl) {
  const url = new URL(requestUrl || "/", `http://127.0.0.1:${port}`);
  let pathname = decodeURIComponent(url.pathname);
  if (pathname.endsWith("/")) pathname += "index.html";

  let filePath = path.resolve(root, `.${pathname}`);
  if (!filePath.startsWith(root)) return null;

  try {
    const stat = fs.statSync(filePath);
    if (stat.isDirectory()) filePath = path.join(filePath, "index.html");
    fs.accessSync(filePath);
    return filePath;
  } catch {
    return path.join(root, "index.html");
  }
}

const server = http.createServer((req, res) => {
  const filePath = resolveFile(req.url);
  if (!filePath || !filePath.startsWith(root)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }

    res.writeHead(200, {
      "Cache-Control": "no-store",
      "Content-Type": mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream"
    });
    res.end(data);
  });
});

server.listen(port, "127.0.0.1", () => {
  log(`Preview server listening on http://127.0.0.1:${port}/ from ${root}`);
});

server.on("error", (error) => {
  log(`server error: ${error.stack || error.message || error}`);
});
