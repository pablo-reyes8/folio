// Importar / exportar proyectos.
//
// Formato de backup ("proyectos-para-overleaf"): el mismo árbol de carpetas del organizador,
// con cada proyecto comprimido en <Nombre del proyecto>.zip. Es compatible con Overleaf
// (cada zip se puede subir tal cual) y con Prism.
//
// No depende de Electron: también se usa desde scripts/import-cli.mjs.
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const ws = require('./workspace');

const JUNK = /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini)(\/|$)/;

function looksLikeProject(dir) {
  try {
    const ents = fs.readdirSync(dir, { withFileTypes: true });
    return ents.some((e) => e.isFile() && (e.name === ws.PROJECT_MARKER || e.name.toLowerCase().endsWith('.tex')));
  } catch { return false; }
}

/** Extrae un .zip en destDir. Si todo el zip está dentro de una sola carpeta, la aplana. */
function extractZip(zipPath, destDir) {
  const zip = new AdmZip(zipPath);
  const entries = zip.getEntries().filter((e) => !JUNK.test(e.entryName));
  const names = entries.map((e) => e.entryName.replace(/\\/g, '/'));
  const tops = new Set(names.map((n) => n.split('/')[0]));
  const strip = tops.size === 1 && names.every((n) => n.includes('/')) ? [...tops][0] + '/' : '';
  fs.mkdirSync(destDir, { recursive: true });
  let count = 0;
  for (const e of entries) {
    let name = e.entryName.replace(/\\/g, '/');
    if (strip) name = name.slice(strip.length);
    if (!name) continue;
    const out = path.resolve(destDir, ...name.split('/').filter(Boolean));
    if (!out.startsWith(path.resolve(destDir))) continue; // zip-slip
    if (e.isDirectory) { fs.mkdirSync(out, { recursive: true }); continue; }
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, e.getData());
    count++;
  }
  return count;
}

/** Importa un .zip como proyecto nuevo dentro de una carpeta del organizador. */
function importZip(zipPath, destFolderRel = '', name) {
  const destParent = ws.abs(destFolderRel);
  const projectName = ws.validName(name || path.basename(zipPath, path.extname(zipPath)));
  const dest = ws.uniquePath(destParent, projectName);
  extractZip(zipPath, dest);
  ws.projectMeta(dest); // crea .folio.json
  return ws.relOf(dest);
}

/** Copia una carpeta ya descomprimida como proyecto. */
function importProjectDir(srcDir, destFolderRel = '') {
  const dest = ws.uniquePath(ws.abs(destFolderRel), path.basename(srcDir));
  ws.copyDir(srcDir, dest);
  const meta = ws.projectMeta(dest);
  return ws.relOf(dest);
}

/**
 * Importa un árbol completo (p. ej. "proyectos-para-overleaf" o "proyectos-locales"),
 * respetando las carpetas. Los proyectos que ya existen con el mismo nombre se saltan,
 * así que se puede correr varias veces sin duplicar.
 */
