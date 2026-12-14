// Proceso principal de Electron: ventana, protocolo folio:// y todas las operaciones de disco.
const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net, Menu, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const settings = require('./settings');
const ws = require('./workspace');
const compiler = require('./compiler');
const importer = require('./importer');
const templates = require('./templates');

let win = null;

// Solo en desarrollo: abrir con otra carpeta de datos (p. ej. para las capturas del README sin tocar los tuyos).
//   FOLIO_USERDATA=<carpeta>  ajustes, miniaturas y compilaciones aparte
//   FOLIO_WORKSPACE=<carpeta> carpeta de proyectos
if (!app.isPackaged && process.env.FOLIO_USERDATA) app.setPath('userData', process.env.FOLIO_USERDATA);

protocol.registerSchemesAsPrivileged([
  { scheme: 'folio', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

// ---------------------------------------------------------------- índice id -> ruta

const index = new Map();
function rescan() {
  const data = ws.scan();
  index.clear();
  for (const p of data.projects) index.set(p.id, p);
  return data;
}
function project(id) {
  let p = index.get(id);
  if (!p || !fs.existsSync(ws.abs(p.rel))) { rescan(); p = index.get(id); }
  if (!p) throw new Error('Proyecto no encontrado (¿se movió o se borró?)');
  return p;
}
function projectDir(id) { return ws.abs(project(id).rel); }

function thumbsDir() { return path.join(app.getPath('userData'), 'thumbs'); }

// ---------------------------------------------------------------- ventana

function createWindow() {
  const s = settings.load();
  const dark = s.theme === 'dark' || (s.theme !== 'light' && nativeTheme.shouldUseDarkColors);
  win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 980, minHeight: 600,
    backgroundColor: dark ? '#161616' : '#eeeeee',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: dark ? '#161616' : '#eeeeee', symbolColor: dark ? '#e8e8e8' : '#222222', height: 44 },
    show: false,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  win.once('ready-to-show', () => win.show());

  // Modo de prueba (solo desarrollo): FOLIO_SHOT=salida.png [FOLIO_SHOT_JS=código] [FOLIO_SHOT_WAIT=ms]
  // Abre, ejecuta el código en la interfaz, guarda una captura de la ventana y cierra.
  if (process.env.FOLIO_SHOT && !app.isPackaged) {
    win.webContents.once('did-finish-load', async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      await wait(+process.env.FOLIO_SHOT_WAIT || 2500);
      const steps = (process.env.FOLIO_SHOT_JS || '').split('@@');
      const shots = process.env.FOLIO_SHOT.split('@@');
      for (let i = 0; i < shots.length; i++) {
        try { if (steps[i]) console.log('[shot js]', await win.webContents.executeJavaScript(steps[i])); } catch (e) { console.log('[shot js error]', e.message); }
        await wait(+process.env.FOLIO_SHOT_STEP || 2500);
        const img = await win.webContents.capturePage();
        fs.writeFileSync(shots[i], img.toPNG());
      }
      app.quit();
    });
    win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) console.log('[renderer]', msg); });
  }
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'))) {
      win.webContents.toggleDevTools(); e.preventDefault();
    }
    if (input.type === 'keyDown' && input.control && !input.shift && input.key.toLowerCase() === 'r' && !app.isPackaged) {
      win.webContents.reload(); e.preventDefault();
    }
  });
  // enlaces externos (p. ej. \href en el PDF) al navegador
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:|^mailto:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
}

