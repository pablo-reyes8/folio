// Compilación local, sin Docker.
//
// Misma idea que el servicio CLSI de Overleaf: el proyecto se sincroniza a una carpeta de
// compilación propia (%APPDATA%/Folio/builds/<id>) y ahí se corre el motor. Así los .aux,
// .log, .synctex, etc. nunca ensucian la carpeta del proyecto ni el backup.
//
// En vez de latexmk (que necesita Perl) se hace el ciclo a mano:
//   motor -> bibtex/biber (si hace falta) -> makeindex (si hace falta) -> motor ... hasta estabilizar.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { app } = require('electron');
const ws = require('./workspace');
const { parseLog, parseBlg } = require('./logparser');

const SKIP_DIRS = new Set(['conversations', '.git', 'node_modules', '__pycache__']);
const SKIP_EXT = new Set(['.npy', '.db', '.xlsx', '.parquet', '.pkl', '.dta', '.zip']);
const RUN_TIMEOUT_MS = 6 * 60 * 1000;
const MAX_RUNS = 5;

const running = new Map(); // projectId -> { child, cancelled }
let distroCache = null;

function buildDir(projectId) {
  return path.join(app.getPath('userData'), 'builds', projectId);
}

function texBin(name, settings) {
  if (settings.texBinDir) return path.join(settings.texBinDir, name);
  return name;
}

/** Usa el resultado guardado en ajustes para no preguntarle a LaTeX en cada arranque. */
function seedDistro(d) { if (d?.ok) distroCache = d; }

/** Detecta MiKTeX / TeX Live (MiKTeX puede tardar varios segundos en contestar). */
function detectDistro(settings, force = false) {
  if (distroCache && !force) return Promise.resolve(distroCache);
  return new Promise((resolve) => {
    execFile(texBin('pdflatex', settings), ['--version'], { windowsHide: true, timeout: 20000 }, (err, stdout) => {
      if (err) { resolve({ ok: false, name: null, version: null }); return; }
      const first = String(stdout).split(/\r?\n/)[0] || '';
      distroCache = { ok: true, name: /MiKTeX/i.test(stdout) ? 'MiKTeX' : /TeX Live/i.test(stdout) ? 'TeX Live' : 'TeX', version: first };
      resolve(distroCache);
    });
  });
}

/** Copia al build solo lo que cambió y borra lo que ya no existe en el proyecto. */
function syncToBuild(projectDir, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const manifestFile = path.join(outDir, '.folio-manifest.json');
  let manifest = {};
  try { manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8')); } catch {}
  const next = {};
  const walk = (d, depth) => {
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (ws.HIDDEN.has(e.name)) continue;
      const src = path.join(d, e.name);
      const rel = path.relative(projectDir, src);
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || depth > 10) continue;
        walk(src, depth + 1);
        continue;
      }
      if (SKIP_EXT.has(path.extname(e.name).toLowerCase())) continue;
      let st; try { st = fs.statSync(src); } catch { continue; }
      const sig = `${st.size}:${Math.round(st.mtimeMs)}`;
      next[rel] = sig;
      const dst = path.join(outDir, rel);
      if (manifest[rel] === sig && fs.existsSync(dst)) continue;
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }
  };
  walk(projectDir, 0);
  for (const rel of Object.keys(manifest)) {
    if (!(rel in next)) { try { fs.unlinkSync(path.join(outDir, rel)); } catch {} }
  }
  fs.writeFileSync(manifestFile, JSON.stringify(next));
}

/** auto: xelatex si el documento usa fontspec/unicode-math/polyglossia, lualatex si usa luacode. */
function pickEngine(requested, mainAbs) {
  if (requested && requested !== 'auto') return requested;
  let src = '';
  try { src = fs.readFileSync(mainAbs, 'utf8').slice(0, 60000); } catch {}
  const pre = src.split('\\begin{document}')[0].replace(/(^|[^\\])%.*$/gm, '$1');
  if (/\\usepackage(\[[^\]]*\])?\{[^}]*\b(luacode|luatexja|lua-ul|luamplib)\b/.test(pre) || /\\directlua/.test(pre)) return 'lualatex';
  if (/\\usepackage(\[[^\]]*\])?\{[^}]*\b(fontspec|unicode-math|polyglossia|xeCJK|xltxtra)\b/.test(pre) || /\\setmainfont/.test(pre)) return 'xelatex';
  return 'pdflatex';
}

