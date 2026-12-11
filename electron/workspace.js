// Modelo del organizador.
//
// El organizador ES el sistema de archivos: una carpeta raíz (workspace) que contiene
// carpetas (para organizar) y proyectos LaTeX. Así cualquier copia/backup de la carpeta
// conserva la organización, y se puede abrir con el Explorador sin la app.
//
//   workspace/
//     FinAgro/                      <- carpeta (puede anidarse sin límite)
//       .folio-folder.json          <- opcional: color, descripción de la carpeta
//       Regresiones LP - t-1/       <- proyecto
//         .folio.json               <- marca de proyecto + metadatos (id, tags, estado...)
//         main.tex
//         figuras/...
//
// Regla: un directorio es PROYECTO si tiene .folio.json o si contiene algún .tex en su raíz.
// Cualquier otro directorio es CARPETA. Dentro de un proyecto no se buscan más proyectos.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const PROJECT_MARKER = '.folio.json';
const FOLDER_MARKER = '.folio-folder.json';
const HIDDEN = new Set([PROJECT_MARKER, FOLDER_MARKER, 'desktop.ini', 'Thumbs.db', '.DS_Store']);
const TEXT_EXT = new Set(['.tex', '.bib', '.sty', '.cls', '.bst', '.bbx', '.cbx', '.txt', '.md', '.csv', '.tsv',
  '.json', '.dat', '.py', '.r', '.m', '.do', '.jl', '.yaml', '.yml', '.toml', '.ltx', '.dtx', '.ins', '.lua',
  '.tikz', '.pgf', '.def', '.cfg', '.clo', '.log', '.gitignore']);

const STATUSES = ['activo', 'revision', 'terminado', 'archivado'];

let root = null;

function setRoot(dir) {
  root = path.resolve(dir);
  fs.mkdirSync(root, { recursive: true });
}
function getRoot() { return root; }

/** Convierte una ruta relativa (con /) del workspace en absoluta, sin permitir salir del workspace. */
function abs(rel = '') {
  const p = path.resolve(root, ...String(rel).split('/').filter(Boolean));
  if (p !== root && !p.startsWith(root + path.sep)) throw new Error('Ruta fuera del espacio de trabajo');
  return p;
}
function relOf(p) {
  return path.relative(root, p).split(path.sep).join('/');
}

function validName(name) {
  const n = String(name || '').trim();
  if (!n) throw new Error('El nombre no puede estar vacío');
  if (/[<>:"/\\|?*\x00-\x1f]/.test(n)) throw new Error('El nombre no puede contener < > : " / \\ | ? *');
  if (/[. ]$/.test(n)) throw new Error('El nombre no puede terminar en punto o espacio');
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) throw new Error('Nombre reservado por Windows');
  return n;
}

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch { return fallback; }
}
function writeJSON(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

function newId() { return crypto.randomUUID(); }

function defaultMeta() {
  const now = new Date().toISOString();
  return {
    id: newId(), description: '', tags: [], status: 'activo', favorite: false, color: null,
    mainFile: null, compiler: null, created: now, lastOpened: null, lastCompiled: null,
  };
}

function isProjectDir(dir, entries) {
  if (entries.some((e) => e.isFile() && e.name === PROJECT_MARKER)) return true;
  return entries.some((e) => e.isFile() && e.name.toLowerCase().endsWith('.tex'));
}

/** Lee (y crea si falta) los metadatos de un proyecto. */
function projectMeta(dir) {
  const f = path.join(dir, PROJECT_MARKER);
  let meta = readJSON(f, null);
  let dirty = false;
  if (!meta) { meta = defaultMeta(); dirty = true; }
  const def = defaultMeta();
  for (const k of Object.keys(def)) if (!(k in meta)) { meta[k] = def[k]; dirty = true; }
  if (!meta.id) { meta.id = newId(); dirty = true; }
  if (dirty) { try { writeJSON(f, meta); } catch { /* solo lectura */ } }
  return meta;
}

/** Recorre los archivos de un proyecto: conteo, tamaño y última modificación. */
function projectStats(dir) {
  let files = 0, size = 0, mtime = 0, texFiles = [];
  const walk = (d, depth) => {
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (HIDDEN.has(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < 8) walk(p, depth + 1); continue; }
      let st; try { st = fs.statSync(p); } catch { continue; }
      files++; size += st.size;
      if (st.mtimeMs > mtime) mtime = st.mtimeMs;
      if (e.name.toLowerCase().endsWith('.tex')) texFiles.push(path.relative(dir, p).split(path.sep).join('/'));
    }
  };
  walk(dir, 0);
  return { files, size, mtime, texFiles };
}

