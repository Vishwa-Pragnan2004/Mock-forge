import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createAIMiddleware } from './aiProxy.mjs';

const ROOT_DIR = process.cwd();
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORT = Number(process.env.PORT || 3000);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

const apiMiddleware = createAIMiddleware(ROOT_DIR);

const server = http.createServer((req, res) => {
  apiMiddleware(req, res, () => {
    if (!fs.existsSync(DIST_DIR)) {
      res.statusCode = 500;
      res.end('Build not found. Run "npm run build" first.');
      return;
    }

    let reqPath;
    try {
      reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
    } catch {
      reqPath = (req.url || '/').split('?')[0];
    }
    const safeRel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    let filePath = path.join(DIST_DIR, safeRel);

    const distPrefix = DIST_DIR.endsWith(path.sep) ? DIST_DIR : DIST_DIR + path.sep;
    if (
      !filePath.startsWith(distPrefix) &&
      filePath !== DIST_DIR
    ) {
      filePath = path.join(DIST_DIR, 'index.html');
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(DIST_DIR, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    fs.createReadStream(filePath).pipe(res);
  });
});

server.listen(PORT, () => {
  console.log(`MockForge server listening on http://localhost:${PORT}`);
});
