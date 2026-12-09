// Plantillas de proyectos.
//
// Dos orígenes:
//   · incluidas con la app:  templates/<categoría>/<id>/   (template.json, archivos y thumb.png)
//   · del usuario:           <datos de la app>/templates/<id>/   (guardadas desde un proyecto o importadas de un .zip)
//
// Los archivos pueden llevar marcas @@TITLE@@, @@AUTHOR@@, @@INSTITUTION@@, @@EMAIL@@ y @@DATE@@
// que se reemplazan al crear el proyecto. La interfaz pregunta solo por las que la plantilla usa.
const fs = require('fs');
const path = require('path');
const ws = require('./workspace');

const CATEGORIES = [
  { id: 'articulos', label: 'Artículos y reportes' },
  { id: 'journals', label: 'Revistas y congresos' },
  { id: 'presentaciones', label: 'Presentaciones' },
  { id: 'posters', label: 'Pósters' },
  { id: 'tesis', label: 'Tesis y libros' },
  { id: 'academico', label: 'Clases y estudio' },
  { id: 'cartas', label: 'Cartas y currículum' },
];
const FIELDS = {
  TITLE: 'title', AUTHOR: 'author', INSTITUTION: 'institution', EMAIL: 'email', DATE: 'date',
};
const TEXT = /\.(tex|bib|sty|cls|bst|txt|md|cfg|def|bbx|cbx)$/i;
const SKIP = new Set(['template.json', 'thumb.png']);

let userRoot = null;
function init(userDataDir) { userRoot = path.join(userDataDir, 'templates'); }
const builtinRoot = () => path.join(__dirname, '..', 'templates');

function readJSON(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } }
function slug(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'plantilla';
}

function* walkFiles(dir, rel = '') {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) yield* walkFiles(path.join(dir, e.name), r);
    else yield r;
  }
}

/** Qué datos pide la plantilla: las marcas @@X@@ que aparecen en sus archivos. */
function fieldsOf(dir) {
  const found = new Set();
  try {
    for (const f of walkFiles(dir)) {
      if (SKIP.has(f) || !TEXT.test(f)) continue;
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      for (const m of src.matchAll(/@@([A-Z]+)@@/g)) if (FIELDS[m[1]]) found.add(FIELDS[m[1]]);
    }
  } catch { /* ilegible */ }
  return ['title', 'author', 'institution', 'email', 'date'].filter((k) => found.has(k));
}

function pngSize(file) {
  try {
    const b = Buffer.alloc(24);
    const fd = fs.openSync(file, 'r'); fs.readSync(fd, b, 0, 24, 0); fs.closeSync(fd);
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  } catch { return null; }
}

function entry(dir, source, category) {
  const j = readJSON(path.join(dir, 'template.json'));
  if (!j) return null;
  const id = (source === 'user' ? 'user:' : '') + path.basename(dir);
  const thumb = path.join(dir, 'thumb.png');
  const size = fs.existsSync(thumb) ? pngSize(thumb) : null;
  let files = 0; try { for (const f of walkFiles(dir)) if (!SKIP.has(f)) files++; } catch {}
  return {
    id, source, name: j.name || path.basename(dir), description: j.description || '', category: source === 'user' ? 'mias' : (category || j.category),
    tags: j.tags || [], main: j.main || 'main.tex', engine: j.engine || 'pdflatex', fields: fieldsOf(dir), files,
    thumb: size ? { w: size.w, h: size.h, mtime: fs.statSync(thumb).mtimeMs } : null,
  };
}

function list() {
  const out = [];
  const root = builtinRoot();
  if (fs.existsSync(root)) {
    for (const c of fs.readdirSync(root, { withFileTypes: true })) {
      if (!c.isDirectory()) continue;
      for (const t of fs.readdirSync(path.join(root, c.name), { withFileTypes: true })) {
        if (t.isDirectory()) { const e = entry(path.join(root, c.name, t.name), 'builtin', c.name); if (e) out.push(e); }
      }
    }
  }
  if (userRoot && fs.existsSync(userRoot)) {
    for (const t of fs.readdirSync(userRoot, { withFileTypes: true })) {
      if (t.isDirectory()) { const e = entry(path.join(userRoot, t.name), 'user'); if (e) out.push(e); }
    }
  }
  const order = new Map(CATEGORIES.map((c, i) => [c.id, i]));
  out.sort((a, b) => (a.source === 'user') - (b.source === 'user') || (order.get(a.category) ?? 99) - (order.get(b.category) ?? 99) || a.name.localeCompare(b.name, 'es'));
  return { categories: CATEGORIES, templates: out };
}

function dirOf(id) {
  if (String(id).startsWith('user:')) return path.join(userRoot, path.basename(id.slice(5)));
  const root = builtinRoot();
  for (const c of fs.readdirSync(root, { withFileTypes: true })) {
    const d = path.join(root, c.name, path.basename(id));
    if (c.isDirectory() && fs.existsSync(path.join(d, 'template.json'))) return d;
  }
  throw new Error('No se encontró la plantilla');
}
function thumbOf(id) {
  try { const f = path.join(dirOf(id), 'thumb.png'); return fs.existsSync(f) ? f : null; } catch { return null; }
}