/**
 * Fecha de última modificación. Un proyecto traído de otra herramienta puede guardar su fecha
 * original en `dated: { at, until }`: vale mientras no se haya tocado ningún archivo después
 * de `until`; a partir de la primera edición manda la fecha real de los archivos.
 */
function modifiedAt(meta, filesMtime) {
  const at = Date.parse(meta.dated?.at);
  const until = Date.parse(meta.dated?.until);
  return at && until && filesMtime <= until ? at : filesMtime;
}

/** Escanea todo el workspace. Devuelve listas planas; la interfaz arma el árbol. */
function scan() {
  if (!root) return { root: null, folders: [], projects: [] };
  const folders = [];
  const projects = [];
  const seenIds = new Set();
  const walk = (dir, depth) => {
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      let sub;
      try { sub = fs.readdirSync(p, { withFileTypes: true }); } catch { continue; }
      const rel = relOf(p);
      const parent = relOf(dir);
      if (isProjectDir(p, sub)) {
        const meta = projectMeta(p);
        if (seenIds.has(meta.id)) { // carpeta duplicada a mano en el Explorador: darle otro id
          meta.id = newId();
          try { writeJSON(path.join(p, PROJECT_MARKER), meta); } catch {}
        }
        seenIds.add(meta.id);
        const st = projectStats(p);
        const mainFile = resolveMainFile(p, meta, st.texFiles);
        projects.push({
          type: 'project', id: meta.id, name: e.name, rel, parent, meta,
          files: st.files, size: st.size, mtime: modifiedAt(meta, st.mtime), texFiles: st.texFiles,
          mainFile, ...docInfo(p, mainFile),
        });
      } else {
        const fmeta = readJSON(path.join(p, FOLDER_MARKER), {});
        folders.push({ type: 'folder', name: e.name, rel, parent, meta: { color: null, description: '', ...fmeta } });
        if (depth < 12) walk(p, depth + 1);
      }
    }
  };
  walk(root, 0);
  return { root, folders, projects };
}

/**
 * Elige el .tex principal: el configurado; si ya no existe (se borró o renombró), main.tex y,
 * si tampoco está, el primer .tex de la raíz del proyecto (mejor uno con \documentclass), y
 * si la raíz no tiene ninguno, el primero con \documentclass de las subcarpetas.
 */
function resolveMainFile(dir, meta, texFiles) {
  if (meta.mainFile && fs.existsSync(path.join(dir, meta.mainFile))) return meta.mainFile;
  const list = texFiles || projectStats(dir).texFiles;
  if (list.includes('main.tex')) return 'main.tex';
  const hasClass = (f) => {
    try { return /^[^%\n]*\\documentclass/m.test(fs.readFileSync(path.join(dir, f), 'utf8').slice(0, 20000)); } catch { return false; }
  };
  const byDepth = [...list].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  const atRoot = byDepth.filter((f) => !f.includes('/'));
  if (atRoot.length) return atRoot.find(hasClass) || atRoot[0];
  return byDepth.find(hasClass) || byDepth[0] || null;
}

/**
 * Si el archivo principal guardado ya no existe, guarda el que lo reemplaza (ver resolveMainFile)
 * para que el proyecto nunca se quede sin principal. Devuelve el principal vigente.
 */
function ensureMainFile(rel) {
  const dir = abs(rel);
  const meta = projectMeta(dir);
  const main = resolveMainFile(dir, meta);
  if (meta.mainFile && meta.mainFile !== main) updateProjectMeta(rel, { mainFile: main });
  return main;
}

/** Título, autor y clase del documento principal (para las portadas del organizador). */
function readGroup(src, cmd) {
  const i = src.search(new RegExp('\\\\' + cmd + '\\s*(\\[[^\\]]*\\])?\\s*\\{'));
  if (i < 0) return null;
  let j = src.indexOf('{', i) + 1, depth = 1, out = '';
  while (j < src.length && depth > 0 && out.length < 400) {
    const c = src[j++];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (!depth) break; }
    out += c;
  }
  return out;
}
function cleanTex(s) {
  if (!s) return null;
  return s
    .replace(/\\\\(\[[^\]]*\])?/g, ' ')
    .replace(/\\(thanks|footnote|footnotemark|label|vspace|hspace)\*?(\[[^\]]*\])?\{[^}]*\}/g, '')
    .replace(/\\(textbf|textit|emph|large|Large|LARGE|huge|Huge|bfseries|itshape|centering|textsc|mathrm|text|uppercase)\b\s*/g, '')
    .replace(/\\(and|quad|qquad|newline|linebreak)\b/g, ' · ')
    .replace(/\$([^$]*)\$/g, '$1')
    .replace(/\\[a-zA-Z]+\*?/g, '')
    .replace(/[{}~]/g, ' ')
    .replace(/\\([&%$#_])/g, '$1')
    .replace(/---/g, '—').replace(/--/g, '–').replace(/``|''/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^untitled$/i, '') || null;
}
function docInfo(dir, mainFile) {
  if (!mainFile) return { docTitle: null, docAuthor: null, docClass: null };
  try {
    const src = fs.readFileSync(path.join(dir, mainFile), 'utf8').slice(0, 30000).replace(/(^|[^\\])%.*$/gm, '$1');
    const cls = src.match(/\\documentclass\s*(\[[^\]]*\])?\s*\{([^}]+)\}/)?.[2]?.trim() || null;
    return { docTitle: cleanTex(readGroup(src, 'title')), docAuthor: cleanTex(readGroup(src, 'author')), docClass: cls };
  } catch {
    return { docTitle: null, docAuthor: null, docClass: null };
  }
}