app.whenReady().then(() => {
  if (!app.isPackaged && process.env.FOLIO_WORKSPACE) settings.save({ workspace: process.env.FOLIO_WORKSPACE });
  const s = settings.load();
  // La carpeta de proyectos vive fuera de la app. Si no hay una configurada (computador nuevo)
  // o ya no existe, la interfaz muestra la pantalla de bienvenida para elegirla.
  templates.init(app.getPath('userData'));
  if (s.workspace && fs.existsSync(s.workspace)) ws.setRoot(s.workspace);
  if (s.distro) compiler.seedDistro(s.distro);

  // folio://project/<id>/<ruta>   archivos del proyecto (imágenes, PDFs)
  // folio://build/<id>/<ruta>     salida de compilación
  // folio://thumb/<id>            miniatura de la primera página
  protocol.handle('folio', async (req) => {
    try {
      const u = new URL(req.url);
      const parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      let file;
      if (u.host === 'project') file = ws.inProject(projectDir(parts[0]), parts.slice(1).join('/'));
      else if (u.host === 'build') {
        const base = compiler.buildDir(parts[0]);
        file = path.resolve(base, ...parts.slice(1));
        if (!file.startsWith(base)) throw new Error('fuera');
      } else if (u.host === 'template') {
        file = templates.thumbOf(parts[0]);
        if (!file) return new Response('no', { status: 404 });
      } else if (u.host === 'thumb') file = path.join(thumbsDir(), path.basename(parts[0]) + '.png');
      else return new Response('no', { status: 404 });
      if (!fs.existsSync(file)) return new Response('no existe', { status: 404 });
      const res = await net.fetch(pathToFileURL(file).toString());
      // las miniaturas e imágenes llevan ?v=<versión> en la URL: se pueden cachear; la salida de compilación no
      const cache = u.host === 'build' ? 'no-store' : 'max-age=31536000, immutable';
      return new Response(res.body, { status: 200, headers: { 'content-type': res.headers.get('content-type') || 'application/octet-stream', 'cache-control': cache } });
    } catch (e) {
      return new Response(String(e.message), { status: 500 });
    }
  });

  createWindow();
  // escanear mientras la ventana carga: el primer ws:scan ya tiene la respuesta lista
  setImmediate(() => { if (ws.getRoot()) { try { prewarmed = rescan(); } catch {} } });
});
let prewarmed = null;

app.on('window-all-closed', () => app.quit());

// ---------------------------------------------------------------- IPC

function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try { return { ok: true, data: await fn(...args) }; }
    catch (err) { return { ok: false, error: err.message || String(err) }; }
  });
}

// ajustes y apariencia
handle('settings:get', () => settings.load());
handle('settings:set', (patch) => {
  const s = settings.save(patch);
  if ('workspace' in patch && patch.workspace) { ws.setRoot(patch.workspace); rescan(); }
  return s;
});
handle('window:fullscreen', (on) => { win?.setFullScreen(!!on); });
handle('window:titlebar', ({ color, symbolColor }) => { win?.setTitleBarOverlay({ color, symbolColor, height: 44 }); });
// No espera a LaTeX: la detección (lenta en MiKTeX) va aparte, en app:detectTex.
handle('app:info', () => ({
  root: ws.getRoot(), version: app.getVersion(), distro: settings.load().distro || null, packaged: app.isPackaged,
  suggestedWorkspace: settings.defaultWorkspace(),
}));
handle('app:detectTex', async () => {
  const d = await compiler.detectDistro(settings.load(), true);
  settings.save({ distro: d.ok ? d : null });
  return d;
});

// organizador
handle('ws:scan', () => {
  if (prewarmed) { const d = prewarmed; prewarmed = null; return d; }
  return rescan();
});
function useRoot(dir) {
  fs.mkdirSync(dir, { recursive: true });
  ws.setRoot(dir);
  settings.save({ workspace: ws.getRoot() });
  prewarmed = null;
  return rescan();
}
handle('ws:chooseRoot', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Elegir la carpeta de proyectos', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  return useRoot(r.filePaths[0]);
});
handle('ws:useRoot', (dir) => useRoot(dir));
/** Bienvenida: elegir un backup (carpetas con .zip) e importarlo en la carpeta de proyectos. */
handle('ws:importBackupDialog', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Elegir el backup (la carpeta con un .zip por proyecto)', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const rep = importer.importTree(r.filePaths[0], '', (label) => win?.webContents.send('import:progress', label));
  rescan();
  return rep;
});
handle('ws:createFolder', (parent, name) => ws.createFolder(parent, name));
handle('ws:createProject', (parent, name, template) => ws.createProject(parent, name, template));
handle('ws:rename', (rel, name) => ws.renameEntry(rel, name));
handle('ws:move', (rel, dest) => ws.moveEntry(rel, dest));
handle('ws:duplicate', (rel) => ws.duplicateProject(rel));
handle('ws:trash', async (rel) => { const p = ws.abs(rel); if (p === ws.getRoot()) throw new Error('No se puede borrar la raíz'); await shell.trashItem(p); });
handle('ws:setProjectMeta', (rel, patch) => ws.updateProjectMeta(rel, patch));
handle('ws:setFolderMeta', (rel, patch) => ws.updateFolderMeta(rel, patch));
handle('ws:reveal', (rel) => shell.openPath(ws.abs(rel)));

