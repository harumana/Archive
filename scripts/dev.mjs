/**
 * Local development server.
 *
 * Watches `src/` and rebuilds `dist/` on change, then serves it on
 * http://127.0.0.1:5173 (override with PORT). `--built` skips the watcher and
 * serves the existing `dist/` as-is.
 */
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { build } from './build.mjs';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const port = Number(process.env.PORT || 5173);
const builtOnly = process.argv.includes('--built');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

async function startWatcher() {
  const ctx = await esbuild.context({
    entryPoints: [path.join(root, 'src/main.js')],
    bundle: true,
    format: 'iife',
    target: ['safari15', 'chrome100'],
    outfile: path.join(dist, 'app.js'),
    logLevel: 'info',
    plugins: [
      {
        name: 'reload',
        setup(b) {
          b.onEnd(result => {
            if (!result.errors.length) console.log('rebuilt app.js');
          });
        },
      },
    ],
  });
  await ctx.watch();
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  let file = path.join(dist, decodeURIComponent(url.pathname));
  try {
    const stat = await fs.stat(file);
    if (stat.isDirectory()) file = path.join(file, 'index.html');
  } catch {
    file = path.join(dist, 'index.html');
  }
  try {
    const body = await fs.readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});

if (!builtOnly) {
  await build({ minify: false });
  await startWatcher();
} else {
  await fs.access(path.join(dist, 'index.html')).catch(async () => {
    await build({ minify: false });
  });
}

server.listen(port, '127.0.0.1', () => console.log(`dev server → http://127.0.0.1:${port}/?preset=jjoo`));