function findProject(id) {
  const { projects } = scan();
  const p = projects.find((x) => x.id === id);
  if (!p) throw new Error('Proyecto no encontrado');
  return p;
}

// ---------------------------------------------------------------- carpetas y proyectos

/**
 * Copia recursiva. No se usa fs.cpSync porque en Node 22+/Windows se cae sin error
 * con rutas que tienen tildes (p. ej. "Conciliación").
 */
function copyDir(src, dst) {
  const st = fs.statSync(src);
  if (!st.isDirectory()) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    return;
  }
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const a = path.join(src, e.name);
    const b = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(a, b);
    else if (e.isFile()) fs.copyFileSync(a, b);
  }
}

function uniquePath(dir, name) {
  let candidate = path.join(dir, name);
  let i = 2;
  while (fs.existsSync(candidate)) candidate = path.join(dir, `${name} (${i++})`);
  return candidate;
}

function createFolder(parentRel, name) {
  const dir = path.join(abs(parentRel), validName(name));
  if (fs.existsSync(dir)) throw new Error('Ya existe algo con ese nombre');
  fs.mkdirSync(dir, { recursive: true });
  return relOf(dir);
}

const TEMPLATES = {
  article: {
    'main.tex': String.raw`\documentclass[11pt]{article}
\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\usepackage{amsmath, amssymb}
\usepackage{graphicx}
\usepackage{booktabs}
\usepackage[margin=1in]{geometry}
\usepackage{hyperref}

\title{%TITLE%}
\author{}
\date{\today}

\begin{document}
\maketitle

\section{Introducción}
Escribe aquí.

\end{document}
`,
  },
  paper: {
    'main.tex': String.raw`\documentclass[11pt]{article}
\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\usepackage{amsmath, amssymb}
\usepackage{graphicx}
\usepackage{booktabs}
\usepackage[margin=1in]{geometry}
\usepackage[authoryear]{natbib}
\usepackage{hyperref}

\title{%TITLE%}
\author{}
\date{\today}

\begin{document}
\maketitle

\begin{abstract}
Resumen.
\end{abstract}

\section{Introducción}
Como muestra \citet{ejemplo2024}, ...

\bibliographystyle{plainnat}
\bibliography{referencias}
\end{document}
`,
    'referencias.bib': `@article{ejemplo2024,
  author  = {Apellido, Nombre},
  title   = {Un artículo de ejemplo},
  journal = {Revista},
  year    = {2024}
}
`,
    'figures/.keep': '',
  },
  beamer: {
    'main.tex': String.raw`\documentclass{beamer}
\usetheme{Madrid}
\usepackage[utf8]{inputenc}
\usepackage{graphicx}
\usepackage{booktabs}

\title{%TITLE%}
\author{}
\date{\today}

\begin{document}
\frame{\titlepage}

\begin{frame}{Motivación}
\begin{itemize}
  \item Punto 1
  \item Punto 2
\end{itemize}
\end{frame}

\end{document}
`,
  },
  memo: {
    'main.tex': String.raw`\documentclass[11pt]{article}
\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\usepackage{amsmath}
\usepackage{graphicx}
\usepackage{booktabs}
\usepackage{float}
\usepackage[margin=1in]{geometry}
\usepackage{hyperref}
\setlength{\parindent}{0pt}
\setlength{\parskip}{0.5em}

\begin{document}
\begin{center}
{\Large\bfseries %TITLE%}\\[0.3em]
\today
\end{center}

\section*{Resumen}

\section*{Resultados}

\end{document}
`,
  },
  empty: {},
};

