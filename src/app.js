// Punto de entrada de la interfaz: estado global, tema y navegación entre vistas.
//
// Arranque rápido: aquí solo se carga el organizador. El editor (CodeMirror) y el visor de
// PDF (pdf.js) son módulos aparte que se cargan la primera vez que se necesitan.
import { h, clear, plural } from './lib/dom.js';
import { icon } from './lib/icons.js';
import { toast, errorToast, modal, segmented } from './lib/ui.js';
import { createOrganizer } from './organizer.js';

const api = window.folio;
const appEl = document.getElementById('app');

const loadProjectModule = () => import('./project.js');
const loadPdfModule = () => import('./pdfview.js');

const app = {
  state: {
    settings: null, info: null,
    data: { root: '', folders: [], projects: [] },
    thumbs: new Set(), thumbVersion: {},
    thumbJob: null, // { done, total, label } mientras se generan miniaturas
  },
  organizer: null,
  projectView: null,

  async rescan() {
    this.state.data = await api.call('ws:scan');
    return this.state.data;
  },
  async setSetting(patch) {
    this.state.settings = await api.call('settings:set', patch);
    if ('theme' in patch) applyTheme();
    if (this.projectView && ('theme' in patch || 'editorFontSize' in patch || 'wrapLines' in patch)) this.projectView.applySettings(this.state.settings);
    if (patch.autoThumbnails) this.thumbWorker.kick();
    return this.state.settings;
  },
  toggleTheme() {
    return this.setSetting({ theme: this.isDark() ? 'light' : 'dark' }).then(() => this.organizer?.renderChrome?.());
  },
  thumbUrl(id) { return `folio://thumb/${id}?v=${this.state.thumbVersion[id] || 0}`; },
  thumbUpdated(id) { this.state.thumbs.add(id); this.state.thumbVersion[id] = Date.now(); },

  /** Tema efectivo: el elegido, o el de Windows si está en «Sistema». */
  isDark() {
    const t = this.state.settings.theme;
    return t === 'dark' || (t !== 'light' && darkQuery.matches);
  },
  setTitlebar(view) {
    const css = getComputedStyle(document.documentElement);
    const color = css.getPropertyValue(view === 'project' ? '--chrome' : '--canvas').trim();
    api.call('window:titlebar', { color, symbolColor: css.getPropertyValue('--ink').trim() }).catch(() => {});
  },

  async openProject(id) {
    if (this.projectView) await this.projectView.leave?.();
    const { createProjectView } = await loadProjectModule();
    this.projectView = createProjectView(this, id);
    clear(appEl).append(this.projectView.el);
    document.body.dataset.view = 'project';
    this.setTitlebar('project');
  },

  async showOrganizer({ reveal, folder, skipScan } = {}) {
    this.projectView = null;
    if (!skipScan) await this.rescan().catch(errorToast);
    if (!this.state.data.root) { showWelcome(); return; }
    if (!this.organizer) this.organizer = createOrganizer(this);
    clear(appEl).append(this.organizer.el);
    document.body.dataset.view = 'organizer';
    this.setTitlebar('organizer');
    if (folder !== undefined) this.organizer.go({ kind: 'folder', rel: folder });
    else if (reveal) this.organizer.reveal(reveal);
    else this.organizer.render();
    this.thumbWorker.kick();
  },

  async chooseWorkspace() {
    try {
      const r = await api.call('ws:chooseRoot');
      if (!r) return;
      this.state.settings = await api.call('settings:get');
      this.state.data = r;
      this.state.thumbs = new Set(await api.call('compile:thumbs'));
      if (this.organizer) this.organizer.go({ kind: 'folder', rel: '' });
      else await this.showOrganizer({ skipScan: true });
      toast('Carpeta de proyectos cambiada');
    } catch (e) { errorToast(e); }
  },

  async backup() {
    const stop = toast('Preparando backup…', { timeout: 0 });
    try {
      const r = await api.call('ws:exportBackup');
      stop();
      if (r) toast(`Backup listo: ${plural(r.projects, 'proyecto', 'proyectos')} en ${plural(r.folders, 'carpeta', 'carpetas')}`);
    } catch (e) { stop(); errorToast(e); }
  },

  /** PDF (bytes en base64) -> PNG de la primera página. Lo usa el script que genera las miniaturas de plantillas. */
  async pdfToPng(b64, width = 420) {
    const { renderThumbnail } = await loadPdfModule();
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return renderThumbnail(bytes, width);
  },

  /** Miniatura desde un PDF ya compilado. */
  async renderThumb(id, pdfUrl) {
    const { renderThumbnail } = await loadPdfModule();
    let data;
    try { data = await renderThumbnail(pdfUrl, 420); }
    catch {
      // el PDF pudo estar a medio escribir (otra compilación del mismo proyecto): reintentar una vez
      await new Promise((r) => setTimeout(r, 1500));
      data = await renderThumbnail(pdfUrl, 420);
    }
    await api.call('compile:saveThumb', id, data);
    this.thumbUpdated(id);
  },

  /**
   * Genera miniaturas a pedido (Ajustes, clic derecho en una carpeta o el aviso dentro de
   * una carpeta). Usa el PDF existente si lo hay; si no, compila. Muestra progreso.
   */
  async generateThumbnails({ projects, title } = {}) {
    const list = (projects || this.state.data.projects).filter((p) => p.mainFile && !this.state.thumbs.has(p.id));
    if (!list.length) { toast('Todas las miniaturas están al día'); return []; }
    this.thumbWorker.pause();
    let done = 0, failed = 0, cancelled = false;
    const report = [];
    const label = h('span');
    const bar = h('div.progress-bar', h('i'));
    const panel = h('div.progress-toast', h('div.progress-text', label), bar,
      h('button.linkish', { onclick: () => { cancelled = true; } }, 'Detener'));
    document.body.append(panel);
    const redraw = debounceFrame(() => { if (this.organizer && !this.projectView) this.organizer.refreshThumbs(); });
    for (const p of list) {
      if (cancelled) break;
      label.textContent = `${title ? title + ': ' : ''}${done + 1} de ${list.length} · ${p.name}`;
      bar.firstChild.style.width = (done / list.length) * 100 + '%';
      try {
        let pdfUrl = await api.call('compile:lastPdf', p.id).catch(() => null);
        if (!pdfUrl) {
          const r = await api.call('compile:run', p.id, {});
          report.push({ name: p.rel, status: r.status, first: r.errors?.[0]?.message || r.message || '' });
          pdfUrl = r.pdfUrl;
        }
        if (pdfUrl) { await this.renderThumb(p.id, pdfUrl); redraw(); } else failed++;
      } catch (e) { failed++; report.push({ name: p.rel, status: 'exception', first: e.message }); }
      done++;
    }
    panel.remove();
    this.thumbWorker.resume();
    toast(`${plural(done - failed, 'miniatura generada', 'miniaturas generadas')}${failed ? ` · ${failed} no compilaron (ábrelos para ver el error)` : ''}`);
    return report;
  },

  async openSettings() {
    const s = this.state.settings;
    const info = this.state.info;
    const font = h('input.input.small', { type: 'number', min: 10, max: 24, value: s.editorFontSize, onchange: (e) => this.setSetting({ editorFontSize: +e.target.value || 14 }) });
    const texDir = h('input.input', { value: s.texBinDir || '', placeholder: 'Vacío = usar el PATH del sistema', onchange: (e) => this.setSetting({ texBinDir: e.target.value.trim() }) });
    await modal({
      title: 'Ajustes', width: 560, cls: 'settings',
      body: [
        h('div.set-row', h('div.set-label', 'Apariencia'), segmented([{ value: 'system', label: 'Sistema' }, { value: 'light', label: 'Claro' }, { value: 'dark', label: 'Oscuro' }], s.theme || 'system', (v) => this.setSetting({ theme: v }).then(() => this.organizer?.renderChrome?.()))),
        h('div.set-row', h('div.set-label', 'Tamaño de letra del editor'), font),
        h('div.set-row', h('div.set-label', 'Ajustar líneas largas'), segmented([{ value: true, label: 'Sí' }, { value: false, label: 'No' }], s.wrapLines, (v) => this.setSetting({ wrapLines: v }))),
        h('div.set-row', h('div.set-label', 'Motor por defecto'), segmented([{ value: 'auto', label: 'Automático' }, { value: 'pdflatex', label: 'pdfLaTeX' }, { value: 'xelatex', label: 'XeLaTeX' }, { value: 'lualatex', label: 'LuaLaTeX' }], s.defaultCompiler, (v) => this.setSetting({ defaultCompiler: v }))),
        h('div.set-row', h('div.set-label', 'Compilar al dejar de escribir'), segmented([{ value: true, label: 'Sí' }, { value: false, label: 'No' }], s.autoCompile, (v) => this.setSetting({ autoCompile: v }))),
        h('div.set-row', h('div.set-label', 'Miniaturas automáticas', h('span.set-sub', 'Se generan solas en segundo plano y quedan guardadas')), segmented([{ value: true, label: 'Sí' }, { value: false, label: 'No' }], s.autoThumbnails, (v) => this.setSetting({ autoThumbnails: v }))),
        h('div.set-block', h('div.set-label', 'Carpeta de binarios de TeX'), texDir,
          h('p.field-hint', info?.distro?.ok ? `Detectado: ${info.distro.version}` : 'Buscando LaTeX… Si no aparece, instala MiKTeX (miktex.org) o TeX Live.')),
        h('div.set-block', h('div.set-label', 'Carpeta de proyectos'),
          h('div.set-path', this.state.data.root),
          h('div.set-actions',
            h('button.btn', { type: 'button', onclick: () => this.chooseWorkspace() }, 'Cambiar…'),
            h('button.btn', { type: 'button', onclick: () => api.call('ws:reveal', '') }, 'Abrir en el Explorador'),
            h('button.btn', { type: 'button', onclick: () => this.backup() }, 'Hacer backup…'))),
        h('div.set-block', h('div.set-label', 'Miniaturas de todo'),
          h('p.field-hint', 'Compila los proyectos que aún no tienen miniatura. También puedes hacerlo por carpeta con clic derecho.'),
          h('div.set-actions', h('button.btn', { type: 'button', onclick: () => this.generateThumbnails() }, 'Generar miniaturas faltantes'))),
        h('p.set-version', `Folio ${info?.version || ''}`),
      ],
      actions: [{ label: 'Listo', primary: true, value: true }],
    });
  },
};

