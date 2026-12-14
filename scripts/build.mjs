/**
 * Production build.
 *
 * Bundles and minifies the ES modules in `src/` into a classic script the static
 * host can serve, then assembles `dist/` with the app shell, service worker,
 * PWA manifest, icons, and the collected data feed.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import * as esbuild from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));

const APP_VERSION = `v${pkg.version}`;
const CACHE_NAME = `archive-${APP_VERSION}`;

/** Files copied verbatim (or with a single version substitution). */
const STATIC = [
  'manifest.webmanifest',
  '.nojekyll',
];

async function buildScripts({ minify = true } = {}) {
  await esbuild.build({
    entryPoints: [path.join(root, 'src/main.js')],
    bundle: true,
    format: 'iife',
    target: ['safari15', 'chrome100'],
    minify,
    sourcemap: false,
    legalComments: 'none',
    outfile: path.join(dist, 'app.js'),
    logLevel: 'warning',
  });
}

async function buildStyles({ minify = true } = {}) {
  await esbuild.build({
    entryPoints: [path.join(root, 'src/styles/main.css')],
    bundle: true,
    minify,
    outfile: path.join(dist, 'style.css'),
    logLevel: 'warning',
  });
}

async function copyStatic() {
  for (const rel of STATIC) {
    await fs.copyFile(path.join(root, rel), path.join(dist, rel));
  }
  await fs.copyFile(path.join(root, 'index.html'), path.join(dist, 'index.html'));
  await fs.cp(path.join(root, 'icons'), path.join(dist, 'icons'), { recursive: true });
  await fs.cp(path.join(root, 'data'), path.join(dist, 'data'), { recursive: true });

  const sw = await fs.readFile(path.join(root, 'src/sw.js'), 'utf8');
  if (!sw.includes('__CACHE_NAME__')) throw new Error('sw.js template is missing the cache-name placeholder');
  const stamped = sw.split('__CACHE_NAME__').join(CACHE_NAME);
  if (stamped.includes('__CACHE_NAME__')) throw new Error('sw.js cache name was not stamped');
  await fs.writeFile(path.join(dist, 'sw.js'), stamped);
}

export async function build({ minify = true } = {}) {
  await fs.rm(dist, { recursive: true, force: true });
  await fs.mkdir(dist, { recursive: true });
  await Promise.all([buildScripts({ minify }), buildStyles({ minify })]);
  await copyStatic();
  console.log(`built ${APP_VERSION} (${CACHE_NAME}) → dist/`);
}

if (import.meta.filename === process.argv[1]) {
  await build();
}