function createProject(parentRel, name, template = 'article') {
  const n = validName(name);
  const dir = path.join(abs(parentRel), n);
  if (fs.existsSync(dir)) throw new Error('Ya existe algo con ese nombre');
  fs.mkdirSync(dir, { recursive: true });
  const files = TEMPLATES[template] || TEMPLATES.article;
  const esc = n.replace(/([#$%&_{}])/g, '\\$1');
  for (const [f, content] of Object.entries(files)) {
    const fp = path.join(dir, f);
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, content.replace('%TITLE%', esc));
  }
  const meta = defaultMeta();
  if (files['main.tex']) meta.mainFile = 'main.tex';
  writeJSON(path.join(dir, PROJECT_MARKER), meta);
  return { rel: relOf(dir), id: meta.id };
}

function renameEntry(rel, newName) {
  const src = abs(rel);
  if (src === root) throw new Error('No se puede renombrar la raíz');
  const dst = path.join(path.dirname(src), validName(newName));
  if (dst === src) return rel;
  if (fs.existsSync(dst) && dst.toLowerCase() !== src.toLowerCase()) throw new Error('Ya existe algo con ese nombre');
  fs.renameSync(src, dst);
  return relOf(dst);
}

function moveEntry(rel, destFolderRel) {
  const src = abs(rel);
  const destDir = abs(destFolderRel);
  if (src === root) throw new Error('No se puede mover la raíz');
  if (destDir === src || destDir.startsWith(src + path.sep)) throw new Error('No se puede mover una carpeta dentro de sí misma');
  if (path.dirname(src) === destDir) return rel;
  const dst = path.join(destDir, path.basename(src));
  if (fs.existsSync(dst)) throw new Error(`Ya existe "${path.basename(src)}" en el destino`);
  try {
    fs.renameSync(src, dst);
  } catch (e) {
    if (e.code !== 'EXDEV' && e.code !== 'EPERM') throw e;
    copyDir(src, dst);
    fs.rmSync(src, { recursive: true, force: true });
  }
  return relOf(dst);
}

function duplicateProject(rel) {
  const src = abs(rel);
  const dst = uniquePath(path.dirname(src), path.basename(src) + ' - copia');
  copyDir(src, dst);
  const meta = projectMeta(dst);
  meta.id = newId();
  meta.created = new Date().toISOString();
  meta.lastOpened = null;
  meta.lastCompiled = null;
  delete meta.dated; // la copia es nueva
  writeJSON(path.join(dst, PROJECT_MARKER), meta);
  return relOf(dst);
}

function updateProjectMeta(rel, patch) {
  const dir = abs(rel);
  const meta = { ...projectMeta(dir), ...patch };
  if (meta.status && !STATUSES.includes(meta.status)) meta.status = 'activo';
  if (Array.isArray(meta.tags)) meta.tags = [...new Set(meta.tags.map((t) => String(t).trim()).filter(Boolean))];
  writeJSON(path.join(dir, PROJECT_MARKER), meta);
  return meta;
}

function updateFolderMeta(rel, patch) {
  const f = path.join(abs(rel), FOLDER_MARKER);
  const meta = { ...readJSON(f, {}), ...patch };
  writeJSON(f, meta);
  return meta;
}

// ---------------------------------------------------------------- archivos dentro de un proyecto

function projectDirById(id) {
  return abs(findProject(id).rel);
}

/** Ruta absoluta de un archivo dentro de un proyecto, sin permitir salir de él. */
function inProject(projectDir, fileRel = '') {
  const p = path.resolve(projectDir, ...String(fileRel).split('/').filter(Boolean));
  if (p !== projectDir && !p.startsWith(projectDir + path.sep)) throw new Error('Ruta fuera del proyecto');
  return p;
}

function listFiles(projectDir) {
  const out = [];
  const walk = (d, depth) => {
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (HIDDEN.has(e.name)) continue;
      const p = path.join(d, e.name);
      const rel = path.relative(projectDir, p).split(path.sep).join('/');
      if (e.isDirectory()) {
        out.push({ path: rel, type: 'dir' });
        if (depth < 10) walk(p, depth + 1);
      } else {
        let st; try { st = fs.statSync(p); } catch { continue; }
        out.push({ path: rel, type: 'file', size: st.size, mtime: st.mtimeMs });
      }
    }
  };
  walk(projectDir, 0);
  return out;
}

function isTextFile(name) {
  const ext = path.extname(name).toLowerCase();
  return TEXT_EXT.has(ext) || (!ext && !name.includes('.'));
}

module.exports = {
  PROJECT_MARKER, FOLDER_MARKER, HIDDEN, STATUSES, TEMPLATES,
  setRoot, getRoot, abs, relOf, validName, scan, findProject, projectDirById, projectMeta,
  resolveMainFile, ensureMainFile, projectStats, createFolder, createProject, renameEntry, moveEntry,
  duplicateProject, updateProjectMeta, updateFolderMeta, inProject, listFiles, isTextFile, uniquePath, copyDir,
};