// ------------------------------------------------------------------ miniaturas en segundo plano
//
// Recorre los proyectos de uno en uno, sin bloquear: primero los que ya tienen PDF (solo se
// dibuja la primera página, es rápido) y después compila los que no tienen, pero solo una vez
// por versión del proyecto (si falla, no se reintenta hasta que el proyecto cambie).
// Se pausa mientras hay un proyecto abierto para no competir con el editor.
app.thumbWorker = (() => {
  let running = false, paused = false, again = false;
  const ATTEMPTS = 'folio.thumbAttempts.v2'; // v2: reintentar tras añadir la instalación automática de paquetes
  const attempts = () => JSON.parse(localStorage.getItem(ATTEMPTS) || '{}');
  const idle = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 600 }) : setTimeout(r, 50)));
  const waitFree = async () => { while (paused || app.projectView) await new Promise((r) => setTimeout(r, 1500)); };
  const enabled = () => app.state.settings?.autoThumbnails && app.state.data.root;

  async function run() {
    if (running) { again = true; return; }
    if (!app.state.settings?.autoThumbnails || !app.state.data.root) return;
    running = true;
    try {
      do {
        again = false;
        const status = await api.call('compile:thumbStatus');
        const byId = new Map(app.state.data.projects.map((p) => [p.id, p]));
        const tried = attempts();
        const render = status.filter((s) => s.pdfMtime && s.pdfMtime > s.thumbMtime + 1000 && byId.has(s.id));
        const compile = status.filter((s) => !s.pdfMtime && !s.thumbMtime && byId.get(s.id)?.mainFile && tried[s.id] !== Math.round(s.mtime));
        const total = render.length + compile.length;
        if (!total) break;
        let done = 0;
        const redraw = debounceFrame(() => { if (app.organizer && !app.projectView) app.organizer.refreshThumbs(); });
        const progress = (label) => { app.state.thumbJob = { done, total, label }; app.organizer?.renderThumbJob?.(); };
        for (const s of render) {
          await waitFree(); await idle();
          if (!enabled()) break;
          progress(byId.get(s.id)?.name);
          try { await app.renderThumb(s.id, await api.call('compile:lastPdf', s.id)); redraw(); } catch {}
          done++;
        }
        for (const s of compile) {
          await waitFree();
          if (!enabled()) break;
          progress(byId.get(s.id)?.name);
          const t = attempts(); t[s.id] = Math.round(s.mtime); localStorage.setItem(ATTEMPTS, JSON.stringify(t));
          try {
            const r = await api.call('compile:run', s.id, {});
            if (r.pdfUrl) { await app.renderThumb(s.id, r.pdfUrl); redraw(); }
          } catch {}
          done++;
        }
      } while (again);
    } finally {
      running = false;
      app.state.thumbJob = null;
      app.organizer?.renderThumbJob?.();
    }
  }
  return {
    kick() { setTimeout(run, 1200); },
    pause() { paused = true; },
    resume() { paused = false; },
  };
})();

