import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(root, 'build');

await mkdir(outDir, { recursive: true });

await build({
  entryPoints: [resolve(root, 'src/index.tsx')],
  bundle: true,
  outdir: outDir,
  format: 'iife',
  target: ['es2020'],
  jsx: 'automatic',
  loader: { '.css': 'css' },
  define: { 'process.env.NODE_ENV': '"production"' },
  minify: true,
  logLevel: 'info',
});

await copyFile(resolve(root, 'public/index.html'), resolve(outDir, 'index.html'));
console.log(`Anvaya Custom UI written to ${outDir}`);