handle('ws:importZipDialog', async (destRel) => {
  const r = await dialog.showOpenDialog(win, { title: 'Importar proyectos (.zip)', filters: [{ name: 'Zip', extensions: ['zip'] }], properties: ['openFile', 'multiSelections'] });
  if (r.canceled) return null;
  return r.filePaths.map((f) => importer.importZip(f, destRel));
});
handle('ws:importFolderDialog', async (destRel) => {
  const r = await dialog.showOpenDialog(win, { title: 'Importar carpeta (un proyecto o un árbol completo de carpetas y .zip)', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  return importAny([r.filePaths[0]], destRel);
});
handle('ws:importPaths', (paths, destRel) => importAny(paths, destRel));
function importAny(paths, destRel) {
  const report = { imported: [], skipped: [], errors: [], folders: 0 };
  for (const p of paths) {
    try {
      const st = fs.statSync(p);
      if (st.isFile() && p.toLowerCase().endsWith('.zip')) report.imported.push(importer.importZip(p, destRel));
      else if (st.isDirectory() && importer.looksLikeProject(p)) report.imported.push(importer.importProjectDir(p, destRel));
      else if (st.isDirectory()) {
        // árbol de carpetas: se importa dentro de una carpeta con su nombre
        const folderRel = (destRel ? destRel + '/' : '') + path.basename(p);
        if (!fs.existsSync(ws.abs(folderRel))) fs.mkdirSync(ws.abs(folderRel), { recursive: true });
        const r = importer.importTree(p, folderRel, (label) => win?.webContents.send('import:progress', label));
        report.imported.push(...r.imported); report.skipped.push(...r.skipped); report.errors.push(...r.errors); report.folders += r.folders;
      } else report.errors.push({ path: p, error: 'No es un .zip ni una carpeta' });
    } catch (e) { report.errors.push({ path: p, error: e.message }); }
  }
  return report;
}
// ---- plantillas
handle('templates:list', () => templates.list());
handle('templates:create', (id, parentRel, name, vars) => templates.create(id, parentRel, name, vars));
handle('templates:saveAs', (rel, opts) => {
  const p = ws.scan().projects.find((x) => x.rel === rel);
  const thumb = p ? path.join(thumbsDir(), p.id + '.png') : null;
  return templates.saveAs(rel, { ...opts, thumbFile: thumb });
});
handle('templates:importZip', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Importar plantilla (.zip)', properties: ['openFile'], filters: [{ name: 'Zip', extensions: ['zip'] }] });
  if (r.canceled) return null;
  return templates.importZip(r.filePaths[0], importer);
});
handle('templates:remove', (id) => templates.remove(id));
function touchNow(file) {
  try { const now = new Date(); fs.utimesSync(file, now, now); } catch {}
}
handle('ws:exportProject', async (rel) => {
  const r = await dialog.showSaveDialog(win, { title: 'Exportar proyecto como .zip', defaultPath: path.basename(rel) + '.zip', filters: [{ name: 'Zip', extensions: ['zip'] }] });
  if (r.canceled || !r.filePath) return null;
  importer.zipProject(ws.abs(rel), r.filePath);
  touchNow(r.filePath);
  shell.showItemInFolder(r.filePath);
  return r.filePath;
});
handle('ws:exportBackup', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Carpeta donde guardar el backup', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const stamp = new Date().toISOString().slice(0, 10);
  const out = path.join(r.filePaths[0], `Backup Folio ${stamp} (zips para Overleaf)`);
  const res = importer.exportBackup(out, (rel, n, total) => win?.webContents.send('import:progress', `${n}/${total} ${rel}`));
  try { for (const f of fs.readdirSync(out)) touchNow(path.join(out, f)); touchNow(out); } catch {}
  shell.openPath(out);
  return res;
});

