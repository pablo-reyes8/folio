// Vista de proyecto: archivos | editor | PDF, como Overleaf pero local.
import { h, append, clear, debounce, ext, basename, dirname, formatSize, collator, timeAgo } from './lib/dom.js';
import { icon, fileIcon, fileKind } from './lib/icons.js';
import { toast, errorToast, modal, prompt, confirm, menu, iconButton } from './lib/ui.js';
import { createEditor } from './editor.js';
import { createPdfView, renderThumbnail, createPresenter } from './pdfview.js';
import { computeStats } from './texstats.js';
import { createSymbolPanel } from './symbols.js';
import { createMathPreview } from './mathpreview.js';

const api = window.folio;
const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp']);
const TEXT_EXT = new Set(['tex', 'bib', 'sty', 'cls', 'bst', 'bbx', 'cbx', 'txt', 'md', 'csv', 'tsv', 'json', 'dat', 'py', 'r', 'm', 'do', 'jl',
  'yaml', 'yml', 'toml', 'ltx', 'dtx', 'ins', 'lua', 'tikz', 'pgf', 'def', 'cfg', 'clo', 'log', 'gitignore', 'bbl', 'csl', 'xml', 'html', 'css', 'js']);

function kindOf(path) {
  const e = ext(path);
  if (e === 'json' && /(^|\/)conversations\//.test(path)) return 'chat';
  if (IMAGE_EXT.has(e)) return 'image';
  if (e === 'pdf') return 'pdf';
  if (TEXT_EXT.has(e) || !path.includes('.')) return 'text';
  return 'binary';
}

export function createProjectView(app, projectId) {
  const S = app.state.settings;
  const lsKey = (k) => `folio.p.${projectId}.${k}`;
  const st = {
    project: null,
    files: [],
    // Lo último que tenías abierto se sigue guardando siempre (no se borra nada); solo se reabre si el ajuste "Recordar" está activo.
    expanded: new Set(S.restoreTabs ? JSON.parse(localStorage.getItem(lsKey('expanded')) || '[]') : []),
    tabs: [],            // { path, kind, dirty, savedText }
    active: null,
    compiling: false,
    edits: 0,            // cambios hechos en el editor (para saber si hay que recompilar)
    compiledEdits: 0,
    again: false,
    result: null,
    target: null,        // .tex cuyo PDF se muestra (el principal u otro documento completo)
    results: new Map(),  // último resultado de compilación por documento
    showLog: false,
    logTab: 'problems',
    rawOutput: '',
    pdfInfo: { zoom: 1, page: 1, pages: 0 },
    selectedPath: null,
    sel: new Set(),      // selección múltiple del árbol (Ctrl / Mayús + clic); solo vale si incluye selectedPath
    anchor: null,        // desde dónde se extiende la selección con Mayús
    visible: [],         // rutas en el orden en que se ven en el árbol
    data: { labels: [], citations: [], images: [], texFiles: [], bibFiles: [] },
    saving: 0,
    disposed: false,
  };

  // ------------------------------------------------------------ esqueleto

  const root = h('div.proj');
  const topbar = h('header.proj-top');
  const filesPane = h('aside.files-pane');
  const centerPane = h('section.center-pane');
  const pdfPane = h('section.pdf-pane');
  const rz1 = h('div.resizer', { title: 'Arrastra para cambiar el ancho' });
  const rz2 = h('div.resizer', { title: 'Arrastra para cambiar el ancho' });
  const body = h('div.proj-body', filesPane, rz1, centerPane, rz2, pdfPane);
  root.append(topbar, body);

  const widths = JSON.parse(localStorage.getItem('folio.paneWidths') || '{"files":250,"pdf":0}');
  const applyWidths = () => {
    filesPane.style.width = widths.files + 'px';
    pdfPane.style.width = widths.pdf ? widths.pdf + 'px' : '46%';
  };
  applyWidths();
  // Barras para cambiar el ancho de los paneles. Sin medir el DOM en cada movimiento y con un
  // solo cambio por cuadro (requestAnimationFrame); una capa transparente mantiene el cursor.
  makeResizer(rz1, () => widths.files, (start, dx) => { widths.files = Math.max(170, Math.min(480, start + dx)); });
  makeResizer(rz2, () => pdfPane.getBoundingClientRect().width, (start, dx) => { widths.pdf = Math.max(280, Math.min(body.clientWidth - widths.files - 320, start - dx)); });
  function makeResizer(el, getStart, onMove) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const x0 = e.clientX;
      const start = getStart();
      const shield = h('div.resize-shield');
      document.body.append(shield);
      el.classList.add('active');
      let frame = 0, lastX = x0;
      const move = (ev) => {
        lastX = ev.clientX;
        if (frame) return;
        frame = requestAnimationFrame(() => { frame = 0; onMove(start, lastX - x0); applyWidths(); });
      };
      const up = () => {
        el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
        cancelAnimationFrame(frame);
        onMove(start, lastX - x0); applyWidths();
        shield.remove();
        el.classList.remove('active');
        localStorage.setItem('folio.paneWidths', JSON.stringify(widths));
      };
      el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    });
    el.addEventListener('dblclick', () => { widths.files = 250; widths.pdf = 0; applyWidths(); localStorage.setItem('folio.paneWidths', JSON.stringify(widths)); });
  }

  // ------------------------------------------------------------ editor + visores

  const editor = createEditor({
    dark: app.isDark(), fontSize: S.editorFontSize, wrap: S.wrapLines, smart: !!S.smartEditing,
    getProjectData: () => st.data,
    onChange: () => onEdit(),
    onCursor: () => { outline.follow = 'cursor'; outlineCursorSoon(); mathPreview.refresh(); },
    onScroll: () => { if (Date.now() < outline.hold) return; outline.follow = 'scroll'; outlineCursorSoon(); },
    onSave: () => compile(),
    onCompile: () => compile(),
    onSyncToPdf: () => syncToPdf(),
    onDefinition: (pos) => goToDefinition(pos),
    onContextMenu: (e, pos) => editorMenu(e, pos),
  });
  const editorHost = h('div.editor-host', editor.view.dom);

  // Vista previa de la fórmula bajo el cursor: usa también los \newcommand del documento (\ind, \Bc…)
  const macroCache = new Map(); // ruta -> { at, text } (los .tex que no están abiertos se leen y se guardan unos segundos)
  async function macroSources() {
    const out = [];
    const paths = [...new Set([st.active, st.project?.mainFile, ...st.files.filter((f) => f.type === 'file' && ext(f.path) === 'tex').map((f) => f.path)])]
      .filter((p) => p && ext(p) === 'tex').slice(0, 30);
    for (const p of paths) {
      const open = texOf(p);
      if (open != null) { out.push(open); continue; }
      const hit = macroCache.get(p);
      if (hit && Date.now() - hit.at < 8000) { out.push(hit.text); continue; }
      const text = await api.call('project:read', projectId, p).catch(() => '');
      macroCache.set(p, { at: Date.now(), text });
      out.push(text);
    }
    return out;
  }
  const mathPreview = createMathPreview({ editor, getSources: macroSources });

  // ------------------------------------------------------------ barra de formato (como Overleaf)

  const fmt = (ic, title, cmd) => iconButton(ic, title, () => editor.exec(cmd));
  const fmtBar = h('div.fmt-bar',
    fmt('bold', 'Negrita (Ctrl B)', 'bold'),
    fmt('italic', 'Cursiva (Ctrl I)', 'italic'),
    h('span.fmt-sep'),
    h('button.tool.fmt-menu', { title: 'Título de sección', onclick: (e) => menu([
      { label: 'Sección', hint: '\\section', run: () => editor.exec('section') },
      { label: 'Subsección', hint: '\\subsection', run: () => editor.exec('subsection') },
      { label: 'Subsubsección', hint: '\\subsubsection', run: () => editor.exec('subsubsection') },
      { label: 'Párrafo', hint: '\\paragraph', run: () => editor.exec('paragraph') },
    ], e.currentTarget) }, icon('heading'), icon('chevronDown', { size: 10 })),
    fmt('listUl', 'Lista con viñetas', 'itemize'),
    fmt('listOl', 'Lista numerada', 'enumerate'),
    h('span.fmt-sep'),
    h('button.tool.fmt-menu', { title: 'Matemática', onclick: (e) => menu([
      { label: 'En línea', hint: '$…$', run: () => editor.exec('inlineMath') },
      { label: 'Ecuación numerada', hint: 'equation', run: () => editor.exec('displayMath') },
    ], e.currentTarget) }, icon('math'), icon('chevronDown', { size: 10 })),
    h('button.tool.fmt-sym', { title: 'Letras griegas, símbolos y ecuaciones', onclick: (e) => toggleSymbols(e.currentTarget) }, h('span.fmt-sym-glyph', 'Ω'), h('span.fmt-sym-label', 'Símbolos')),
    fmt('table', 'Insertar tabla', 'table'),
    fmt('image', 'Insertar figura', 'figure'),
    h('span.fmt-sep'),
    fmt('link', 'Enlace (\\href)', 'href'),
    fmt('quote', 'Cita bibliográfica (\\cite)', 'cite'),
    h('button.tool.fmt-text', { title: 'Referencia cruzada (\\ref)', onclick: () => editor.exec('ref') }, '\\ref'),
    fmt('comment', 'Comentar o descomentar (Ctrl /)', 'comment'),
    h('div.spacer'),
    h('button.tool.fmt-sync', { title: 'Ir a esta posición en el PDF (Ctrl Alt →)', onclick: () => syncToPdf() }, h('span', 'Ver en el PDF'), icon('arrowRight', { size: 13 })),
  );
  // Panel flotante de símbolos: se queda abierto para insertar varios seguidos.
  let symbols = null;
  function closeSymbols() { symbols?.el.remove(); symbols = null; document.removeEventListener('mousedown', symbolsOutside, true); document.removeEventListener('keydown', symbolsKey, true); }
  const symbolsOutside = (e) => { if (symbols && !symbols.el.contains(e.target) && !e.target.closest('.fmt-sym')) closeSymbols(); };
  const symbolsKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeSymbols(); editor.focus(); } };
  function toggleSymbols(anchor) {
    if (symbols) { closeSymbols(); return; }
    symbols = createSymbolPanel({ onInsert: (text, opts) => editor.insert(text, opts) });
    document.body.append(symbols.el);
    const r = anchor.getBoundingClientRect();
    const w = symbols.el.offsetWidth, hgt = symbols.el.offsetHeight;
    symbols.el.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
    symbols.el.style.top = Math.min(r.bottom + 6, Math.max(8, innerHeight - hgt - 8)) + 'px';
    document.addEventListener('mousedown', symbolsOutside, true);
    document.addEventListener('keydown', symbolsKey, true);
  }

  const viewerHost = h('div.viewer-host');
  const tabsEl = h('div.tabs');
  const centerEmpty = h('div.center-empty');
  centerPane.append(tabsEl, fmtBar, editorHost, viewerHost, centerEmpty);

  const pdfView = createPdfView({
    onDoubleClick: (pos) => syncFromPdf(pos),
    onState: (s) => { st.pdfInfo = s; renderPdfState(); },
  });
  const pdfBar = h('div.pdf-bar');
  const logEl = h('div.log-panel');
  const pdfEmpty = h('div.pdf-empty');
  pdfPane.append(pdfBar, pdfView.el, logEl, pdfEmpty);

  let fileViewer = null; // createPdfView para PDFs del proyecto

  // ------------------------------------------------------------ carga

  async function load() {
    try {
      const p = await api.call('project:open', projectId);
      st.project = p;
      st.files = p.files;
      app.setTitlebar('project');
      render();
      api.call('project:watch', projectId);
      // abrir el archivo principal y el último PDF
      const lastTabs = S.restoreTabs ? JSON.parse(localStorage.getItem(lsKey('tabs')) || 'null') : null;
      const toOpen = (lastTabs?.tabs || []).filter((t) => st.files.some((f) => f.path === t));
      if (toOpen.length) { for (const t of toOpen) await openFile(t, { background: true }); await openFile(lastTabs.active && toOpen.includes(lastTabs.active) ? lastTabs.active : toOpen[0]); }
      else if (p.mainFile) await openFile(p.mainFile);
      if (!st.target) switchTarget(targetFor(st.active));
      await st.switching;
      if (!pdfView.hasDoc && st.target) compile(); // primera vez: compilar para ver el PDF
      collectProjectData();
    } catch (e) {
      errorToast(e);
      app.showOrganizer();
    }
  }

  // ------------------------------------------------------------ barra superior

  function renderTop() {
    clear(topbar);
    const p = st.project;
    if (!p) return;
    const folderParts = p.parent ? p.parent.split('/') : [];
    const r = st.result;
    let status = '';
    if (st.compiling) status = st.compileStatus || 'Compilando…';
    else if (r) {
      if (r.status === 'success') status = `Compilado en ${(r.duration / 1000).toFixed(1)} s`;
      else if (r.status === 'errors') status = `${r.errors.length} ${r.errors.length === 1 ? 'error' : 'errores'}`;
      else if (r.status === 'failure') status = 'No se pudo compilar';
      else if (r.status === 'cancelled') status = 'Cancelado';
      else if (r.message) status = r.message;
    }
    const saveState = st.saving ? 'Guardando…' : st.tabs.some((t) => t.dirty) ? 'Sin guardar' : '';
    const engineLabel = { pdflatex: 'pdfLaTeX', xelatex: 'XeLaTeX', lualatex: 'LuaLaTeX' };
    const engine = p.meta.compiler || null;

    topbar.append(
      h('div.top-left',
        h('button.back', { title: 'Volver al organizador (Alt ←)', onclick: () => leave() }, icon('arrowLeft'), h('span', 'Proyectos')),
        h('div.top-crumbs',
          folderParts.map((part, i) => [h('button.crumb', { onclick: () => leave(folderParts.slice(0, i + 1).join('/')) }, part), icon('chevronRight', { size: 12 })]),
          h('span.top-name', p.name),
        ),
        saveState ? h('span.save-state', saveState) : null,
      ),
      h('div.top-right',
        status ? h(`button.compile-status${r && r.status !== 'success' && !st.compiling ? '.bad' : ''}`, { onclick: () => toggleLog(true), title: 'Ver registro' }, status) : null,
        h('div.split',
          st.compiling
            ? h('button.btn.btn-primary.compile-btn', { onclick: () => api.call('compile:cancel', projectId) }, h('span.spinner'), h('span', 'Detener'))
            : h('button.btn.btn-primary.compile-btn', { onclick: () => compile(), title: 'Compilar (Ctrl+Enter / Ctrl+S)' }, icon('play', { size: 12 }), h('span', 'Compilar')),
          h('button.btn.btn-primary.split-more', { title: 'Opciones de compilación', onclick: (e) => menu([
            { heading: 'Motor' },
            { label: 'Automático', checked: !engine, run: () => setEngine(null) },
            ...['pdflatex', 'xelatex', 'lualatex'].map((x) => ({ label: engineLabel[x], checked: engine === x, run: () => setEngine(x) })),
            'sep',
            { heading: 'Qué compilar' },
            { label: 'El documento abierto', checked: p.meta.compileMode !== 'main', run: () => setCompileMode(null) },
            { label: 'Siempre el archivo principal', checked: p.meta.compileMode === 'main', run: () => setCompileMode('main') },
            'sep',
            { heading: 'Archivo principal' },
            ...(st.files.filter((f) => f.type === 'file' && ext(f.path) === 'tex').map((f) => ({ label: f.path, checked: f.path === p.mainFile, run: () => setMain(f.path) }))),
            'sep',
            { label: 'Compilar al dejar de escribir', checked: app.state.settings.autoCompile, run: () => app.setSetting({ autoCompile: !app.state.settings.autoCompile }).then(renderTop) },
          ], e.currentTarget, { align: 'end' }) }, icon('chevronDown', { size: 12 })),
        ),
        iconButton('download', 'Guardar PDF como…', () => api.call('compile:savePdf', projectId, st.target).then((f) => f && toast('PDF guardado')).catch(errorToast)),
        iconButton('external', 'Abrir carpeta del proyecto', () => api.call('project:reveal', projectId, '')),
      ),
    );
  }

  async function setEngine(engine) {
    st.project.meta = await api.call('project:setMeta', projectId, { compiler: engine });
    renderTop();
    compile();
  }
  async function setMain(path) {
    st.project.meta = await api.call('project:setMeta', projectId, { mainFile: path });
    st.project.mainFile = path;
    renderTop(); renderTree();
    toast(`Archivo principal: ${path}`);
    await switchTarget(targetFor(st.active));
    compile();
  }
  async function setCompileMode(mode) {
    st.project.meta = await api.call('project:setMeta', projectId, { compileMode: mode });
    renderTop();
    await switchTarget(targetFor(st.active));
  }

  // ------------------------------------------------------------ qué documento se compila
  //
  // Si el archivo abierto es un documento completo (\documentclass … \begin{document}), se compila
  // ese: así se pueden tener varias versiones en un proyecto y ver cada una. Un capítulo sin
  // preámbulo compila el último documento que estabas viendo (o el principal), y la línea mágica
  // `% !TEX root = otro.tex` manda siempre.

  const stripComments = (t) => t.replace(/(^|[^\\])%.*$/gm, '$1');
  function isStandalone(text) {
    const t = stripComments(text);
    return /\\documentclass\s*[\[{]/.test(t) && /\\begin\s*\{document\}/.test(t);
  }
  function texOf(path) {
    return editor.textOf(path) ?? st.tabs.find((t) => t.path === path)?.savedText ?? null;
  }
  function targetFor(path) {
    const main = st.project?.mainFile || null;
    const exists = (f) => f && st.files.some((x) => x.type === 'file' && x.path === f);
    const fallback = exists(st.target) ? st.target : main;
    if (st.project?.meta?.compileMode === 'main') return main;
    if (!path || !/\.(tex|ltx)$/i.test(path)) return fallback;
    const text = texOf(path);
    if (text == null) return fallback;
    const root = text.split(/\r?\n/, 30).join('\n').match(/^\s*%\s*!\s*TeX\s+root\s*=\s*(.+?)\s*$/im)?.[1];
    if (root) {
      const parts = [...dirname(path).split('/').filter(Boolean)];
      for (const seg of root.replace(/\\/g, '/').split('/')) { if (seg === '..') parts.pop(); else if (seg && seg !== '.') parts.push(seg); }
      const f = parts.join('/');
      if (exists(f)) return f;
      if (exists(f + '.tex')) return f + '.tex';
    }
    return isStandalone(text) ? path : fallback;
  }
  /** Cambia el PDF visible al del documento indicado (su último PDF, si ya se compiló). */
  function switchTarget(target) {
    if (!target || target === st.target) return st.switching;
    st.switching = loadTarget(target);
    return st.switching;
  }
  async function loadTarget(target) {
    if (st.result) st.results.set(st.target, st.result);
    st.target = target;
    st.result = st.results.get(target) || null;
    const last = st.result?.pdfUrl || (await api.call('compile:lastPdf', projectId, target).catch(() => null));
    if (st.target !== target || st.disposed) return;
    if (last) await pdfView.load(last, { keepPosition: false });
    else pdfView.reset();
    renderTop(); renderPdfState(); renderLog();
  }

  // ------------------------------------------------------------ árbol de archivos

  function buildTree() {
    const rootNode = { name: '', path: '', type: 'dir', children: [] };
    const map = new Map([['', rootNode]]);
    const sorted = [...st.files].sort((a, b) => a.path.split('/').length - b.path.split('/').length);
    for (const f of sorted) {
      const parent = map.get(dirname(f.path)) || rootNode;
      const node = { ...f, name: basename(f.path), children: f.type === 'dir' ? [] : null };
      parent.children.push(node);
      if (f.type === 'dir') map.set(f.path, node);
    }
    const sortRec = (n) => {
      n.children?.sort((a, b) => (a.type === b.type ? collator.compare(a.name, b.name) : a.type === 'dir' ? -1 : 1));
      n.children?.forEach(sortRec);
    };
    sortRec(rootNode);
    return rootNode;
  }

  const treeEl = h('div.ftree');
  function renderFilesPane() {
    clear(filesPane);
    filesPane.append(
      h('div.files-head',
        h('span.files-title', 'Archivos'),
        h('div.files-tools',
          iconButton('filePlus', 'Nuevo archivo', () => newFile(targetDir())),
          iconButton('folderPlus', 'Nueva carpeta', () => newDir(targetDir())),
          iconButton('upload', 'Subir archivos', () => upload(targetDir(), 'files')),
          iconButton('uploadFolder', 'Subir carpeta completa', () => upload(targetDir(), 'folder')),
        ),
      ),
      treeEl,
      h('div.files-foot',
        h('span', ((n) => `${n} ${n === 1 ? 'archivo' : 'archivos'}`)(st.files.filter((f) => f.type === 'file').length)),
        h('button.linkish', { onclick: () => quickOpen() }, 'Ctrl P para buscar'),
      ),
      outlinePane,
    );
    renderTree();
    renderOutline();
  }

  // ------------------------------------------------------------ esquema (outline)
  //
  // Debajo del árbol, como en Overleaf: partes, capítulos, secciones y subsecciones (y los
  // frames de beamer) del archivo abierto. Clic para ir; se resalta la sección del cursor.
  // El borde superior se arrastra para cambiar la altura y el título lo pliega.

  const outline = { items: [], open: localStorage.getItem('folio.outlineOpen') !== '0', height: +localStorage.getItem('folio.outlineHeight') || 200, follow: 'cursor', hold: 0 };
  const outlineList = h('div.outline-list');
  const outlineGrip = h('div.outline-grip', { title: 'Arrastra para cambiar la altura' });
  const outlineHead = h('button.outline-head', { onclick: () => { outline.open = !outline.open; localStorage.setItem('folio.outlineOpen', outline.open ? '1' : '0'); applyOutlineSize(); } });
  const outlinePane = h('div.outline', outlineGrip, outlineHead, outlineList);
  function applyOutlineSize() {
    outlinePane.classList.toggle('closed', !outline.open);
    outlinePane.style.height = outline.open ? outline.height + 'px' : '';
    clear(outlineHead).append(icon(outline.open ? 'chevronDown' : 'chevronRight', { size: 12, cls: 'twist' }), h('span', 'Esquema'),
      ...(outline.items.length ? [h('span.outline-count', String(outline.items.length))] : []));
  }
  outlineGrip.addEventListener('pointerdown', (e) => {
    if (!outline.open) return;
    e.preventDefault();
    outlineGrip.setPointerCapture(e.pointerId);
    const y0 = e.clientY, h0 = outline.height;
    const max = () => filesPane.clientHeight - 140;
    let raf = 0;
    const move = (ev) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { outline.height = Math.max(90, Math.min(max(), h0 - (ev.clientY - y0))); outlinePane.style.height = outline.height + 'px'; });
    };
    const up = () => {
      outlineGrip.removeEventListener('pointermove', move);
      localStorage.setItem('folio.outlineHeight', String(Math.round(outline.height)));
      document.body.classList.remove('row-resizing');
    };
    document.body.classList.add('row-resizing');
    outlineGrip.addEventListener('pointermove', move);
    outlineGrip.addEventListener('pointerup', up, { once: true });
  });

  const SECTION_LEVEL = { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5, frame: 5 };
  /** Lee el argumento entre llaves que empieza en `i` (con llaves anidadas). */
  function braced(text, i) {
    if (text[i] !== '{') return null;
    let depth = 0;
    for (let j = i; j < text.length; j++) {
      if (text[j] === '\\') { j++; continue; }
      if (text[j] === '{') depth++;
      else if (text[j] === '}' && --depth === 0) return text.slice(i + 1, j);
    }
    return null;
  }
  function cleanTitle(t) {
    return t.replace(/\\(?:label|index|footnote)\{[^}]*\}/g, '')
      .replace(/\\[a-zA-Z]+\*?\s*\{([^{}]*)\}/g, '$1')
      .replace(/\\\\|~/g, ' ').replace(/\\[a-zA-Z]+\*?/g, '').replace(/[{}]/g, '')
      .replace(/\s+/g, ' ').trim() || '(sin título)';
  }
  function parseOutline(text) {
    const items = [];
    const lines = text.split(/\r?\n/);
    const re = /\\(part|chapter|section|subsection|subsubsection|paragraph)(\*?)\s*(?:\[[^\]]*\])?\s*(?=\{)|\\begin\s*\{frame\}\s*(?:<[^>]*>)?\s*(?:\[[^\]]*\])?\s*(?=\{)|\\frametitle\s*(?=\{)/g;
    let lastFrame = -1;
    for (let n = 0; n < lines.length; n++) {
      const line = lines[n].replace(/(^|[^\\])%.*$/, '$1');
      if (!line.includes('\\')) continue;
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(line))) {
        // el título puede seguir en las líneas siguientes
        const rest = line.slice(re.lastIndex) + '\n' + lines.slice(n + 1, n + 4).join('\n');
        const arg = braced(rest, 0);
        if (arg == null) continue;
        const kind = m[1] || 'frame';
        // \begin{frame}{T} seguido de \frametitle{T}: quedarse con uno
        const isFrametitle = m[0].startsWith('\\frametitle');
        if (isFrametitle && lastFrame >= 0 && n - lastFrame <= 2) continue;
        if (kind === 'frame' && !isFrametitle) lastFrame = n;
        items.push({ kind, level: SECTION_LEVEL[kind], title: cleanTitle(arg), line: n + 1, star: m[2] === '*' });
      }
    }
    return items;
  }
  function renderOutline() {
    const tab = st.tabs.find((t) => t.path === st.active);
    const isTex = tab && /\.(tex|ltx)$/i.test(tab.path);
    const text = isTex ? texOf(tab.path) : null;
    outline.items = text ? parseOutline(text) : [];
    applyOutlineSize();
    clear(outlineList);
    if (!isTex) { outlineList.append(h('div.outline-empty', 'Abre un archivo .tex para ver sus secciones.')); return; }
    if (!outline.items.length) { outlineList.append(h('div.outline-empty', 'Este archivo no tiene secciones.')); return; }
    // sangría por el rango entre los niveles que aparecen (\part + \section no deja un hueco)
    const levels = [...new Set(outline.items.map((x) => x.level))].sort((a, b) => a - b);
    for (const it of outline.items) {
      outlineList.append(h(`button.outline-item.lv${Math.min(4, levels.indexOf(it.level))}${it.kind === 'frame' ? '.frame' : ''}`, {
        title: `${it.title} · línea ${it.line}`,
        onclick: () => { if (st.active !== tab.path) return; outline.hold = Date.now() + 700; outline.follow = 'cursor'; editor.goTo(it.line, 0, 'start'); outlineCursorSoon(); },
      }, h('span', it.title)));
    }
    outlineCursor();
  }
  function outlineCursor() {
    if (editor.path !== st.active) return;
    if (!outline.items.length) return;
    // la sección activa sigue al cursor o, si estás desplazándote, a lo que ves arriba en el editor
    const line = outline.follow === 'scroll' ? editor.topLine() : editor.cursor().line;
    let cur = -1;
    outline.items.forEach((it, i) => { if (it.line <= line) cur = i; });
    if (outline.open) {
      [...outlineList.children].forEach((el, i) => el.classList.toggle('cur', i === cur));
      const el = outlineList.children[cur];
      if (el && (el.offsetTop < outlineList.scrollTop || el.offsetTop > outlineList.scrollTop + outlineList.clientHeight - 26)) el.scrollIntoView({ block: 'nearest' });
    }
  }
  let outlineRaf = 0;
  function outlineCursorSoon() { cancelAnimationFrame(outlineRaf); outlineRaf = requestAnimationFrame(outlineCursor); }
  const outlineSoon = debounce(() => renderOutline(), 350);

  function targetDir() {
    const sel = st.selectedPath;
    if (!sel) return '';
    const f = st.files.find((x) => x.path === sel);
    return f?.type === 'dir' ? sel : dirname(sel);
  }

  // Selección como en el Explorador de Windows: clic = uno, Ctrl+clic = sumar o quitar,
  // Mayús+clic = rango, Ctrl+A = todo; arrastrar, descargar o eliminar actúan sobre toda la selección.
  const selSet = () => (st.sel.has(st.selectedPath) ? st.sel : new Set(st.selectedPath ? [st.selectedPath] : []));
  function pickOnly(path) { st.sel = new Set([path]); st.selectedPath = path; st.anchor = path; }
  function pickToggle(path) {
    const cur = new Set(selSet());
    if (cur.has(path)) cur.delete(path); else cur.add(path);
    st.sel = cur;
    st.selectedPath = cur.has(path) ? path : [...cur].pop() || null;
    st.anchor = path;
  }
  function pickRange(to) {
    const from = st.visible.includes(st.anchor) ? st.anchor : st.selectedPath;
    const a = st.visible.indexOf(from), b = st.visible.indexOf(to);
    if (a < 0 || b < 0) { pickOnly(to); return; }
    st.sel = new Set(st.visible.slice(Math.min(a, b), Math.max(a, b) + 1));
    st.selectedPath = to;
  }
  /** Quita de una lista las rutas que ya van dentro de una carpeta de la misma lista. */
  const topPaths = (paths) => paths.filter((p) => !paths.some((q) => q !== p && p.startsWith(q + '/')));

  function renderTree() {
    clear(treeEl);
    const tree = buildTree();
    const main = st.project?.mainFile;
    const picked = selSet();
    st.visible = [];
    const draw = (node, depth) => {
      for (const n of node.children) {
        const isDir = n.type === 'dir';
        const open = st.expanded.has(n.path);
        const tab = st.tabs.find((t) => t.path === n.path);
        st.visible.push(n.path);
        const row = h(`div.frow${picked.has(n.path) ? '.sel' : ''}${st.active === n.path ? '.active' : ''}${n.path === main ? '.main' : ''}${st.fresh?.has(n.path) || [...(st.fresh || [])].some((t) => n.path.startsWith(t + '/')) ? '.fresh' : ''}`, {
          style: { paddingLeft: 10 + depth * 14 + 'px' },
          title: n.path + (n.size != null ? ` · ${formatSize(n.size)}` : ''),
          onclick: (e) => {
            if (e.shiftKey) { pickRange(n.path); renderTree(); return; }
            if (e.ctrlKey || e.metaKey) { pickToggle(n.path); renderTree(); return; }
            pickOnly(n.path);
            if (isDir) { if (open) st.expanded.delete(n.path); else st.expanded.add(n.path); saveExpanded(); renderTree(); }
            else openFile(n.path);
          },
          oncontextmenu: (e) => {
            e.preventDefault();
            if (!selSet().has(n.path)) pickOnly(n.path);
            renderTree();
            const set = selSet();
            if (set.size > 1) multiMenu([...set], { x: e.clientX, y: e.clientY });
            else fileMenu(n, { x: e.clientX, y: e.clientY });
          },
        },
          isDir ? icon(open ? 'chevronDown' : 'chevronRight', { size: 12, cls: 'twist' }) : h('span.twist-space'),
          icon(isDir ? (open ? 'folderOpen' : 'folder') : fileIcon(n.name), { cls: isDir ? 'ic-dir' : 'ic-' + fileKind(n.name) }),
          h('span.frow-name', n.name),
          n.path === main ? h('span.frow-badge', 'principal') : null,
          tab?.dirty ? h('span.dirty-dot') : null,
        );
        // mover dentro del árbol (uno o toda la selección) / subir desde el Explorador
        row.draggable = true;
        row.addEventListener('dragstart', (e) => {
          const set = selSet();
          const paths = set.has(n.path) && set.size > 1 ? topPaths([...set]) : [n.path];
          if (!set.has(n.path)) pickOnly(n.path); // sin redibujar: volver a pintar la fila cancelaría el arrastre
          e.dataTransfer.setData('application/x-folio-file', paths[0]);
          e.dataTransfer.setData('application/x-folio-files', JSON.stringify(paths));
          e.dataTransfer.effectAllowed = 'move';
          if (paths.length > 1) {
            const ghost = h('div.drag-ghost', `${paths.length} elementos`);
            document.body.append(ghost);
            e.dataTransfer.setDragImage(ghost, 12, 12);
            setTimeout(() => ghost.remove(), 0);
          }
        });
        fileDropTarget(row, isDir ? n.path : dirname(n.path));
        treeEl.append(row);
        if (isDir && open) draw(n, depth + 1);
      }
    };
    draw(tree, 0);
    paintSelection();
  }

  /**
   * Pinta la selección sobre las filas que ya existen. Las filas seleccionadas seguidas forman un solo
   * bloque (sin bordes redondeados entre ellas), como en el Explorador de Windows.
   */
  function paintSelection() {
    const picked = selSet();
    const rows = treeEl.children;
    for (let i = 0; i < rows.length; i++) {
      const on = picked.has(st.visible[i]);
      rows[i].classList.toggle('sel', on);
      rows[i].classList.toggle('sel-up', on && i > 0 && picked.has(st.visible[i - 1]));
      rows[i].classList.toggle('sel-down', on && i < rows.length - 1 && picked.has(st.visible[i + 1]));
    }
  }
  function clearSelection() {
    if (!selSet().size) return;
    st.sel = new Set(); st.selectedPath = null; st.anchor = null;
    paintSelection();
  }

  // Seleccionar arrastrando un rectángulo desde un espacio vacío (o desde la parte vacía de una fila),
  // como en el Explorador. Con Ctrl se suma a lo ya seleccionado. Un clic en el vacío quita la selección.
  const nameWidthEnd = (row) => {
    const name = row.querySelector('.frow-name');
    if (!name) return row.getBoundingClientRect().right;
    const range = document.createRange();
    range.selectNodeContents(name);
    return range.getBoundingClientRect().right;
  };
  treeEl.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const row = e.target.closest('.frow');
    // sobre el icono o el nombre: clic normal o arrastrar el elemento
    if (row && (e.target.closest('.frow-badge') || e.clientX <= nameWidthEnd(row) + 8)) return;
    if (!row && e.target !== treeEl) return;
    treeEl.focus();
    if (row) row.draggable = false; // desde la parte vacía de una fila se dibuja el rectángulo, no se arrastra el archivo
    const box = treeEl.getBoundingClientRect();
    const x0 = e.clientX, y0 = e.clientY, scroll0 = treeEl.scrollTop;
    const base = e.ctrlKey || e.metaKey ? new Set(selSet()) : new Set();
    let band = null, lastX = x0, lastY = y0, raf = 0, auto = 0;
    const update = () => {
      raf = 0;
      // el rectángulo se mide en coordenadas del contenido, para que siga bien aunque el árbol se desplace
      const top = Math.min(y0 + (scroll0 - treeEl.scrollTop), lastY), bottom = Math.max(y0 + (scroll0 - treeEl.scrollTop), lastY);
      const left = Math.max(box.left, Math.min(x0, lastX)), right = Math.min(box.right - 12, Math.max(x0, lastX));
      Object.assign(band.style, { left: left + 'px', top: Math.max(box.top, top) + 'px', width: Math.max(0, right - left) + 'px', height: Math.max(0, Math.min(box.bottom, bottom) - Math.max(box.top, top)) + 'px' });
      const hit = new Set(base);
      const rows = treeEl.children;
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i].getBoundingClientRect();
        if (r.bottom > top && r.top < bottom) hit.add(st.visible[i]);
      }
      const prevKey = [...selSet()].join('\n');
      st.sel = hit;
      const inBand = st.visible.filter((p) => hit.has(p) && !base.has(p));
      st.selectedPath = inBand.length ? inBand[inBand.length - 1] : [...hit].pop() || null;
      st.anchor = inBand[0] || st.anchor;
      if ([...hit].join('\n') !== prevKey) paintSelection();
    };
    const move = (ev) => {
      lastX = ev.clientX; lastY = ev.clientY;
      if (!band) {
        if (Math.abs(lastX - x0) < 4 && Math.abs(lastY - y0) < 4) return;
        band = h('div.band');
        document.body.append(band);
        // al acercarse al borde de arriba o de abajo, el árbol se desplaza solo
        auto = setInterval(() => {
          if (lastY < box.top + 24) treeEl.scrollTop -= 14; else if (lastY > box.bottom - 24) treeEl.scrollTop += 14; else return;
          if (!raf) raf = requestAnimationFrame(update);
        }, 30);
      }
      if (!raf) raf = requestAnimationFrame(update);
    };
    const up = () => {
      document.removeEventListener('mousemove', move, true);
      document.removeEventListener('mouseup', up, true);
      clearInterval(auto); cancelAnimationFrame(raf);
      if (row) row.draggable = true;
      if (band) {
        band.remove();
        // lo que sigue al arrastrar es un clic suelto sobre la fila de abajo: se descarta
        const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
        treeEl.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => treeEl.removeEventListener('click', swallow, true), 0);
      } else if (!row && !(e.ctrlKey || e.metaKey)) clearSelection(); // clic en el vacío
    };
    document.addEventListener('mousemove', move, true);
    document.addEventListener('mouseup', up, true);
  });
  // hacer clic en el editor o en el PDF también suelta una selección múltiple
  const dropMultiSelection = (e) => { if (st.sel.size > 1 && selSet().size > 1 && !e.target.closest('.menu, .overlay')) clearSelection(); };
  centerPane.addEventListener('mousedown', dropMultiSelection, true);
  pdfPane.addEventListener('mousedown', dropMultiSelection, true);

  fileDropTarget(treeEl, ''); // una sola vez: soltar en el espacio vacío = en la raíz del proyecto

  // Teclado del árbol (cuando tiene el foco): flechas, Mayús+flechas, Ctrl+A, Supr, F2, Enter, Esc.
  treeEl.tabIndex = 0;
  treeEl.addEventListener('keydown', (e) => {
    if (e.target !== treeEl) return;
    const k = e.key;
    const cur = st.visible.indexOf(st.selectedPath);
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault();
      const next = st.visible[Math.max(0, Math.min(st.visible.length - 1, (cur < 0 ? -1 : cur) + (k === 'ArrowDown' ? 1 : -1)))];
      if (!next) return;
      if (e.shiftKey) pickRange(next); else pickOnly(next);
      renderTree();
      [...treeEl.children][st.visible.indexOf(next)]?.scrollIntoView({ block: 'nearest' });
    } else if (e.ctrlKey && k.toLowerCase() === 'a') {
      e.preventDefault();
      st.sel = new Set(st.visible); st.selectedPath = st.visible[st.visible.length - 1] || null; renderTree();
    } else if (k === 'Delete') {
      e.preventDefault();
      const set = [...selSet()];
      if (set.length) deletePaths(set);
    } else if (k === 'F2') {
      const n = st.files.find((f) => f.path === st.selectedPath);
      if (n && selSet().size === 1) { e.preventDefault(); renameDialog({ ...n, name: basename(n.path) }); }
    } else if (k === 'Enter') {
      const n = st.files.find((f) => f.path === st.selectedPath);
      if (!n || selSet().size !== 1) return;
      e.preventDefault();
      if (n.type === 'dir') { if (st.expanded.has(n.path)) st.expanded.delete(n.path); else st.expanded.add(n.path); saveExpanded(); renderTree(); } else openFile(n.path);
    } else if (k === 'Escape') {
      if (selSet().size > 1) { pickOnly(st.selectedPath); renderTree(); }
    }
  });
  const saveExpanded = () => localStorage.setItem(lsKey('expanded'), JSON.stringify([...st.expanded]));

  // El marco blanco de "suelta aquí" está en un solo elemento a la vez. Se quita siempre al soltar,
  // al cancelar el arrastre, al salir del árbol o de la ventana, para que nunca se quede pegado.
  let dropMark = null;
  function markDrop(el) {
    if (dropMark === el) return;
    dropMark?.classList.remove('drop-over');
    dropMark = el;
    el?.classList.add('drop-over');
  }
  const dragWatch = (e) => {
    if (e.type === 'dragover') { if (dropMark && !treeEl.contains(e.target)) markDrop(null); }
    else if (e.type === 'dragleave') { if (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= innerWidth || e.clientY >= innerHeight) markDrop(null); }
    else markDrop(null); // drop | dragend
  };
  const DRAG_EVENTS = ['dragover', 'dragleave', 'drop', 'dragend'];
  for (const t of DRAG_EVENTS) document.addEventListener(t, dragWatch, true);

  function fileDropTarget(el, destDir) {
    el.addEventListener('dragover', (e) => {
      const types = [...e.dataTransfer.types];
      if (!types.includes('application/x-folio-file') && !types.includes('Files')) return;
      e.preventDefault(); e.stopPropagation();
      markDrop(el);
    });
    el.addEventListener('drop', async (e) => {
      e.preventDefault(); e.stopPropagation();
      markDrop(null);
      const from = e.dataTransfer.getData('application/x-folio-file');
      if (from) {
        let paths = [from];
        try { paths = JSON.parse(e.dataTransfer.getData('application/x-folio-files')) || paths; } catch { /* una sola ruta */ }
        movePaths(paths, destDir);
      } else if (e.dataTransfer.files.length) {
        const paths = [...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean);
        runUpload(destDir, paths);
      }
    });
  }

  function fileMenu(n, at) {
    const isDir = n.type === 'dir';
    const dir = isDir ? n.path : dirname(n.path);
    menu([
      !isDir ? { label: 'Abrir', icon: 'fileText', run: () => openFile(n.path) } : null,
      !isDir && ext(n.path) === 'tex' && n.path !== st.project.mainFile ? { label: 'Usar como archivo principal', icon: 'pin', run: () => setMain(n.path) } : null,
      { label: 'Renombrar…', icon: 'edit', run: () => renameDialog(n) },
      { label: 'Mover a…', icon: 'move', run: () => moveDialog([n.path]) },
      { label: 'Descargar', icon: 'download', hint: 'a Descargas', run: () => downloadPaths([n.path]) },
      'sep',
      { label: 'Nuevo archivo aquí…', icon: 'filePlus', run: () => newFile(dir) },
      { label: 'Nueva carpeta aquí…', icon: 'folderPlus', run: () => newDir(dir) },
      { label: 'Subir archivos aquí…', icon: 'upload', run: () => upload(dir, 'files') },
      'sep',
      !isDir ? { label: 'Abrir con la app predeterminada', icon: 'external', run: () => api.call('project:openExternal', projectId, n.path) } : null,
      { label: 'Mostrar en el Explorador', icon: 'external', run: () => api.call('project:reveal', projectId, n.path) },
      'sep',
      { label: 'Eliminar…', icon: 'trash', danger: true, hint: 'Supr', run: () => deletePaths([n.path]) },
    ], at);
  }

  /** Menú cuando hay varios elementos seleccionados. */
  function multiMenu(paths, at) {
    const count = paths.length;
    menu([
      { heading: `${count} elementos seleccionados` },
      { label: `Descargar (${count})`, icon: 'download', hint: 'a Descargas', run: () => downloadPaths(paths) },
      { label: 'Mover a…', icon: 'move', run: () => moveDialog(paths) },
      'sep',
      { label: 'Eliminar…', icon: 'trash', danger: true, hint: 'Supr', run: () => deletePaths(paths) },
    ], at);
  }

  async function refreshFiles() {
    try {
      st.files = await api.call('project:files', projectId);
      renderFilesPane();
      syncMain();
    } catch (e) { errorToast(e); }
  }

  /**
   * Si el archivo principal ya no existe (se borró o se renombró fuera de la app), el proyecto
   * pasa automáticamente a usar otro .tex (main.tex, o el primero de la raíz) en vez de quedarse sin principal.
   */
  async function syncMain() {
    const prev = st.project?.mainFile;
    if (!prev || st.fixingMain || st.files.some((f) => f.type === 'file' && f.path === prev)) return;
    st.fixingMain = true;
    try {
      const next = await api.call('project:ensureMain', projectId);
      st.project.mainFile = next;
      st.project.meta = { ...st.project.meta, mainFile: next };
      renderTop(); renderTree();
      toast(next ? `“${next}” es ahora el archivo principal` : 'El proyecto ya no tiene archivos .tex');
      if (st.target === prev || !st.target) await switchTarget(targetFor(st.active));
    } catch { /* se reintenta en el próximo cambio */ }
    st.fixingMain = false;
  }

  /** Descarga a la carpeta Descargas con la fecha de hoy: un archivo suelto o un .zip si son varios o una carpeta. */
  async function downloadPaths(paths) {
    try {
      await saveAll();
      const r = await api.call('project:download', projectId, topPaths(paths));
      const file = r.paths[0];
      toast(`Descargado: ${basename(file)}`, { action: { label: 'Mostrar', run: () => api.call('app:showFile', file).catch(errorToast) } });
    } catch (e) { errorToast(e); }
  }

  async function newFile(dir) {
    const name = await prompt({ title: 'Nuevo archivo', label: dir ? `En ${dir}/` : 'En la raíz del proyecto', placeholder: 'seccion.tex', value: '.tex', okText: 'Crear', hint: 'Puedes crear .tex, .bib, .sty, .md, .txt…' });
    if (!name) return;
    const path = (dir ? dir + '/' : '') + name;
    try {
      await api.call('project:createFile', projectId, path, '');
      if (dir) st.expanded.add(dir);
      await refreshFiles();
      openFile(path);
    } catch (e) { errorToast(e); }
  }
  async function newDir(dir) {
    const name = await prompt({ title: 'Nueva carpeta', label: dir ? `En ${dir}/` : 'En la raíz del proyecto', placeholder: 'figuras', okText: 'Crear' });
    if (!name) return;
    const path = (dir ? dir + '/' : '') + name;
    try { await api.call('project:createDir', projectId, path); st.expanded.add(path); if (dir) st.expanded.add(dir); saveExpanded(); await refreshFiles(); } catch (e) { errorToast(e); }
  }
  async function upload(dir, kind) {
    const paths = await api.call('project:pickUpload', projectId, kind).catch(() => []);
    if (paths.length) runUpload(dir, paths);
  }

  /**
   * Sube archivos o carpetas. Si algo ya existe, pregunta; pocos archivos = aviso breve,
   * muchos o carpetas = panel con barra de avance, y al final se resalta lo nuevo en el árbol.
   */
  async function runUpload(dir, paths) {
    if (st.uploading) { toast('Ya hay una subida en curso'); return; }
    try {
      const plan = await api.call('project:uploadPlan', projectId, dir, paths);
      if (!plan.total) { toast('No hay archivos para subir'); return; }
      let policy = 'rename';
      if (plan.existingCount) {
        const one = plan.existingCount === 1;
        const shown = plan.existing.slice(0, 6);
        const choice = await modal({
          title: one ? `“${shown[0]}” ya existe` : `${plan.existingCount} archivos ya existen`,
          width: 480,
          body: [
            h('p.modal-text', one ? 'Ya hay un archivo con ese nombre en esta carpeta. ¿Qué hacemos?' : 'Estos nombres ya están en la carpeta de destino. ¿Qué hacemos?'),
            one ? null : h('ul.dup-list', shown.map((n) => h('li', n)), plan.existingCount > shown.length ? h('li.more', `y ${plan.existingCount - shown.length} más`) : null),
            h('p.field-hint', 'Conservar ambos guarda lo nuevo como “nombre (1)”, “nombre (2)”… y no toca lo que ya tienes.'),
          ],
          actions: [
            { label: 'Cancelar', value: 'cancel' },
            { label: one ? 'Reemplazar' : 'Reemplazar todos', value: 'overwrite', danger: true },
            { label: 'Conservar ambos', value: 'rename', primary: true },
          ],
        });
        if (!choice || choice === 'cancel') return;
        policy = choice;
      }
      st.uploading = true;
      const big = plan.total > 3 || plan.folders > 0;
      let panel = null, bar = null, label = null, off = null;
      if (big) {
        label = h('span', 'Preparando…');
        bar = h('div.progress-bar', h('i'));
        panel = h('div.progress-toast.upload-toast', h('div.progress-text', label), bar);
        document.body.append(panel);
        off = api.on('upload:progress', (p) => {
          if (p.id !== projectId) return;
          label.textContent = `Subiendo ${p.done} de ${p.total}${p.name ? ' · ' + p.name : ''}`;
          bar.firstChild.style.width = (p.done / p.total) * 100 + '%';
        });
      }
      let tops;
      try { tops = await api.call('project:upload', projectId, dir, paths, policy); }
      finally { st.uploading = false; off?.(); if (panel) { panel.classList.add('leaving'); setTimeout(() => panel.remove(), 220); } }
      if (dir) st.expanded.add(dir);
      st.fresh = new Set(tops);
      await refreshFiles();
      for (const t of tops) if (st.files.some((f) => f.type === 'dir' && f.path === t)) st.expanded.add(t);
      renderTree();
      setTimeout(() => { st.fresh = null; renderTree(); }, 2000);
      const name = tops.length === 1 ? tops[0].split('/').pop() : null;
      toast(plan.total === 1 ? `“${name}” subido` : `${plan.total} archivos subidos${name ? ' a “' + name + '”' : ''}`);
      collectProjectData();
    } catch (e) { st.uploading = false; errorToast(e); }
  }
  async function renameDialog(n) {
    const name = await prompt({ title: 'Renombrar', value: n.name, okText: 'Renombrar', selectBase: n.type !== 'dir' });
    if (!name || name === n.name) return;
    renamePath(n.path, (dirname(n.path) ? dirname(n.path) + '/' : '') + name);
  }
  /** Elige la carpeta de destino para mover uno o varios elementos. */
  async function moveDialog(paths) {
    const tops = topPaths(paths);
    const inside = (f) => tops.some((p) => f.path === p || f.path.startsWith(p + '/'));
    const dirs = ['', ...st.files.filter((f) => f.type === 'dir' && !inside(f)).map((f) => f.path)];
    const first = dirname(tops[0]);
    const sel = h('select.select', dirs.map((d) => h('option', { value: d, selected: d === first }, d || '(raíz del proyecto)')));
    const title = tops.length === 1 ? `Mover “${basename(tops[0])}”` : `Mover ${tops.length} elementos`;
    const dest = await modal({ title, body: [h('label.field-label', 'Carpeta de destino'), sel], actions: [{ label: 'Cancelar' }, { label: 'Mover', primary: true, getValue: () => sel.value }] });
    if (dest === null || dest === undefined) return;
    movePaths(tops, dest);
  }
  /** Mueve varios elementos a una carpeta (los que ya están ahí o irían dentro de sí mismos se saltan). */
  function movePaths(paths, destDir) {
    const pairs = topPaths(paths)
      .filter((from) => destDir !== from && !destDir.startsWith(from + '/'))
      .map((from) => [from, (destDir ? destDir + '/' : '') + basename(from)])
      .filter(([from, to]) => from !== to);
    if (destDir) st.expanded.add(destDir);
    return renameMany(pairs);
  }
  const renamePath = (from, to) => renameMany([[from, to]]);
  async function renameMany(pairs) {
    if (!pairs.length) return;
    await saveAll();
    const done = [], failed = [];
    for (const [from, to] of pairs) {
      try { await api.call('project:rename', projectId, from, to); done.push([from, to]); }
      catch (e) { failed.push(`${basename(from)}: ${e.message}`); }
    }
    const moved = (p) => { for (const [from, to] of done) if (p === from || p.startsWith(from + '/')) return to + p.slice(from.length); return p; };
    for (const t of st.tabs) {
      const np = moved(t.path);
      if (np === t.path) continue;
      editor.rename(t.path, np);
      if (st.active === t.path) st.active = np;
      t.path = np;
    }
    if (st.project.mainFile) st.project.mainFile = moved(st.project.mainFile);
    if (done.length) {
      st.sel = new Set(done.map(([, to]) => to));
      st.selectedPath = done[done.length - 1][1];
      st.anchor = st.selectedPath;
      saveExpanded();
    }
    await refreshFiles();
    renderTabs(); persistTabs();
    if (failed.length) errorToast(new Error(failed.slice(0, 3).join(' · ') + (failed.length > 3 ? ` (y ${failed.length - 3} más)` : '')));
  }
  async function deletePaths(paths) {
    const tops = topPaths(paths);
    if (!tops.length) return;
    const one = tops.length === 1 ? st.files.find((f) => f.path === tops[0]) : null;
    const ok = await confirm(one
      ? { title: `¿Eliminar “${basename(one.path)}”?`, message: one.type === 'dir' ? 'La carpeta y todo su contenido van a la Papelera de reciclaje.' : 'El archivo va a la Papelera de reciclaje.', okText: 'Eliminar', danger: true }
      : { title: `¿Eliminar ${tops.length} elementos?`, message: 'Los archivos y carpetas seleccionados (con todo su contenido) van a la Papelera de reciclaje.', okText: 'Eliminar', danger: true });
    if (!ok) return;
    const failed = [];
    for (const p of tops) {
      try {
        await api.call('project:delete', projectId, p);
        for (const t of [...st.tabs]) if (t.path === p || t.path.startsWith(p + '/')) await closeTab(t.path, true);
      } catch (e) { failed.push(`${basename(p)}: ${e.message}`); }
    }
    st.sel = new Set(); st.selectedPath = null; st.anchor = null;
    await refreshFiles(); // si se borró el archivo principal, aquí pasa solo a ser otro .tex
    renderTree();
    if (failed.length) errorToast(new Error(failed.slice(0, 3).join(' · ')));
  }

  // ------------------------------------------------------------ pestañas y apertura de archivos

  async function openFile(path, { background = false, line } = {}) {
    let tab = st.tabs.find((t) => t.path === path);
    if (!tab) {
      tab = { path, kind: kindOf(path), dirty: false, savedText: null };
      if (tab.kind === 'text') {
        try { tab.savedText = await api.call('project:read', projectId, path); } catch (e) { errorToast(e); return; }
      }
      st.tabs.push(tab);
    }
    if (background) { renderTabs(); return; }
    st.active = path;
    st.selectedPath = path;
    for (const part of dirname(path).split('/').reduce((acc, p) => [...acc, acc.length ? acc[acc.length - 1] + '/' + p : p], []).filter(Boolean)) st.expanded.add(part);
    showActive();
    if (line && tab.kind === 'text') editor.goTo(line);
    renderTabs(); renderTree(); persistTabs();
  }

  function showActive() {
    mathPreview.hide();
    const tab = st.tabs.find((t) => t.path === st.active);
    editorHost.hidden = !(tab && tab.kind === 'text');
    fmtBar.hidden = !(tab && tab.kind === 'text' && /\.(tex|ltx|sty|cls)$/i.test(tab.path));
    viewerHost.hidden = !(tab && tab.kind !== 'text');
    centerEmpty.hidden = !!tab;
    if (!tab || tab.kind !== 'text') renderOutline();
    if (!tab) { editor.detach(); clear(centerEmpty).append(h('div.center-empty-inner', h('p', 'Abre un archivo del panel izquierdo'), h('p.muted', 'Ctrl P busca archivos por nombre'))); return; }
    if (tab.kind === 'text') { editor.open(tab.path, tab.savedText); renderOutline(); if (st.project) switchTarget(targetFor(tab.path)); return; }
    editor.detach();
    clear(viewerHost);
    fileViewer?.reset(); fileViewer = null;
    const url = `folio://project/${projectId}/${tab.path.split('/').map(encodeURIComponent).join('/')}`;
    const f = st.files.find((x) => x.path === tab.path);
    if (tab.kind === 'image') {
      viewerHost.append(h('div.image-view', h('img', { src: url + `?v=${f?.mtime || 0}`, alt: tab.path, draggable: false }), h('div.image-meta', `${basename(tab.path)} · ${formatSize(f?.size || 0)}`)));
    } else if (tab.kind === 'pdf') {
      fileViewer = createPdfView({});
      viewerHost.append(h('div.file-pdf', fileViewer.el));
      fileViewer.load(url + `?v=${f?.mtime || 0}`, { keepPosition: false });
    } else if (tab.kind === 'chat') {
      renderConversation(tab.path);
    } else {
      viewerHost.append(h('div.binary-view',
        icon('file', { size: 28 }),
        h('p.binary-name', basename(tab.path)),
        h('p.muted', `${formatSize(f?.size || 0)} · este tipo de archivo no se puede mostrar aquí`),
        h('button.btn', { onclick: () => api.call('project:openExternal', projectId, tab.path) }, 'Abrir con la app predeterminada')));
    }
  }

  async function renderConversation(path) {
    let data;
    try { data = JSON.parse(await api.call('project:read', projectId, path)); } catch { viewerHost.append(h('div.binary-view', h('p', 'No se pudo leer la conversación'))); return; }
    const items = (data.items || data.messages || []).filter((i) => (i.type || 'message') === 'message');
    const textOf = (c) => (Array.isArray(c) ? c.map((x) => x.text || '').join('\n') : String(c || ''));
    viewerHost.append(h('div.chat-view',
      h('div.chat-head', h('h3', 'Conversación de Prism'), h('p.muted', `${items.length} mensajes · solo lectura`)),
      items.map((m) => h(`div.msg.${m.role === 'user' ? 'me' : 'ai'}`, h('div.msg-role', m.role === 'user' ? 'Tú' : 'Asistente'), h('div.msg-text', miniMarkdown(textOf(m.content))))),
    ));
  }

  /** Markdown mínimo y seguro para las conversaciones: **negrita** y `código`. */
  function miniMarkdown(text) {
    const out = [];
    for (const part of text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g)) {
      if (!part) continue;
      if (part.startsWith('`') && part.endsWith('`') && part.length > 2) out.push(h('code', part.slice(1, -1)));
      else if (part.startsWith('**') && part.endsWith('**') && part.length > 4) out.push(h('strong', part.slice(2, -2)));
      else out.push(part);
    }
    return out;
  }

  function renderTabs() {
    clear(tabsEl);
    for (const t of st.tabs) {
      const el = h(`div.tab${t.path === st.active ? '.on' : ''}`, {
        title: t.path,
        onclick: () => { if (st.active !== t.path) openFile(t.path); },
        onauxclick: (e) => { if (e.button === 1) closeTab(t.path); },
        oncontextmenu: (e) => { e.preventDefault(); menu([
          { label: 'Cerrar', run: () => closeTab(t.path) },
          { label: 'Cerrar las demás', run: () => st.tabs.filter((x) => x.path !== t.path).forEach((x) => closeTab(x.path)) },
          { label: 'Mostrar en el árbol', run: () => { st.selectedPath = t.path; renderTree(); } },
        ], { x: e.clientX, y: e.clientY }); },
      },
        icon(fileIcon(t.path), { size: 13, cls: 'ic-' + fileKind(t.path) }),
        h('span.tab-name', basename(t.path)),
        h('button.tab-x', { title: 'Cerrar (Ctrl W)', onclick: (e) => { e.stopPropagation(); closeTab(t.path); } }, t.dirty ? h('span.dirty-dot') : icon('x', { size: 11 })),
      );
      tabsEl.append(el);
    }
    tabsEl.querySelector('.tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  async function closeTab(path, force = false) {
    const i = st.tabs.findIndex((t) => t.path === path);
    if (i < 0) return;
    const t = st.tabs[i];
    if (t.dirty && !force) await saveTab(t);
    st.tabs.splice(i, 1);
    editor.forget(path);
    if (st.active === path) {
      const next = st.tabs[i] || st.tabs[i - 1];
      st.active = next?.path || null;
      showActive();
    }
    renderTabs(); renderTree(); persistTabs();
  }

  const persistTabs = debounce(() => localStorage.setItem(lsKey('tabs'), JSON.stringify({ tabs: st.tabs.map((t) => t.path), active: st.active })), 300);

  // ------------------------------------------------------------ guardar

  const autosave = debounce(() => saveAll(), 700);
  const autoCompile = debounce(() => { if (app.state.settings.autoCompile) compile(); }, 2200);

  function onEdit() {
    mathPreview.refresh();
    const t = st.tabs.find((x) => x.path === editor.path);
    if (!t) return;
    st.edits++;
    if (!t.dirty) { t.dirty = true; renderTabs(); renderTree(); renderTop(); }
    outlineSoon();
    autosave();
    autoCompile();
  }

  async function saveTab(t) {
    const text = editor.textOf(t.path);
    if (text == null || text === t.savedText) { t.dirty = false; return; }
    st.saving++;
    try {
      await api.call('project:write', projectId, t.path, text);
      t.savedText = text;
      t.dirty = editor.textOf(t.path) !== text;
    } catch (e) { errorToast(e); }
    st.saving--;
  }

  async function saveAll() {
    autosave.cancel();
    const dirty = st.tabs.filter((t) => t.dirty);
    if (!dirty.length) return;
    await Promise.all(dirty.map(saveTab));
    renderTabs(); renderTree(); renderTop();
    collectProjectDataSoon();
  }

  // ------------------------------------------------------------ compilar

  /** Guarda y compila. Si se pide mientras ya compila y hubo cambios, repite al terminar. */
  async function compile() {
    if (st.disposed) return;
    if (st.compiling) {
      if (st.edits !== st.compiledEdits || targetFor(st.active) !== st.target) st.again = true;
      return;
    }
    const target = targetFor(st.active);
    if (!target) { toast('Este proyecto no tiene archivo .tex principal', { kind: 'error' }); return; }
    st.compiling = true;
    st.compiledEdits = st.edits;
    await saveAll();
    if (target !== st.target) await switchTarget(target);
    st.rawOutput = '';
    renderTop();
    renderPdfState();
    let r;
    try { r = await api.call('compile:run', projectId, { mainFile: target }); }
    catch (e) { r = { ok: false, status: 'failure', message: e.message, errors: [{ level: 'error', message: e.message }], warnings: [], typesetting: [] }; }
    st.compiling = false;
    st.compileStatus = null;
    if (st.disposed) return;
    st.results.set(target, r);
    const again = st.again && r.status !== 'cancelled';
    st.again = false;
    if (again) queueMicrotask(compile);
    if (st.target !== target) { renderTop(); renderPdfState(); return; }
    st.result = r;
    if (r.installed?.length) toast(`Se instalaron paquetes que faltaban: ${r.installed.join(', ')}`);
    if (r.pdfUrl) {
      await pdfView.load(r.pdfUrl, { keepPosition: true });
      if (target === st.project.mainFile) updateThumbnail(r.pdfUrl);
    }
    if (r.status === 'notex' || r.status === 'nomain') toast(r.message, { kind: 'error' });
    if ((r.status === 'failure' || (r.errors?.length && !r.pdfUrl))) toggleLog(true);
    renderTop(); renderPdfState(); renderLog();
  }

  async function updateThumbnail(url) {
    try {
      const data = await renderThumbnail(url, 420);
      await api.call('compile:saveThumb', projectId, data);
      app.thumbUpdated(projectId);
    } catch { /* no es crítico */ }
  }

  const offStatus = api.on('compile:status', ({ id, text }) => { if (id === projectId) { st.compileStatus = text; renderTop(); } });
  const offOutput = api.on('compile:output', ({ id, chunk }) => {
    if (id !== projectId) return;
    st.rawOutput += chunk;
    if (st.showLog && st.logTab === 'raw') { const pre = logEl.querySelector('.raw-log'); if (pre) { pre.textContent = st.rawOutput; pre.scrollTop = pre.scrollHeight; } }
  });

  // ------------------------------------------------------------ PDF y registro

  function renderPdfBar() {
    clear(pdfBar);
    const r = st.result;
    const nErr = r?.errors?.length || 0;
    const nWarn = (r?.warnings?.length || 0);
    pdfBar.append(
      h('div.pdf-bar-left',
        h(`button.tool.log-toggle${st.showLog ? '.on' : ''}`, { onclick: () => toggleLog(), title: 'Registro y errores' },
          icon('log'), h('span', 'Registro'),
          nErr ? h('span.count.bad', String(nErr)) : nWarn ? h('span.count', String(nWarn)) : null),
        h(`button.tool${st.showLog && st.logTab === 'stats' ? '.on' : ''}`, { title: 'Palabras, ecuaciones, figuras, citas…', onclick: () => { if (st.showLog && st.logTab === 'stats') toggleLog(false); else { st.logTab = 'stats'; toggleLog(true); } } },
          icon('chart'), h('span.bar-label', 'Estadísticas')),
        st.target && st.target !== st.project?.mainFile
          ? h('span.target-chip', { title: `Este PDF es de ${st.target}. El archivo principal es ${st.project?.mainFile || '—'}.` }, icon('fileText', { size: 12, cls: 'ic-tex' }), basename(st.target))
          : null,
      ),
      h('div.pdf-bar-right',
        h('button.tool.present-btn', { title: 'Presentar a pantalla completa (F5)', onclick: () => present(), disabled: !pdfView.hasDoc }, icon('present'), h('span.bar-label', 'Presentar')),
        h('span.fmt-sep'),
        st.pdfInfo.pages ? h('span.page-ind', `${st.pdfInfo.page} / ${st.pdfInfo.pages}`) : null,
        iconButton('locate', 'Ir en el PDF a la posición del cursor (Ctrl Alt →)', () => syncToPdf()),
        iconButton('zoomOut', 'Alejar', () => pdfView.zoomOut()),
        h('button.tool.zoom-pct', { onclick: (e) => menu([
          { label: 'Ajustar al ancho', run: () => pdfView.fit() },
          'sep',
          ...[50, 75, 100, 125, 150, 200].map((z) => ({ label: z + ' %', run: () => pdfView.setZoomPercent(z) })),
        ], e.currentTarget, { align: 'end' }) }, Math.round((st.pdfInfo.zoom || 1) * 100) + ' %'),
        iconButton('zoomIn', 'Acercar', () => pdfView.zoomIn()),
      ),
    );
  }

  function renderPdfState() {
    const has = pdfView.hasDoc;
    pdfView.el.hidden = st.showLog || !has;
    logEl.hidden = !st.showLog;
    pdfEmpty.hidden = st.showLog || has;
    clear(pdfEmpty);
    if (!has && !st.showLog) {
      pdfEmpty.append(st.compiling
        ? h('div.pdf-empty-inner', h('span.spinner.big'), h('p', 'Compilando por primera vez…'), h('p.muted', 'MiKTeX puede tardar instalando paquetes que falten.'))
        : h('div.pdf-empty-inner', h('p', 'Todavía no hay PDF'), h('button.btn', { onclick: () => compile() }, icon('play', { size: 12 }), 'Compilar')));
    }
    pdfPane.classList.toggle('compiling', st.compiling);
    renderPdfBar();
  }

  function toggleLog(force) {
    st.showLog = force ?? !st.showLog;
    renderPdfState();
    renderLog();
  }

  /** Pestaña Estadísticas: se calcula del código fuente (texto guardado o el que está en el editor). */
  async function renderStats() {
    const box = h('div.stats', h('div.log-empty', 'Contando…'));
    logEl.append(box);
    if (!st.target) { clear(box).append(h('div.log-empty', 'El proyecto no tiene archivo principal.')); return; }
    const s = await computeStats({
      mainFile: st.target,
      files: st.files.filter((f) => f.type === 'file').map((f) => f.path),
      readFile: async (p) => editor.textOf(p) ?? api.call('project:read', projectId, p),
    }).catch(() => null);
    if (!s || !box.isConnected) return;
    const nf = new Intl.NumberFormat('es');
    const big = (n, label, sub) => h('div.stat', h('div.stat-n', nf.format(Math.round(n))), h('div.stat-l', label), sub ? h('div.stat-sub', sub) : null);
    const minutes = Math.max(1, Math.round(s.words / 220));
    const maxWords = Math.max(1, ...s.sections.map((x) => x.words));
    clear(box).append(
      h('div.stat-grid',
        big(s.words, 'Palabras', `${minutes} min de lectura`),
        big(st.pdfInfo.pages || 0, 'Páginas', st.pdfInfo.pages ? null : 'compila para contarlas'),
        big(s.equations, 'Ecuaciones', `${nf.format(s.inlineMath)} en línea`),
        big(s.figures, 'Figuras', s.images === 1 ? '1 imagen' : `${nf.format(s.images)} imágenes`),
        big(s.tables, 'Tablas'),
        big(s.uniqueCitations, 'Referencias citadas', s.citations === 1 ? '1 cita' : `${nf.format(s.citations)} citas en total`),
        big(s.labels, 'Etiquetas', s.refs === 1 ? '1 referencia cruzada' : `${nf.format(s.refs)} referencias cruzadas`),
        s.frames ? big(s.frames, 'Diapositivas') : big(s.footnotes, 'Notas al pie'),
      ),
      s.sections.length > 1 ? h('div.stat-sections',
        h('div.log-group', 'Palabras por sección'),
        s.sections.map((sec) => h('div.stat-sec', { style: { paddingLeft: Math.max(0, sec.level - 1) * 16 + 'px' } },
          h('span.stat-sec-title', sec.title || 'Sin título'),
          h('span.stat-sec-bar', h('i', { style: { width: (sec.words / maxWords) * 100 + '%' } })),
          h('span.stat-sec-n', nf.format(sec.words)))),
      ) : null,
      h('div.log-foot', `${nf.format(s.chars)} caracteres sin espacios · ${s.files.length} ${s.files.length === 1 ? 'archivo' : 'archivos'} .tex · se cuenta el texto, sin comandos ni matemática`),
    );
  }

  function renderLog() {
    clear(logEl);
    if (!st.showLog) return;
    const r = st.result;
    const tabs = [['problems', 'Problemas'], ['stats', 'Estadísticas'], ['raw', 'Registro completo']];
    logEl.append(h('div.log-tabs',
      tabs.map(([k, l]) => h(`button.log-tab${st.logTab === k ? '.on' : ''}`, { onclick: () => { st.logTab = k; renderLog(); } }, l)),
      h('div.spacer'),
      h('button.tool', { onclick: () => toggleLog(false) }, 'Ver PDF'),
    ));
    if (st.logTab === 'stats') { renderStats(); return; }
    if (!r && !st.compiling) { logEl.append(h('div.log-empty', 'Compila para ver el registro.')); return; }
    if (st.logTab === 'raw') {
      const pre = h('pre.raw-log', (r?.log || '') || st.rawOutput);
      logEl.append(pre);
      return;
    }
    const list = h('div.log-list');
    const entry = (it) => h(`button.log-entry.${it.level}`, { onclick: () => it.file && openFile(it.file, { line: it.line || 1 }).then(() => it.line && editor.flash(it.line)), disabled: !it.file },
      h('div.log-msg', it.message),
      h('div.log-where', it.file ? `${it.file}${it.line ? ':' + it.line : ''}` : 'paquete o archivo del sistema'),
      it.context ? h('pre.log-ctx', it.context) : null,
    );
    if (r?.message) list.append(h('div.log-note', r.message));
    if (r?.errors?.length) append(list, [h('div.log-group', `Errores · ${r.errors.length}`), r.errors.map(entry)]);
    if (r?.warnings?.length) append(list, [h('div.log-group', `Advertencias · ${r.warnings.length}`), r.warnings.slice(0, 300).map(entry)]);
    if (r?.typesetting?.length) {
      const box = h('details.log-details', h('summary', `Cajas demasiado llenas o vacías · ${r.typesetting.length}`), r.typesetting.slice(0, 300).map(entry));
      list.append(box);
    }
    if (r && !r.errors?.length && !r.warnings?.length && !r.typesetting?.length && !r.message) list.append(h('div.log-empty', 'Sin errores ni advertencias.'));
    if (r) list.append(h('div.log-foot', [r.engine, r.distro, r.runs ? `${r.runs} ${r.runs === 1 ? 'pasada' : 'pasadas'}` : null, r.duration ? `${(r.duration / 1000).toFixed(1)} s` : null].filter(Boolean).join(' · ')));
    logEl.append(list);
  }

  // ------------------------------------------------------------ SyncTeX

  async function syncToPdf() {
    const tab = st.tabs.find((t) => t.path === st.active);
    if (!tab || ext(tab.path) !== 'tex') return;
    const { line, column } = editor.cursor();
    try {
      const res = await api.call('synctex:fromCode', projectId, tab.path, line, column, st.target);
      if (!res.length) { toast('No se encontró esa posición en el PDF (¿compilaste después de editar?)'); return; }
      if (st.showLog) toggleLog(false);
      pdfView.highlight(res);
    } catch (e) { errorToast(e); }
  }
  // ------------------------------------------------------------ ir a la definición y menús contextuales

  const REF_CMDS = /^(ref|eqref|cref|Cref|pageref|autoref|vref|nameref|labelcref)$/;
  const FILE_CMDS = /^(input|include|subfile|includegraphics|includepdf|includeonly|bibliography|addbibresource)$/;

  /** Ctrl + clic o menú: \ref -> su \label, \cite -> la entrada del .bib, \input -> el archivo. */
  async function goToDefinition(pos) {
    const c = editor.commandAt(pos);
    if (!c?.arg) return false;
    if (REF_CMDS.test(c.cmd)) {
      const l = st.data.labels.find((x) => x.label === c.arg);
      if (!l) { toast(`No se encontró \\label{${c.arg}} en el proyecto`); return true; }
      await openFile(l.file);
      editor.find(`\\label{${c.arg}}`);
      editor.flash(editor.cursor().line);
      return true;
    }
    if (/cite/i.test(c.cmd)) {
      for (const f of st.files.filter((x) => ext(x.path) === 'bib')) {
        const text = editor.textOf(f.path) ?? (await api.call('project:read', projectId, f.path).catch(() => ''));
        const m = text.match(new RegExp('@\\w+\\s*\\{\\s*' + c.arg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*,'));
        if (m) { await openFile(f.path); editor.find(m[0]); return true; }
      }
      toast(`La clave “${c.arg}” no está en los .bib del proyecto`);
      return true;
    }
    if (FILE_CMDS.test(c.cmd)) {
      const target = resolveProjectFile(c.arg, c.cmd);
      if (target) openFile(target); else toast(`No se encontró el archivo “${c.arg}”`);
      return true;
    }
    return false;
  }

  /** Ruta de un archivo mencionado en \input/\includegraphics (relativa al archivo principal, con o sin extensión). */
  function resolveProjectFile(arg, cmd) {
    const mainDir = dirname(st.target || st.project?.mainFile || '');
    const exts = cmd === 'includegraphics' ? ['', '.pdf', '.png', '.jpg', '.jpeg', '.eps'] : /bib/.test(cmd) ? ['', '.bib'] : ['', '.tex'];
    const bases = [mainDir ? `${mainDir}/${arg}` : arg, arg].map((p) => p.replace(/^\.\//, ''));
    for (const b of bases) for (const e of exts) if (st.files.some((f) => f.type === 'file' && f.path === b + e)) return b + e;
    return null;
  }

  function editorMenu(e, pos) {
    editor.placeCursor(pos);
    const c = pos != null ? editor.commandAt(pos) : null;
    const tab = st.tabs.find((t) => t.path === st.active);
    const isTex = tab && ext(tab.path) === 'tex';
    let defItem = null;
    if (c?.arg && REF_CMDS.test(c.cmd)) defItem = { label: `Ir a \\label{${c.arg}}`, icon: 'arrowRight', hint: 'Ctrl clic', run: () => goToDefinition(pos) };
    else if (c?.arg && /cite/i.test(c.cmd)) defItem = { label: `Ver “${c.arg}” en el .bib`, icon: 'arrowRight', hint: 'Ctrl clic', run: () => goToDefinition(pos) };
    else if (c?.arg && FILE_CMDS.test(c.cmd)) defItem = { label: `Abrir ${c.arg}`, icon: 'arrowRight', hint: 'Ctrl clic', run: () => goToDefinition(pos) };
    menu([
      defItem,
      isTex ? { label: 'Ver esta posición en el PDF', icon: 'locate', hint: 'Ctrl Alt →', run: () => syncToPdf() } : null,
      defItem || isTex ? 'sep' : null,
      { label: 'Negrita', icon: 'bold', hint: 'Ctrl B', run: () => editor.exec('bold') },
      { label: 'Cursiva', icon: 'italic', hint: 'Ctrl I', run: () => editor.exec('italic') },
      { label: 'Énfasis', run: () => editor.exec('emph') },
      { label: 'Matemática en línea', icon: 'math', run: () => editor.exec('inlineMath') },
      { label: 'Nota al pie', run: () => editor.exec('footnote') },
      { label: 'Comentar o descomentar', icon: 'comment', hint: 'Ctrl /', run: () => editor.exec('comment') },
      'sep',
      { label: 'Cortar', hint: 'Ctrl X', disabled: !editor.hasSelection(), run: () => { editor.focus(); document.execCommand('cut'); } },
      { label: 'Copiar', icon: 'copy', hint: 'Ctrl C', disabled: !editor.hasSelection(), run: () => { editor.focus(); document.execCommand('copy'); } },
      { label: 'Pegar', hint: 'Ctrl V', run: () => { editor.focus(); document.execCommand('paste'); } },
      { label: 'Seleccionar todo', hint: 'Ctrl A', run: () => editor.exec('selectAll') },
      'sep',
      { label: 'Buscar y reemplazar', icon: 'search', hint: 'Ctrl F', run: () => editor.exec('search') },
      { label: 'Compilar', icon: 'play', hint: 'Ctrl Enter', run: () => compile() },
    ], { x: e.clientX, y: e.clientY });
  }

  pdfView.el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const pt = pdfView.pointAt(e.clientX, e.clientY);
    const selected = String(window.getSelection() || '').trim();
    menu([
      pt ? { label: 'Ir al código de esta parte', icon: 'arrowLeft', hint: 'Doble clic', run: () => syncFromPdf(pt) } : null,
      selected ? { label: 'Copiar texto', icon: 'copy', hint: 'Ctrl C', run: () => navigator.clipboard.writeText(selected).catch(() => document.execCommand('copy')) } : null,
      'sep',
      { label: 'Acercar', icon: 'zoomIn', run: () => pdfView.zoomIn() },
      { label: 'Alejar', icon: 'zoomOut', run: () => pdfView.zoomOut() },
      { label: 'Ajustar al ancho', icon: 'fit', run: () => pdfView.fit() },
      'sep',
      { label: 'Presentar', icon: 'present', hint: 'F5', run: () => present() },
      { label: 'Guardar PDF como…', icon: 'download', run: () => api.call('compile:savePdf', projectId, st.target).catch(errorToast) },
      { label: 'Recompilar', icon: 'play', run: () => compile() },
    ], { x: e.clientX, y: e.clientY });
  });

  /** Modo presentación: solo el PDF, a pantalla completa, desde la página actual. */
  let presenter = null;
  async function present() {
    if (presenter) return;
    const url = st.result?.pdfUrl || (await api.call('compile:lastPdf', projectId, st.target).catch(() => null));
    if (!url) { toast('Compila primero para poder presentar'); return; }
    try {
      presenter = await createPresenter(url, {
        startPage: st.pdfInfo.page || 1,
        setFullScreen: (on) => api.call('window:fullscreen', on).catch(() => {}),
        onClose: (p) => { presenter = null; pdfView.goToPage(p); },
      });
    } catch (e) { presenter = null; errorToast(e); }
  }

  async function syncFromPdf({ page, x, y }) {
    try {
      const res = await api.call('synctex:fromPdf', projectId, page, x, y, st.target);
      if (!res) return;
      // SyncTeX puede apuntar a un archivo que no está en el proyecto: mejor no hacer nada que fallar
      if (!st.files.some((f) => f.type === 'file' && f.path === res.file)) { toast('No se pudo ubicar ese punto en el código'); return; }
      await openFile(res.file, { line: res.line });
      editor.flash(res.line);
    } catch (e) { errorToast(e); }
  }

  // ------------------------------------------------------------ datos para autocompletar

  async function collectProjectData() {
    const files = st.files.filter((f) => f.type === 'file');
    const tex = files.filter((f) => ext(f.path) === 'tex');
    const bib = files.filter((f) => ext(f.path) === 'bib');
    const labels = [];
    const citations = [];
    const textOf = async (path) => editor.textOf(path) ?? (await api.call('project:read', projectId, path).catch(() => ''));
    for (const f of tex.slice(0, 200)) {
      const src = await textOf(f.path);
      for (const m of src.matchAll(/\\label\{([^}]+)\}/g)) labels.push({ label: m[1], file: f.path });
    }
    for (const f of bib.slice(0, 40)) {
      const src = await textOf(f.path);
      for (const m of src.matchAll(/@(\w+)\s*\{\s*([^,\s]+)\s*,([\s\S]*?)(?=\n@|$)/g)) {
        if (/^(comment|string|preamble)$/i.test(m[1])) continue;
        const title = m[3].match(/title\s*=\s*[{"]+([^}"]+)/i)?.[1] || '';
        citations.push({ key: m[2], title: title.slice(0, 60) });
      }
    }
    const mainDir = dirname(st.project?.mainFile || '');
    const rel = (p) => (mainDir && p.startsWith(mainDir + '/') ? p.slice(mainDir.length + 1) : p);
    const urls = new Set();
    for (const f of tex.slice(0, 60)) for (const m of (await textOf(f.path)).matchAll(/\\(?:href|url)\{(https?:\/\/[^}\s]+)\}/g)) urls.add(m[1]);
    st.data = {
      labels, citations, urls: [...urls],
      images: files.filter((f) => IMAGE_EXT.has(ext(f.path)) || ext(f.path) === 'pdf' || ext(f.path) === 'eps').map((f) => rel(f.path)),
      texFiles: tex.map((f) => rel(f.path)),
      bibFiles: bib.map((f) => rel(f.path)),
    };
  }
  const collectProjectDataSoon = debounce(collectProjectData, 1500);

  // ------------------------------------------------------------ cambios externos

  const offChanged = api.on('project:changed', debounce(async ({ id, paths }) => {
    if (id !== projectId || st.disposed) return;
    await refreshFiles();
    for (const t of st.tabs) {
      if (t.kind !== 'text' || t.dirty) continue;
      try {
        const text = await api.call('project:read', projectId, t.path);
        if (text !== t.savedText && text !== editor.textOf(t.path)) {
          t.savedText = text;
          editor.replaceAll(t.path, text);
          t.dirty = false;
        }
      } catch { /* borrado */ }
    }
    if (st.active && !st.files.some((f) => f.path === st.active)) closeTab(st.active, true);
    else if (st.tabs.find((t) => t.path === st.active)?.kind === 'image') showActive();
    collectProjectDataSoon();
  }, 200));

  // ------------------------------------------------------------ búsqueda rápida de archivos

  async function quickOpen() {
    const files = st.files.filter((f) => f.type === 'file');
    const input = h('input.input', { placeholder: 'Nombre del archivo', spellcheck: false });
    const list = h('div.quick-list');
    let idx = 0;
    let shown = [];
    let closeFn;
    const draw = () => {
      const q = input.value.toLowerCase();
      shown = files.filter((f) => !q || f.path.toLowerCase().includes(q))
        .sort((a, b) => (basename(a.path).toLowerCase().startsWith(q) ? -1 : 0) - (basename(b.path).toLowerCase().startsWith(q) ? -1 : 0))
        .slice(0, 60);
      idx = Math.min(idx, Math.max(0, shown.length - 1));
      clear(list);
      shown.forEach((f, i) => list.append(h(`button.quick-row${i === idx ? '.on' : ''}`, { type: 'button', onclick: () => { closeFn(f.path); } },
        icon(fileIcon(f.path), { size: 14, cls: 'ic-' + fileKind(f.path) }), h('span.quick-name', basename(f.path)), h('span.quick-dir', dirname(f.path)))));
      list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    };
    input.addEventListener('input', () => { idx = 0; draw(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(shown.length - 1, idx + 1); draw(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
    });
    draw();
    const path = await modal({
      title: null, width: 560, cls: 'quick', body: [input, list],
      onOpen: (_f, close) => { closeFn = close; },
      actions: [{ label: 'Abrir', primary: true, getValue: () => shown[idx]?.path }],
    });
    if (path) openFile(path);
  }

  // ------------------------------------------------------------ teclado y salida

  function onKey(e) {
    if (!root.isConnected || document.querySelector('.overlay, .present')) return;
    const k = e.key.toLowerCase();
    if (e.key === 'F5') { e.preventDefault(); present(); return; }
    if (e.ctrlKey && k === 'p') { e.preventDefault(); quickOpen(); }
    else if (e.ctrlKey && k === 'w') { e.preventDefault(); if (st.active) closeTab(st.active); }
    else if (e.ctrlKey && (k === 's' || k === 'enter')) { if (!e.defaultPrevented) { e.preventDefault(); compile(); } }
    else if (e.ctrlKey && k === 'tab') {
      e.preventDefault();
      const i = st.tabs.findIndex((t) => t.path === st.active);
      const n = st.tabs[(i + (e.shiftKey ? -1 : 1) + st.tabs.length) % st.tabs.length];
      if (n) openFile(n.path);
    } else if (e.altKey && k === 'arrowleft') { e.preventDefault(); leave(); }
  }
  document.addEventListener('keydown', onKey);

  async function leave(folderRel) {
    await saveAll();
    dispose();
    app.showOrganizer(folderRel === undefined ? { reveal: st.project?.rel } : { folder: folderRel });
  }

  function dispose() {
    st.disposed = true;
    document.removeEventListener('keydown', onKey);
    for (const t of DRAG_EVENTS) document.removeEventListener(t, dragWatch, true);
    markDrop(null);
    mathPreview.dispose();
    closeSymbols();
    offChanged();
    offOutput();
    offStatus();
    api.call('project:watch', null);
    fileViewer?.reset();
    pdfView.reset();
  }

  function render() {
    renderTop();
    renderFilesPane();
    renderTabs();
    showActive();
    renderPdfState();
  }

  load();

  return {
    el: root,
    leave,
    saveAll,
    applySettings(s) { editor.setTheme(app.isDark(), s.editorFontSize); editor.setWrap(s.wrapLines); editor.setSmart(!!s.smartEditing); },
  };
}