function importTree(srcRoot, destFolderRel = '', onProgress) {
  const report = { imported: [], skipped: [], errors: [], folders: 0 };
  const walk = (srcDir, destRel) => {
    let ents;
    try { ents = fs.readdirSync(srcDir, { withFileTypes: true }); } catch (e) { report.errors.push({ path: srcDir, error: e.message }); return; }
    for (const e of ents) {
      if (e.name.startsWith('.') || JUNK.test(e.name)) continue;
      const src = path.join(srcDir, e.name);
      try {
        if (e.isFile() && e.name.toLowerCase().endsWith('.zip')) {
          const name = e.name.slice(0, -4);
          const dest = path.join(ws.abs(destRel), name);
          const label = (destRel ? destRel + '/' : '') + name;
          if (fs.existsSync(dest)) { report.skipped.push(label); continue; }
          onProgress?.(label);
          extractZip(src, dest);
          ws.projectMeta(dest);
          report.imported.push(label);
        } else if (e.isDirectory()) {
          const dest = path.join(ws.abs(destRel), e.name);
          const label = (destRel ? destRel + '/' : '') + e.name;
          if (looksLikeProject(src)) {
            if (fs.existsSync(dest)) { report.skipped.push(label); continue; }
            onProgress?.(label);
            ws.copyDir(src, dest);
            ws.projectMeta(dest);
            report.imported.push(label);
          } else {
            if (!fs.existsSync(dest)) { fs.mkdirSync(dest, { recursive: true }); report.folders++; }
            const fm = path.join(src, ws.FOLDER_MARKER);
            if (fs.existsSync(fm) && !fs.existsSync(path.join(dest, ws.FOLDER_MARKER))) fs.copyFileSync(fm, path.join(dest, ws.FOLDER_MARKER));
            walk(src, label);
          }
        }
      } catch (err) {
        report.errors.push({ path: src, error: err.message });
      }
    }
  };
  walk(path.resolve(srcRoot), destFolderRel);
  return report;
}

/** Comprime un proyecto en un .zip (incluye .folio.json para conservar etiquetas y notas). */
function zipProject(projectDir, outFile) {
  const zip = new AdmZip();
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'desktop.ini' || e.name === 'Thumbs.db') continue;
      const p = path.join(d, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p, r);
      else zip.addFile(r, fs.readFileSync(p));
    }
  };
  walk(projectDir, '');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  zip.writeZip(outFile);
  return outFile;
}

/**
 * Comprime archivos y carpetas sueltos (los que se eligieron en el árbol de un proyecto) en un .zip.
 * entries: [{ abs, name }]; cada carpeta se incluye completa, con su contenido.
 */
function zipEntries(entries, outFile) {
  const zip = new AdmZip();
  const add = (abs, name) => {
    if (fs.statSync(abs).isDirectory()) {
      const kids = fs.readdirSync(abs, { withFileTypes: true }).filter((e) => !ws.HIDDEN.has(e.name));
      if (!kids.length) zip.addFile(name + '/', Buffer.alloc(0));
      for (const e of kids) add(path.join(abs, e.name), `${name}/${e.name}`);
    } else zip.addFile(name, fs.readFileSync(abs));
  };
  for (const e of entries) add(e.abs, e.name);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  zip.writeZip(outFile);
  return outFile;
}

/**
 * Backup del organizador en formato "proyectos-para-overleaf": una carpeta por carpeta del organizador
 * y un .zip por proyecto. Con `under` (la ruta de una carpeta) solo copia esa carpeta: su contenido
 * queda directamente dentro de outRoot.
 */
function exportBackup(outRoot, onProgress, under = '') {
  const all = ws.scan();
  const inside = (rel) => !under || rel === under || rel.startsWith(under + '/');
  const outOf = (rel) => (under ? (rel === under ? outRoot : path.join(outRoot, ...rel.slice(under.length + 1).split('/'))) : path.join(outRoot, ...rel.split('/')));
  const folders = all.folders.filter((f) => inside(f.rel));
  const projects = all.projects.filter((p) => inside(p.rel));
  fs.mkdirSync(outRoot, { recursive: true });
  for (const f of folders) {
    const dir = outOf(f.rel);
    fs.mkdirSync(dir, { recursive: true });
    const fm = path.join(ws.abs(f.rel), ws.FOLDER_MARKER);
    if (fs.existsSync(fm)) fs.copyFileSync(fm, path.join(dir, ws.FOLDER_MARKER));
  }
  let n = 0;
  for (const p of projects) {
    onProgress?.(p.rel, ++n, projects.length);
    zipProject(ws.abs(p.rel), outOf(p.rel) + '.zip');
  }
  return { projects: projects.length, folders: folders.length, outRoot };
}

module.exports = { extractZip, importZip, importProjectDir, importTree, zipProject, zipEntries, exportBackup, looksLikeProject };
