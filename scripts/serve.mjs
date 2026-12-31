// Minimal localhost server with range support for seeking in local audio files.
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat, realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { extname, join, relative, isAbsolute, sep } from "node:path";

const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
const port = Number(process.argv[2] || 8098);
const mime = {
  ".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8",
  ".js":"text/javascript; charset=utf-8", ".json":"application/json; charset=utf-8",
  ".woff2":"font/woff2", ".png":"image/png", ".jpg":"image/jpeg",
  ".jpeg":"image/jpeg", ".webp":"image/webp", ".svg":"image/svg+xml",
  ".mp3":"audio/mpeg", ".wav":"audio/wav", ".flac":"audio/flac",
  ".ogg":"audio/ogg", ".opus":"audio/ogg", ".m4a":"audio/mp4", ".aac":"audio/aac"
};
const server = createServer(async (req, res) => {
  const end = code => { res.writeHead(code); res.end(); };
  if (!["GET", "HEAD"].includes(req.method)) return end(405);
  try {
    let path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (path === "/") path = "/index.html";
    if (!/^\/(index\.html$|(?:assets|css|config|js)\/)/.test(path) ||
        path.split("/").includes("..") || /[\\:\0]/.test(path)) return end(404);
    const file = await realpath(join(root, path));
    const rel = relative(root, file);
    const type = mime[extname(file).toLowerCase()];
    if (isAbsolute(rel) || rel.startsWith(".." + sep) || !type) return end(404);
    const info = await stat(file);
    if (!info.isFile()) return end(404);
    let start = 0, last = info.size - 1;
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    if (range) {
      start = Number(range[1]);
      if (range[2]) last = Math.min(last, Number(range[2]));
      if (start > last) {
        res.setHeader("Content-Range", "bytes */" + info.size);
        return end(416);
      }
      res.setHeader("Content-Range", "bytes " + start + "-" + last + "/" + info.size);
    }
    res.writeHead(range ? 206 : 200, {
      "Content-Type": type, "Content-Length": last - start + 1,
      "Accept-Ranges": "bytes", "Cache-Control":"no-cache", "X-Content-Type-Options":"nosniff"
    });
    if (req.method === "HEAD" || !info.size) return res.end();
    const stream = createReadStream(file, {start, end:last});
    stream.on("error", () => res.destroy());
    res.on("close", () => stream.destroy());
    stream.pipe(res);
  } catch { end(404); }
});
server.listen(port, "127.0.0.1", () => console.log("http://127.0.0.1:" + port + "/"));