// ---- descargar: a la carpeta Descargas y con la fecha de HOY (no la de la última edición del archivo)
function downloadTarget(name, isDir) {
  const dir = app.getPath('downloads');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, fs.existsSync(path.join(dir, name)) ? copyName(dir, name, isDir) : name);
}
function touchTree(p) {
  touchNow(p);
  try { if (fs.statSync(p).isDirectory()) for (const e of fs.readdirSync(p)) touchTree(path.join(p, e)); } catch {}
}
/** Proyectos (un .zip cada uno) y carpetas del organizador (una carpeta con un .zip por proyecto). */
handle('ws:download', (rels) => {
  const { projects } = ws.scan();
  const outs = [];
  for (const rel of rels) {
    const abs = ws.abs(rel);
    const isProject = projects.some((p) => p.rel === rel);
    const out = downloadTarget(path.basename(rel) + (isProject ? '.zip' : ''), !isProject);
    if (isProject) importer.zipProject(abs, out);
    else importer.exportBackup(out, null, rel);
    touchTree(out);
    outs.push(out);
  }
  return { paths: outs, folder: app.getPath('downloads') };
});
/** Archivos y carpetas elegidos dentro de un proyecto: uno solo se copia tal cual; varios o una carpeta van en un .zip. */
handle('project:download', (id, rels) => {
  const p = project(id);
  const dir = projectDir(id);
  const items = rels.map((r) => ({ rel: r, abs: ws.inProject(dir, r) })).filter((x) => fs.existsSync(x.abs));
  if (!items.length) throw new Error('No hay nada que descargar');
  let out;
  if (items.length === 1 && fs.statSync(items[0].abs).isFile()) {
    out = downloadTarget(path.basename(items[0].abs), false);
    fs.copyFileSync(items[0].abs, out);
  } else {
    const name = items.length === 1 ? path.basename(items[0].abs) : `${p.name} (${items.length} elementos)`;
    out = downloadTarget(name + '.zip', false);
    importer.zipEntries(items.map((x) => ({ abs: x.abs, name: path.basename(x.abs) })), out);
  }
  touchNow(out);
  return { paths: [out], folder: app.getPath('downloads'), count: items.length };
});
handle('app:showFile', (file) => {
  const f = path.resolve(String(file));
  if (!f.startsWith(path.resolve(app.getPath('downloads')) + path.sep)) throw new Error('Solo se pueden mostrar archivos de Descargas');
  shell.showItemInFolder(f);
});
handle('project:ensureMain', (id) => ws.ensureMainFile(project(id).rel));