function debounceFrame(fn) {
  let t = null;
  return () => { if (t) return; t = setTimeout(() => { t = null; fn(); }, 400); };
}

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
// Con el tema en «Sistema», seguir a Windows en vivo.
darkQuery.addEventListener('change', () => {
  if (app.state.settings.theme === 'light' || app.state.settings.theme === 'dark') return;
  applyTheme();
  app.projectView?.applySettings(app.state.settings);
  app.organizer?.renderChrome?.();
});

function applyTheme() {
  document.documentElement.dataset.theme = app.isDark() ? 'dark' : 'light';
  app.setTitlebar(document.body.dataset.view === 'project' ? 'project' : 'organizer');
}

// ------------------------------------------------------------------ bienvenida (sin carpeta de proyectos)

function showWelcome() {
  document.body.dataset.view = 'welcome';
  app.setTitlebar('organizer');
  const suggested = app.state.info?.suggestedWorkspace;
  const busy = h('p.welcome-busy');
  const run = async (fn) => {
    busy.textContent = 'Un momento…';
    try { const r = await fn(); busy.textContent = ''; return r; } catch (e) { busy.textContent = ''; errorToast(e); return null; }
  };
  const done = async () => {
    app.state.settings = await api.call('settings:get');
    app.state.thumbs = new Set(await api.call('compile:thumbs'));
    await app.showOrganizer();
  };
  clear(appEl).append(h('div.welcome',
    h('div.titlebar-drag'),
    h('div.welcome-inner',
      h('h1.welcome-title', 'Folio'),
      h('p.welcome-lead', 'Tus proyectos LaTeX viven en una carpeta aparte de la app, así puedes clonar Folio en cualquier computador y solo traer tus proyectos.'),
      h('div.welcome-options',
        h('button.welcome-opt', { onclick: () => run(async () => { if (await api.call('ws:chooseRoot')) await done(); }) },
          h('span.welcome-opt-title', 'Abrir una carpeta de proyectos'),
          h('span.welcome-opt-text', 'Una carpeta que ya tenga tus proyectos descomprimidos, organizada en carpetas.')),
        h('button.welcome-opt', { onclick: () => run(async () => {
          if (!(await api.call('ws:useRoot', suggested))) return;
          busy.textContent = 'Elige el backup para importar…';
          const rep = await api.call('ws:importBackupDialog');
          if (rep) toast(`${plural(rep.imported.length, 'proyecto importado', 'proyectos importados')}`);
          await done();
        }) },
          h('span.welcome-opt-title', 'Importar un backup'),
          h('span.welcome-opt-text', 'La carpeta con un .zip por proyecto (el formato de descarga de Overleaf). Se descomprime en ', h('strong', suggested || 'tu carpeta de proyectos'), '.')),
        h('button.welcome-opt', { onclick: () => run(async () => { await api.call('ws:useRoot', suggested); await done(); }) },
          h('span.welcome-opt-title', 'Empezar con una carpeta vacía'),
          h('span.welcome-opt-text', suggested || '')),
      ),
      busy,
    ),
  ));
}