function needsShellEscape(mainAbs) {
  try {
    const pre = fs.readFileSync(mainAbs, 'utf8').slice(0, 60000).split('\\begin{document}')[0].replace(/(^|[^\\])%.*$/gm, '$1');
    return /\\usepackage(\[[^\]]*\])?\{[^}]*\b(minted|svg|pythontex|gnuplottex|epstopdf|bashful|shellesc)\b/.test(pre);
  } catch { return false; }
}

/** Paquetes o clases que LaTeX no encontró, para decir exactamente qué instalar. */
function missingPackages(log) {
  const out = new Set();
  for (const m of log.matchAll(/File `([^']+)\.(sty|cls|def|cfg|fd|clo)' not found/g)) out.add(m[1]);
  // faltas que no dicen el nombre del paquete pero tienen uno conocido
  if (/auto expansion is only possible with scalable fonts/.test(log)) out.add('cm-super'); // microtype + T1 sin fuentes Type 1
  if (/Font T1\/cmr|ecrm\d+|tcrm\d+/.test(log) && /not loadable|Metric \(TFM\) file not found/.test(log)) out.add('cm-super');
  if (/lmodern|lmr\w*\.fd|Font T1\/lmr/.test(log) && /not found|not loadable/.test(log)) out.add('lm');
  return [...out];
}

function hashFile(f) {
  try { return crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex'); } catch { return null; }
}

function run(projectId, cmd, args, cwd, env, onOutput) {
  return new Promise((resolve) => {
    const state = running.get(projectId);
    if (state?.cancelled) { resolve({ code: -1, cancelled: true }); return; }
    const child = spawn(cmd, args, { cwd, env, windowsHide: true });
    if (state) state.child = child;
    let out = '';
    const onData = (b) => { const s = b.toString(); out += s; onOutput?.(s); };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    const timer = setTimeout(() => { out += '\n[Folio] Tiempo máximo excedido, se detuvo la compilación.\n'; killTree(child); }, RUN_TIMEOUT_MS);
    child.on('error', (err) => { clearTimeout(timer); resolve({ code: -1, out: out + `\n${err.message}`, notFound: err.code === 'ENOENT' }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out, cancelled: running.get(projectId)?.cancelled }); });
  });
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  else child.kill('SIGKILL');
}

function cancel(projectId) {
  const st = running.get(projectId);
  if (!st) return false;
  st.cancelled = true;
  killTree(st.child);
  return true;
}

async function compileOnce({ projectId, projectDir, mainFile, engine: requested, settings, onOutput }) {
  // si ya hay una compilación de este proyecto (p. ej. la de las miniaturas), esperar a que termine
  while (running.has(projectId)) await running.get(projectId).done;
  const started = Date.now();
  let finish;
  running.set(projectId, { child: null, cancelled: false, done: new Promise((r) => { finish = r; }) });
  const outDir = buildDir(projectId);
  try {
    if (!mainFile) return { ok: false, status: 'nomain', message: 'El proyecto no tiene un archivo .tex principal.' };
    syncToBuild(projectDir, outDir);
    const mainAbs = path.join(outDir, mainFile);
    if (!fs.existsSync(mainAbs)) return { ok: false, status: 'nomain', message: `No existe ${mainFile}` };
    const engine = pickEngine(requested, mainAbs);
    const distro = await detectDistro(settings);
    const cwd = path.dirname(mainAbs);
    const base = path.basename(mainFile, path.extname(mainFile));
    const pdfFile = path.join(cwd, base + '.pdf');
    const logFile = path.join(cwd, base + '.log');
    const env = { ...process.env, max_print_line: '10000', error_line: '254', half_error_line: '238' };

    const engineArgs = ['-synctex=1', '-interaction=nonstopmode', '-file-line-error'];
    // minted, svg, pythontex… necesitan ejecutar programas externos (Overleaf también lo permite)
    if (needsShellEscape(mainAbs)) engineArgs.push('-shell-escape');
    if (distro.name === 'MiKTeX') engineArgs.push('-enable-installer', '-max-print-line=10000');
    // Beamer pide la fuente T1/cmss/b/n (sans negrita) para \mathbf, y LaTeX no la tiene definida: la cambia en
    // silencio por la normal y, por ejemplo, la "1" del indicador \mathbf{1} sale sin negrita. Se define como
    // la "bx" (la negrita que sí existe) desde la línea de comandos, sin tocar el documento. Si el nombre
    // del archivo trae caracteres raros, se compila como siempre.
    const mainName = path.basename(mainFile);
    if (/^[\w .()+,=-]+$/.test(mainName)) {
      engineArgs.push(`-jobname=${base}`, String.raw`\AtBeginDocument{\DeclareFontShape{T1}{cmss}{b}{n}{<->ssub*cmss/bx/n}{}}\input{${mainName}}`);
    } else engineArgs.push(mainName);

    const pdfBefore = fs.existsSync(pdfFile) ? fs.statSync(pdfFile).mtimeMs : 0;
    let transcript = '';
    const step = async (cmd, args) => {
      onOutput?.(`\n$ ${cmd} ${args.join(' ')}\n`);
      const r = await run(projectId, texBin(cmd, settings), args, cwd, env, onOutput);
      transcript += `\n$ ${cmd} ${args.join(' ')}\n${r.out || ''}`;
      return r;
    };
    const readLog = () => { try { return fs.readFileSync(logFile, 'latin1'); } catch { return ''; } };
    const needsRerun = (log) => /Rerun to get|Label\(s\) may have changed|Rerun LaTeX|Please rerun|rerunfilecheck Warning|has changed\. Rerun/i.test(log);

    // Además de los avisos de "Rerun", se repite si quedaron referencias sin resolver y el .aux cambió en esa pasada
    // (la primera compilación de un documento nuevo: así \ref y \label no salen como "??").
    const auxFile = path.join(cwd, base + '.aux');
    let lastAux = hashFile(auxFile);
    const wantsRerun = () => {
      const log = readLog();
      const now = hashFile(auxFile);
      const changed = now !== lastAux;
      lastAux = now;
      return needsRerun(log) || (changed && /undefined references|Reference `[^']*' on page \d+ undefined/i.test(log));
    };

    let runs = 0;
    let r = await step(engine, engineArgs); runs++;
    if (r.notFound) return { ok: false, status: 'notex', message: `No se encontró "${engine}". Instala MiKTeX o TeX Live, o configura la carpeta de binarios en Ajustes.` };
    if (r.cancelled) return { ok: false, status: 'cancelled', message: 'Compilación cancelada' };

    // Bibliografía
    let bibChanged = false;
    const aux = (() => { try { return fs.readFileSync(path.join(cwd, base + '.aux'), 'latin1'); } catch { return ''; } })();
    const bcf = path.join(cwd, base + '.bcf');
    const bbl = path.join(cwd, base + '.bbl');
    const bblBefore = hashFile(bbl);
    if (fs.existsSync(bcf) && fs.statSync(bcf).mtimeMs >= started - 1000) {
      const b = await step('biber', [base]);
      if (b.cancelled) return { ok: false, status: 'cancelled', message: 'Compilación cancelada' };
    } else if (/\\bibdata\{/.test(aux)) {
      const b = await step('bibtex', [base]);
      if (b.cancelled) return { ok: false, status: 'cancelled', message: 'Compilación cancelada' };
      // multibib / chapterbib: otros .aux con \bibdata
      for (const f of fs.readdirSync(cwd)) {
        if (f.endsWith('.aux') && f !== base + '.aux') {
          try { if (/\\bibdata\{/.test(fs.readFileSync(path.join(cwd, f), 'latin1'))) await step('bibtex', [f.slice(0, -4)]); } catch {}
        }
      }
    }
    bibChanged = hashFile(bbl) !== bblBefore;

    // Índices
    let idxRan = false;
    const idx = path.join(cwd, base + '.idx');
    if (fs.existsSync(idx) && fs.statSync(idx).size > 0) { await step('makeindex', [base + '.idx']); idxRan = true; }
    if (fs.existsSync(path.join(cwd, base + '.glo'))) { await step('makeindex', ['-s', base + '.ist', '-o', base + '.gls', base + '.glo']); idxRan = true; }

    if (bibChanged || idxRan) { r = await step(engine, engineArgs); runs++; }
    while (runs < MAX_RUNS && !r.cancelled && wantsRerun()) { r = await step(engine, engineArgs); runs++; }
    if (r.cancelled) return { ok: false, status: 'cancelled', message: 'Compilación cancelada' };

    const log = readLog();
    const parsed = parseLog(log, { buildRoot: outDir, mainDir: cwd });
    try {
      const blgFile = path.join(cwd, base + '.blg');
      if (fs.statSync(blgFile).mtimeMs >= started - 1000) {
        for (const item of parseBlg(fs.readFileSync(blgFile, 'latin1'))) {
          if (item.file) item.file = path.relative(outDir, path.resolve(cwd, item.file)).split(path.sep).join('/');
          parsed.warnings.push({ ...item, level: 'warning' }); // los errores de BibTeX no impiden el PDF: se muestran como advertencia
        }
      }
    } catch {}
    const pdfExists = fs.existsSync(pdfFile);
    const pdfFresh = pdfExists && fs.statSync(pdfFile).mtimeMs > pdfBefore;
    const missing = missingPackages(log);
    let message;
    if (missing.length) {
      message = distro.name === 'MiKTeX'
        ? `Faltan paquetes de LaTeX: ${missing.join(', ')}. Instálalos desde MiKTeX Console → Packages, o en una terminal: ${missing.map((p) => `miktex packages install ${p}`).join(' && ')}. También puedes activar "Always install missing packages on-the-fly" en MiKTeX Console → Settings.`
        : `Faltan paquetes de LaTeX: ${missing.join(', ')}. Instálalos con: tlmgr install ${missing.join(' ')}`;
    }
    return {
      missing, message,
      ok: pdfExists && parsed.errors.length === 0,
      status: parsed.errors.length ? (pdfFresh ? 'errors' : 'failure') : pdfFresh ? 'success' : pdfExists ? 'stale' : 'failure',
      engine, runs, distro: distro.name,
      pdfPath: pdfExists ? pdfFile : null,
      synctexPath: path.join(cwd, base + '.synctex.gz'),
      buildDir: outDir,
      mainDirRel: path.dirname(mainFile) === '.' ? '' : path.dirname(mainFile).split(path.sep).join('/'),
      log: log || transcript,
      transcript,
      errors: parsed.errors,
      warnings: parsed.warnings,
      typesetting: parsed.typesetting,
      duration: Date.now() - started,
    };
  } finally {
    running.delete(projectId);
    finish();
  }
}

// ---------------------------------------------------------------- paquetes faltantes

const triedPackages = new Set(); // no reintentar en la misma sesión un paquete que no se pudo instalar
let installQueue = Promise.resolve(); // MiKTeX no admite dos instalaciones a la vez

/** Instala un paquete de MiKTeX para el usuario actual (no pide permisos de administrador). */
function installPackage(name, settings, onOutput) {
  const job = installQueue.then(() => new Promise((resolve) => {
    onOutput?.(`\n$ miktex packages install ${name}\n`);
    const child = spawn(texBin('miktex', settings), ['packages', 'install', name], { windowsHide: true });
    let out = '';
    const onData = (b) => { const s = b.toString(); out += s; onOutput?.(s); };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    const timer = setTimeout(() => killTree(child), 4 * 60 * 1000);
    child.on('error', () => { clearTimeout(timer); resolve(false); });
    child.on('close', (code) => { clearTimeout(timer); resolve(code === 0 && !/unknown package|not found|error/i.test(out.replace(/security risk[^\n]*/gi, ''))); });
  }));
  installQueue = job.catch(() => {});
  return job;
}

/**
 * Compila. Si falla porque faltan paquetes y la distribución es MiKTeX, los instala
 * automáticamente y vuelve a compilar una vez.
 */
async function compile(opts) {
  const { settings, onOutput } = opts;
  let r = await compileOnce(opts);
  let total = r.duration || 0;
  const installed = [], failed = [];
  // hasta 8 rondas: un paquete instalado puede revelar otro que también falta (minted pide 4 o 5 en cadena)
  for (let round = 0; round < 8; round++) {
    if (!r.missing?.length || r.distro !== 'MiKTeX' || settings.autoInstallPackages === false) break;
    const pending = r.missing.filter((p) => !triedPackages.has(p));
    if (!pending.length) break;
    onOutput?.(`\n[Folio] Faltan paquetes: ${pending.join(', ')}. Instalando automáticamente…\n`);
    opts.onStatus?.(`Instalando ${pending.join(', ')}…`);
    let any = false;
    for (const p of pending) {
      triedPackages.add(p);
      if (await installPackage(p, settings, onOutput)) { installed.push(p); any = true; } else failed.push(p);
    }
    if (!any) break;
    opts.onStatus?.('Compilando de nuevo…');
    r = await compileOnce(opts);
    total += r.duration || 0;
  }
  if (installed.length || failed.length) {
    r.installed = installed;
    const note = [installed.length ? `Se instalaron automáticamente: ${installed.join(', ')}.` : null,
      failed.length ? `No se pudieron instalar automáticamente: ${failed.join(', ')}.` : null].filter(Boolean).join(' ');
    r.message = r.missing?.length ? `${note} ${r.message || ''}`.trim() : note;
    r.duration = total;
  }
  return r;
}

/** Ruta del último PDF compilado (si existe) sin recompilar. */
function lastPdf(projectId, mainFile) {
  if (!mainFile) return null;
  const base = mainFile.replace(/\.tex$/i, '');
  const f = path.join(buildDir(projectId), base + '.pdf');
  return fs.existsSync(f) ? f : null;
}

// ---------------------------------------------------------------- SyncTeX

function synctex(args, cwd, settings) {
  return new Promise((resolve) => {
    execFile(texBin('synctex', settings), args, { cwd, windowsHide: true, timeout: 15000 }, (err, stdout) => resolve(err ? '' : String(stdout)));
  });
}

/** Código -> PDF. Devuelve posiciones en puntos PDF. */
async function syncFromCode({ projectId, mainFile, file, line, column, settings }) {
  const outDir = buildDir(projectId);
  const base = mainFile.replace(/\.tex$/i, '');
  const pdf = path.join(outDir, base + '.pdf');
  const mainDir = path.dirname(pdf);
  const input = path.join(outDir, file);
  const out = await synctex(['view', '-i', `${line}:${column || 0}:${input}`, '-o', pdf], mainDir, settings);
  const results = [];
  let cur = null;
  for (const l of out.split(/\r?\n/)) {
    const m = l.match(/^(\w+):(.*)$/);
    if (!m) continue;
    const [, k, v] = m;
    if (k === 'Page') { cur = { page: +v }; results.push(cur); }
    else if (cur && ['h', 'v', 'W', 'H', 'x', 'y'].includes(k)) cur[k] = +v;
  }
  return results;
}

/**
 * Beamer copia el contenido de un marco "fragile" (con verbatim) a un archivo auxiliar `main.4.vrb` en
 * la carpeta de compilación, y SyncTeX apunta a ese archivo, que no existe en el proyecto. Aquí se busca
 * en los .tex del proyecto el mismo texto para llevar al lugar real del código.
 */
function mapVrbToSource(projectDir, outDir, mainFile, rel, line) {
  if (!/\.vrb$/i.test(rel)) return null;
  let vrb;
  try { vrb = fs.readFileSync(path.join(outDir, rel), 'utf8').split(/\r?\n/); } catch { return null; }
  const want = (vrb[line - 1] || '').trim();
  const prev = (vrb[line - 2] || '').trim();
  const walk = (dir, depth, acc) => {
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
    for (const e of ents) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < 3) walk(p, depth + 1, acc); } else if (/\.tex$/i.test(e.name)) acc.push(p);
    }
    return acc;
  };
  const main = path.join(projectDir, mainFile);
  const files = [main, ...walk(projectDir, 0, []).filter((f) => f !== main)];
  const title = (vrb.find((l) => /\\frametitle\{/.test(l)) || '').match(/\\frametitle\{(.*)\}\s*$/)?.[1];
  let best = null;
  for (const f of files) {
    let lines; try { lines = fs.readFileSync(f, 'utf8').split(/\r?\n/); } catch { continue; }
    lines.forEach((text, i) => {
      const t = text.trim();
      let score = 0;
      if (want && t === want) score += 2 + (prev && (lines[i - 1] || '').trim() === prev ? 1 : 0);
      else if (!want && !t && prev && (lines[i - 1] || '').trim() === prev) score += 1; // línea en blanco justo después de la anterior
      if (!score && title && /\\begin\{frame\}/.test(t) && t.includes(title)) score = 0.5; // al menos, el marco
      if (score && (!best || score > best.score)) best = { score, file: f, line: i + 1 };
    });
    if (best && best.score >= 2) break;
  }
  return best && { file: path.relative(projectDir, best.file).split(path.sep).join('/'), line: best.line };
}