// archivos de un proyecto
handle('project:open', (id) => {
  const p = project(id);
  const dir = ws.abs(p.rel);
  const meta = ws.updateProjectMeta(p.rel, { lastOpened: new Date().toISOString() });
  const s = settings.load();
  settings.save({ recent: [id, ...s.recent.filter((x) => x !== id)].slice(0, 30) });
  return { ...p, meta, dir, files: ws.listFiles(dir), mainFile: ws.resolveMainFile(dir, meta), lastPdf: compiler.lastPdf(id, ws.resolveMainFile(dir, meta)) ? true : false };
});
handle('project:files', (id) => ws.listFiles(projectDir(id)));
handle('project:read', (id, rel) => {
  const f = ws.inProject(projectDir(id), rel);
  const buf = fs.readFileSync(f);
  // UTF-8 si es válido; si no, latin1 (archivos viejos)
  const text = buf.toString('utf8');
  return text.includes('�') ? buf.toString('latin1') : text;
});
handle('project:write', (id, rel, content) => {
  const f = ws.inProject(projectDir(id), rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content, 'utf8');
  return fs.statSync(f).mtimeMs;
});
handle('project:createFile', (id, rel, content = '') => {
  const f = ws.inProject(projectDir(id), rel);
  ws.validName(path.basename(f));
  if (fs.existsSync(f)) throw new Error('Ya existe un archivo con ese nombre');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content, 'utf8');
});
handle('project:createDir', (id, rel) => {
  const f = ws.inProject(projectDir(id), rel);
  ws.validName(path.basename(f));
  if (fs.existsSync(f)) throw new Error('Ya existe una carpeta con ese nombre');
  fs.mkdirSync(f, { recursive: true });
});
handle('project:rename', (id, from, to) => {
  const dir = projectDir(id);
  const a = ws.inProject(dir, from);
  const b = ws.inProject(dir, to);
  ws.validName(path.basename(b));
  if (fs.existsSync(b) && a.toLowerCase() !== b.toLowerCase()) throw new Error('Ya existe algo con ese nombre en el destino');
  if (b.startsWith(a + path.sep)) throw new Error('No se puede mover una carpeta dentro de sí misma');
  fs.mkdirSync(path.dirname(b), { recursive: true });
  fs.renameSync(a, b);
  const p = project(id);
  // si se movió el archivo principal, o la carpeta que lo contiene, el principal sigue siendo el mismo archivo
  const main = ws.projectMeta(dir).mainFile;
  if (main === from || (main && main.startsWith(from + '/'))) ws.updateProjectMeta(p.rel, { mainFile: to + main.slice(from.length) });
});
handle('project:delete', async (id, rel) => { await shell.trashItem(ws.inProject(projectDir(id), rel)); });
// ---- subir archivos y carpetas: primero se planifica (para avisar de lo que ya existe) y luego se copia
const SKIP_UPLOAD = new Set(['desktop.ini', 'Thumbs.db', '.DS_Store']);
/** Todos los archivos de un origen (archivo o carpeta), con su ruta relativa al nombre del origen. */
function uploadFiles(src) {
  const base = path.basename(src);
  const out = [];
  const walk = (abs, rel) => {
    let st; try { st = fs.statSync(abs); } catch { return; }
    if (st.isDirectory()) {
      let ents; try { ents = fs.readdirSync(abs, { withFileTypes: true }); } catch { return; }
      if (!ents.length) out.push({ abs, rel, emptyDir: true });
      for (const e of ents) if (!SKIP_UPLOAD.has(e.name)) walk(path.join(abs, e.name), rel + '/' + e.name);
    } else out.push({ abs, rel });
  };
  walk(src, base);
  return { base, isDir: fs.existsSync(src) && fs.statSync(src).isDirectory(), files: out };
}
/** "logo.png" -> "logo (1).png", "figuras" -> "figuras (1)"; el primer número libre. */
function copyName(dir, name, isDir) {
  const ext = isDir ? '' : path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let i = 1; ; i++) {
    const cand = `${stem} (${i})${ext}`;
    if (!fs.existsSync(path.join(dir, cand))) return cand;
  }
}
handle('project:uploadPlan', (id, destDir, srcPaths) => {
  const dir = ws.inProject(projectDir(id), destDir);
  let total = 0, folders = 0;
  const existing = [];
  for (const src of srcPaths) {
    const u = uploadFiles(src);
    if (u.isDir) folders++;
    for (const f of u.files) {
      if (f.emptyDir) continue;
      total++;
      if (fs.existsSync(path.join(dir, f.rel))) existing.push(f.rel);
    }
  }
  return { total, folders, existing: existing.slice(0, 200), existingCount: existing.length, names: srcPaths.map((p) => path.basename(p)) };
});
// policy: 'rename' (conservar ambos: "(1)", "(2)"…) | 'overwrite' | 'skip'
handle('project:upload', async (id, destDir, srcPaths, policy = 'rename') => {
  const root = projectDir(id);
  const dir = ws.inProject(root, destDir);
  const jobs = [];
  const tops = [];
  for (const src of srcPaths) {
    const u = uploadFiles(src);
    let top = u.base;
    if (policy === 'rename' && fs.existsSync(path.join(dir, top))) {
      // una carpeta que ya existe se copia entera con otro nombre; un archivo, igual
      top = copyName(dir, top, u.isDir);
    }
    tops.push(path.relative(root, path.join(dir, top)).split(path.sep).join('/'));
    for (const f of u.files) jobs.push({ ...f, dst: path.join(dir, top + f.rel.slice(u.base.length)) });
  }
  const total = jobs.filter((j) => !j.emptyDir).length;
  let done = 0, last = 0;
  for (const j of jobs) {
    if (j.emptyDir) { fs.mkdirSync(j.dst, { recursive: true }); continue; }
    if (policy === 'skip' && fs.existsSync(j.dst)) { done++; continue; }
    await fs.promises.mkdir(path.dirname(j.dst), { recursive: true });
    await fs.promises.copyFile(j.abs, j.dst);
    done++;
    if (Date.now() - last > 70) { last = Date.now(); win?.webContents.send('upload:progress', { id, done, total, name: path.basename(j.abs) }); }
  }
  win?.webContents.send('upload:progress', { id, done: total, total, name: '' });
  return tops;
});
handle('project:pickUpload', async (id, kind) => {
  const r = await dialog.showOpenDialog(win, {
    title: kind === 'folder' ? 'Subir carpeta' : 'Subir archivos',
    properties: kind === 'folder' ? ['openDirectory', 'multiSelections'] : ['openFile', 'multiSelections'],
  });
  return r.canceled ? [] : r.filePaths;
});
handle('project:reveal', (id, rel = '') => { const f = ws.inProject(projectDir(id), rel); rel ? shell.showItemInFolder(f) : shell.openPath(f); });
handle('project:openExternal', (id, rel) => shell.openPath(ws.inProject(projectDir(id), rel)));
handle('project:setMeta', (id, patch) => ws.updateProjectMeta(project(id).rel, patch));

