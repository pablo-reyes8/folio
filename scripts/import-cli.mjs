// Importa un árbol de proyectos (carpetas + .zip, o carpetas ya descomprimidas) al workspace.
//
//   npm run import -- "<carpeta origen>" [carpeta de proyectos destino]
//
// Ejemplo en un computador nuevo:
//   npm run import -- "D:\backup\proyectos-para-overleaf"
import { createRequire } from 'module';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const ws = require('../electron/workspace.js');
const importer = require('../electron/importer.js');

const here = path.dirname(fileURLToPath(import.meta.url));
const [src, dest] = process.argv.slice(2);
if (!src) {
  console.log('Uso: npm run import -- "<carpeta origen>" [carpeta de proyectos destino]');
  process.exit(1);
}
// destino: el argumento, o la carpeta de proyectos configurada en la app, o ../proyectos-overleaf
function configuredWorkspace() {
  try {
    const f = path.join(process.env.APPDATA || path.join(process.env.HOME || '', '.config'), 'folio', 'settings.json');
    return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')).workspace || null;
  } catch { return null; }
}
const root = dest || configuredWorkspace() || path.join(here, '..', '..', 'proyectos-overleaf');
ws.setRoot(root);
console.log(`Importando "${src}"\n      en "${root}"\n`);
const t = Date.now();
const r = importer.importTree(src, '', (label) => console.log('  +', label));
console.log(`\nListo en ${((Date.now() - t) / 1000).toFixed(1)} s: ${r.imported.length} proyectos importados, ${r.folders} carpetas creadas, ${r.skipped.length} ya existían.`);
if (r.errors.length) {
  console.log('\nErrores:');
  for (const e of r.errors) console.log('  !', e.path, '-', e.error);
  process.exit(2);
}