/** PDF -> código. */
async function syncFromPdf({ projectId, projectDir, mainFile, page, x, y, settings }) {
  const outDir = buildDir(projectId);
  const base = mainFile.replace(/\.tex$/i, '');
  const pdf = path.join(outDir, base + '.pdf');
  const out = await synctex(['edit', '-o', `${page}:${x}:${y}:${pdf}`], path.dirname(pdf), settings);
  const input = out.match(/^Input:(.*)$/m)?.[1];
  const line = +(out.match(/^Line:(-?\d+)$/m)?.[1] || 0);
  if (!input) return null;
  let resolved = path.resolve(path.dirname(pdf), input.trim());
  let rel = path.relative(outDir, resolved).split(path.sep).join('/');
  rel = rel.replace(/^\.\//, '');
  if (rel.startsWith('..')) return null;
  // archivos que solo existen en la carpeta de compilación (p. ej. los .vrb de Beamer): buscar el código real
  if (projectDir && !fs.existsSync(path.join(projectDir, ...rel.split('/')))) return mapVrbToSource(projectDir, outDir, mainFile, rel, line);
  return { file: rel, line: Math.max(1, line) };
}

module.exports = { compile, cancel, lastPdf, buildDir, detectDistro, seedDistro, syncFromCode, syncFromPdf, pickEngine, mapVrbToSource };