// compilación
handle('compile:run', async (id, opts = {}) => {
  const p = project(id);
  const dir = ws.abs(p.rel);
  const meta = ws.projectMeta(dir);
  const mainFile = targetFile(id, opts.mainFile);
  const s = settings.load();
  const res = await compiler.compile({
    projectId: id, projectDir: dir, mainFile, engine: opts.engine || meta.compiler || s.defaultCompiler, settings: s,
    onOutput: (chunk) => win?.webContents.send('compile:output', { id, chunk }),
    onStatus: (text) => win?.webContents.send('compile:status', { id, text }),
  });
  if (res.pdfPath) {
    res.pdfUrl = `folio://build/${id}/${path.relative(compiler.buildDir(id), res.pdfPath).split(path.sep).map(encodeURIComponent).join('/')}`;
    ws.updateProjectMeta(p.rel, { lastCompiled: new Date().toISOString() });
  }
  return { ...res, mainFile };
});
handle('compile:cancel', (id) => compiler.cancel(id));
/** Documento a compilar: el que pide la interfaz (si es un .tex del proyecto) o el principal. */
function targetFile(id, file) {
  const p = project(id);
  const dir = ws.abs(p.rel);
  if (file && /\.(tex|ltx)$/i.test(file)) { ws.inProject(dir, file); if (fs.existsSync(path.join(dir, file))) return file; }
  return ws.resolveMainFile(dir, ws.projectMeta(dir));
}
handle('compile:lastPdf', (id, file) => {
  const main = targetFile(id, file);
  const f = compiler.lastPdf(id, main);
  if (!f) return null;
  return `folio://build/${id}/${path.relative(compiler.buildDir(id), f).split(path.sep).map(encodeURIComponent).join('/')}`;
});
handle('compile:saveThumb', (id, dataUrl) => {
  fs.mkdirSync(thumbsDir(), { recursive: true });
  fs.writeFileSync(path.join(thumbsDir(), path.basename(id) + '.png'), Buffer.from(dataUrl.split(',')[1], 'base64'));
});
/** Para el generador automático: qué proyectos tienen PDF y si su miniatura está al día. */
handle('compile:thumbStatus', () => {
  const out = [];
  for (const p of index.values()) {
    const pdf = compiler.lastPdf(p.id, p.mainFile);
    let pdfMtime = 0, thumbMtime = 0;
    try { if (pdf) pdfMtime = fs.statSync(pdf).mtimeMs; } catch {}
    try { thumbMtime = fs.statSync(path.join(thumbsDir(), p.id + '.png')).mtimeMs; } catch {}
    out.push({ id: p.id, pdfMtime, thumbMtime, mtime: p.mtime });
  }
  return out;
});
handle('compile:thumbs', () => {
  try { return fs.readdirSync(thumbsDir()).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4)); } catch { return []; }
});
handle('compile:savePdf', async (id, file) => {
  const p = project(id);
  const main = targetFile(id, file);
  const f = compiler.lastPdf(id, main);
  if (!f) throw new Error('Todavía no hay PDF: compila primero');
  const isMain = main === ws.resolveMainFile(ws.abs(p.rel), ws.projectMeta(ws.abs(p.rel)));
  const r = await dialog.showSaveDialog(win, { title: 'Guardar PDF', defaultPath: (isMain ? p.name : path.basename(main).replace(/\.\w+$/, '')) + '.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.copyFileSync(f, r.filePath);
  touchNow(r.filePath); // lo descargado lleva la fecha de hoy, no la de la última edición
  return r.filePath;
});
handle('synctex:fromCode', (id, file, line, column, target) => {
  return compiler.syncFromCode({ projectId: id, mainFile: targetFile(id, target), file, line, column, settings: settings.load() });
});
handle('synctex:fromPdf', (id, page, x, y, target) => {
  return compiler.syncFromPdf({ projectId: id, projectDir: projectDir(id), mainFile: targetFile(id, target), page, x, y, settings: settings.load() });
});

// observar cambios hechos fuera de la app (Explorador, otros editores, IA, etc.)
let watcher = null;
let watchTimer = null;
const pending = new Set();
handle('project:watch', (id) => {
  watcher?.close(); watcher = null;
  if (!id) return;
  const dir = projectDir(id);
  try {
    watcher = fs.watch(dir, { recursive: true }, (_ev, file) => {
      if (!file) return;
      const rel = String(file).split(path.sep).join('/');
      if (rel === ws.PROJECT_MARKER) return;
      pending.add(rel);
      clearTimeout(watchTimer);
      watchTimer = setTimeout(() => { win?.webContents.send('project:changed', { id, paths: [...pending] }); pending.clear(); }, 250);
    });
  } catch { /* sin observador */ }
});