// arrastrar archivos fuera de una zona válida no debe navegar la ventana
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

(async function boot() {
  try {
    // Lo mínimo para pintar: ajustes, proyectos (ya escaneados por el proceso principal) y miniaturas.
    const [settings, info, data, thumbs] = await Promise.all([api.call('settings:get'), api.call('app:info'), api.call('ws:scan'), api.call('compile:thumbs')]);
    app.state.settings = settings;
    applyTheme();
    app.state.info = info;
    app.state.data = data;
    app.state.thumbs = new Set(thumbs);
    await app.showOrganizer({ skipScan: true });
    // Después, sin bloquear: detectar LaTeX y precargar el editor para que abrir un proyecto sea inmediato.
    api.call('app:detectTex').then((d) => {
      app.state.info.distro = d;
      if (!d.ok) toast('No se encontró LaTeX (pdflatex). Instala MiKTeX o TeX Live para compilar.', { kind: 'error', timeout: 10000 });
    }).catch(() => {});
    (window.requestIdleCallback || setTimeout)(() => { loadProjectModule(); }, { timeout: 3000 });
  } catch (e) {
    appEl.append(h('div.fatal', h('h1', 'No se pudo iniciar Folio'), h('pre', String(e?.stack || e))));
  }
})();

window.folioApp = app; // útil para depurar desde la consola (F12)