const texEscape = (v) => String(v).replace(/[\\{}$&#^_%~]/g, (c) => ({ '\\': '\\textbackslash{}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' }[c] || '\\' + c));
function fill(src, vars) {
  const v = vars || {};
  const val = {
    TITLE: v.title ? texEscape(v.title) : 'Título del documento',
    AUTHOR: v.author ? texEscape(v.author) : 'Nombre Apellido',
    INSTITUTION: v.institution ? texEscape(v.institution) : 'Universidad o institución',
    EMAIL: v.email ? texEscape(v.email) : 'correo@ejemplo.com',
    DATE: v.date ? texEscape(v.date) : '\\today',
  };
  return src.replace(/@@([A-Z]+)@@/g, (m, k) => (k in val ? val[k] : m));
}

/** Copia la plantilla a una carpeta nueva reemplazando las marcas. Sirve para crear proyectos y para las miniaturas. */
function materialize(id, dest, vars) {
  const dir = dirOf(id);
  const meta = readJSON(path.join(dir, 'template.json')) || {};
  for (const f of walkFiles(dir)) {
    if (SKIP.has(f)) continue;
    const out = path.join(dest, ...f.split('/'));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    if (TEXT.test(f)) fs.writeFileSync(out, fill(fs.readFileSync(path.join(dir, f), 'utf8'), vars));
    else fs.copyFileSync(path.join(dir, f), out);
  }
  return { main: meta.main || 'main.tex', engine: meta.engine || 'pdflatex' };
}

function create(id, parentRel, name, vars) {
  const dest = path.join(ws.abs(parentRel), ws.validName(name));
  if (fs.existsSync(dest)) throw new Error('Ya existe algo con ese nombre');
  fs.mkdirSync(dest, { recursive: true });
  let info;
  try { info = materialize(id, dest, { title: name, ...vars, ...(vars?.title ? {} : { title: name }) }); }
  catch (e) { fs.rmSync(dest, { recursive: true, force: true }); throw e; }
  const rel = ws.relOf(dest);
  const meta = ws.projectMeta(dest);
  const patch = { mainFile: info.main };
  if (info.engine && info.engine !== 'pdflatex') patch.compiler = info.engine;
  ws.updateProjectMeta(rel, patch);
  return { rel, id: meta.id };
}

function uniqueId(base) {
  fs.mkdirSync(userRoot, { recursive: true });
  let id = slug(base), i = 2;
  while (fs.existsSync(path.join(userRoot, id))) id = `${slug(base)}-${i++}`;
  return id;
}

/** Guarda un proyecto como plantilla propia (con la miniatura que ya tenga). */
function saveAs(projectRel, { name, description = '', thumbFile = null }) {
  const src = ws.abs(projectRel);
  const id = uniqueId(name);
  const dest = path.join(userRoot, id);
  const skipDirs = new Set(['.git', 'node_modules', 'conversations', '__pycache__']);
  const copy = (from, to) => {
    fs.mkdirSync(to, { recursive: true });
    for (const e of fs.readdirSync(from, { withFileTypes: true })) {
      if (ws.HIDDEN.has(e.name)) continue;
      if (e.isDirectory()) { if (!skipDirs.has(e.name)) copy(path.join(from, e.name), path.join(to, e.name)); }
      else fs.copyFileSync(path.join(from, e.name), path.join(to, e.name));
    }
  };
  copy(src, dest);
  const meta = ws.projectMeta(src);
  const main = ws.resolveMainFile(src, meta);
  fs.writeFileSync(path.join(dest, 'template.json'), JSON.stringify({ name, description, main: main || 'main.tex', engine: meta.compiler || 'pdflatex', tags: [] }, null, 2));
  if (thumbFile && fs.existsSync(thumbFile)) fs.copyFileSync(thumbFile, path.join(dest, 'thumb.png'));
  return 'user:' + id;
}

function importZip(zipPath, { extractZip }) {
  const name = path.basename(zipPath, path.extname(zipPath));
  const id = uniqueId(name);
  const dest = path.join(userRoot, id);
  extractZip(zipPath, dest);
  const main = ws.resolveMainFile(dest, {}, null);
  fs.writeFileSync(path.join(dest, 'template.json'), JSON.stringify({ name, description: 'Importada desde un .zip', main: main || 'main.tex', engine: 'pdflatex', tags: [] }, null, 2));
  return 'user:' + id;
}

function remove(id) {
  if (!String(id).startsWith('user:')) throw new Error('Las plantillas incluidas no se pueden borrar');
  fs.rmSync(dirOf(id), { recursive: true, force: true });
}

module.exports = { init, list, create, saveAs, importZip, remove, thumbOf, materialize, CATEGORIES };
