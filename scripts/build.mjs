// Empaqueta la interfaz (src/) en dist/ con esbuild.
import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const watch = process.argv.includes('--watch');

fs.rmSync(path.join(dist, 'chunks'), { recursive: true, force: true }); // sin módulos viejos
fs.mkdirSync(path.join(dist, 'fonts'), { recursive: true });

function copyStatic() {
  fs.copyFileSync(path.join(root, 'src', 'index.html'), path.join(dist, 'index.html'));
  fs.copyFileSync(path.join(root, 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.min.mjs'), path.join(dist, 'pdf.worker.min.mjs'));
  for (const f of fs.readdirSync(path.join(root, 'src', 'fonts'))) fs.copyFileSync(path.join(root, 'src', 'fonts', f), path.join(dist, 'fonts', f));
  const fontsrc = [
    ['@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'inter-latin.woff2'],
    ['@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2', 'inter-latin-ext.woff2'],
    ['@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2', 'jbmono-latin.woff2'],
    ['@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-ext-wght-normal.woff2', 'jbmono-latin-ext.woff2'],
  ];
  for (const [from, to] of fontsrc) fs.copyFileSync(path.join(root, 'node_modules', from), path.join(dist, 'fonts', to));
  // KaTeX (vista previa de fórmulas): su CSS carga las fuentes desde katex/fonts/
  const kx = path.join(root, 'node_modules', 'katex', 'dist');
  fs.mkdirSync(path.join(dist, 'katex', 'fonts'), { recursive: true });
  fs.copyFileSync(path.join(kx, 'katex.min.css'), path.join(dist, 'katex', 'katex.min.css'));
  for (const f of fs.readdirSync(path.join(kx, 'fonts'))) if (f.endsWith('.woff2')) fs.copyFileSync(path.join(kx, 'fonts', f), path.join(dist, 'katex', 'fonts', f));
}

const options = {
  entryPoints: { app: path.join(root, 'src', 'app.js'), styles: path.join(root, 'src', 'styles.css') },
  bundle: true,
  format: 'esm',
  // el organizador arranca solo con lo suyo; editor y pdf.js van en módulos aparte que se cargan al abrir un proyecto
  splitting: true,
  chunkNames: 'chunks/[name]-[hash]',
  target: 'chrome128',
  outdir: dist,
  sourcemap: watch ? 'inline' : false,
  minify: !watch,
  loader: { '.woff2': 'file', '.otf': 'file' },
  external: ['./fonts/*'],
  logLevel: 'info',
};

copyStatic();
if (watch) {
  const ctx = await esbuild.context({ ...options, plugins: [{ name: 'static', setup(b) { b.onEnd(copyStatic); } }] });
  await ctx.watch();
  console.log('Observando cambios en src/ …');
} else {
  await esbuild.build(options);
}