// Onda de pulsación: al hacer clic en algo pulsable, una onda nace del punto exacto del clic.
// Va en una capa aparte (recortada al borde del elemento) para no tocar el diseño de nadie.
const PRESSABLE = '.btn, .tool, .icon-btn, .seg, .ftab, .tab, .crumb, .nav, .tree-row, .tag-side, .side-add, .theme-btn, .choice, .pick-row, .menu-item, .sym-tab, .sym-cell, .toast-action, .tpl-cat, .tpl-card, .card, .ftile, .row:not(.row-head), .frow, .welcome-opt';
document.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const t = e.target.closest?.(PRESSABLE);
  if (!t || t.disabled) return;
  pulse(t, e, t.matches('.card, .ftile, .tpl-card, .row, .frow'));
}, true);
function pulse(t, e, soft) {
  const r = t.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return;
  const wave = document.createElement('div');
  wave.className = 'press-wave' + (soft ? ' soft' : '') + (t.matches('.btn-primary') ? ' light' : '');
  Object.assign(wave.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', borderRadius: getComputedStyle(t).borderRadius });
  const dot = document.createElement('i');
  const size = Math.hypot(Math.max(e.clientX - r.left, r.right - e.clientX), Math.max(e.clientY - r.top, r.bottom - e.clientY)) * 2;
  Object.assign(dot.style, { left: e.clientX - r.left - size / 2 + 'px', top: e.clientY - r.top - size / 2 + 'px', width: size + 'px', height: size + 'px' });
  wave.append(dot);
  document.body.append(wave);
  setTimeout(() => wave.remove(), 650);
}
