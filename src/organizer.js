// El organizador: carpetas, proyectos, etiquetas, estados y notas.
import { h, append, clear, debounce, timeAgo, formatSize, plural, collator } from './lib/dom.js';
import { icon } from './lib/icons.js';
import { toast, errorToast, modal, prompt, confirm, menu, iconButton, segmented } from './lib/ui.js';

const api = window.folio;

const STATUS = [
  { value: 'activo', label: 'Activo' },
  { value: 'revision', label: 'Revisión' },
  { value: 'terminado', label: 'Terminado' },
  { value: 'archivado', label: 'Archivado' },
];
const statusLabel = (s) => STATUS.find((x) => x.value === s)?.label || 'Activo';

const SORTS = [
  { value: 'modified', label: 'Última modificación' },
  { value: 'opened', label: 'Abierto recientemente' },
  { value: 'name', label: 'Nombre' },
  { value: 'created', label: 'Fecha de creación' },
];

const TEMPLATES = [
  { value: 'article', label: 'Artículo', desc: 'Documento article con paquetes básicos' },
  { value: 'paper', label: 'Paper con bibliografía', desc: 'natbib, referencias.bib y carpeta figures' },
  { value: 'memo', label: 'Memo de resultados', desc: 'Encabezado compacto, sin portada' },
  { value: 'beamer', label: 'Presentación', desc: 'Beamer con tema Madrid' },
  { value: 'empty', label: 'Vacío', desc: 'Una carpeta sin archivos' },
];

export function createOrganizer(app) {
  // ------------------------------------------------------------ estado local de la vista
  const st = {
    loc: { kind: 'folder', rel: '' },     // folder | recent | favorites | archived | tag
    query: '',
    selected: new Set(),                  // rels de proyectos seleccionados
    anchor: null,
    expanded: new Set(JSON.parse(localStorage.getItem('folio.expanded') || '[]')),
    showArchived: false,
    show: localStorage.getItem('folio.show') || 'all', // all | folders | projects
  };
  const saveExpanded = () => localStorage.setItem('folio.expanded', JSON.stringify([...st.expanded]));

  const root = h('div.org');
  const side = h('aside.side');
  const main = h('main.org-main');
  const detail = h('aside.detail');
  root.append(side, main, detail);

  let scrollEl = null;
  let searchInput = null;

  // ------------------------------------------------------------ datos derivados

  const data = () => app.state.data;
  const projects = () => data().projects;
  const folders = () => data().folders;
  const byRel = (rel) => projects().find((p) => p.rel === rel);
  const folderByRel = (rel) => folders().find((f) => f.rel === rel);

  function descendants(rel) {
    const pre = rel ? rel + '/' : '';
    return projects().filter((p) => !rel || p.rel.startsWith(pre));
  }
  function childFolders(rel) {
    return folders().filter((f) => f.parent === rel).sort((a, b) => collator.compare(a.name, b.name));
  }
  const lastChange = (rel) => descendants(rel).reduce((m, p) => Math.max(m, p.mtime), 0);
  /** Las carpetas del área principal siguen el mismo criterio de tiempo que los proyectos. */
  function sortFolders(list) {
    if (app.state.settings.organizerSort !== 'modified') return list;
    const last = new Map(list.map((f) => [f.rel, lastChange(f.rel)]));
    return [...list].sort((a, b) => last.get(b.rel) - last.get(a.rel));
  }
  function allTags() {
    const m = new Map();
    for (const p of projects()) for (const t of p.meta.tags || []) m.set(t, (m.get(t) || 0) + 1);
    return [...m.entries()].sort((a, b) => collator.compare(a[0], b[0]));
  }
  const ts = (v) => (typeof v === 'string' ? Date.parse(v) : v) || 0;
  function sortProjects(list) {
    const s = app.state.settings.organizerSort;
    const out = [...list];
    if (s === 'name') out.sort((a, b) => collator.compare(a.name, b.name));
    else if (s === 'opened') out.sort((a, b) => ts(b.meta.lastOpened) - ts(a.meta.lastOpened) || b.mtime - a.mtime);
    else if (s === 'created') out.sort((a, b) => ts(b.meta.created) - ts(a.meta.created));
    else out.sort((a, b) => b.mtime - a.mtime);
    // favoritos primero dentro de una carpeta
    if (st.loc.kind === 'folder') out.sort((a, b) => (b.meta.favorite ? 1 : 0) - (a.meta.favorite ? 1 : 0));
    return out;
  }
  function matches(p, q) {
    const hay = [p.name, p.rel, p.docTitle, p.docAuthor, p.meta.description, ...(p.meta.tags || []), statusLabel(p.meta.status)].join(' \n ').toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w.replace(/^#/, '')));
  }

  /** Lo que se muestra en el área principal según la ubicación. */
  function currentView() {
    const q = st.query.trim();
    if (q) {
      const ql = q.toLowerCase();
      return applyShow({
        title: 'Búsqueda', subtitle: `“${q}”`, flat: true, search: true,
        folders: folders().filter((f) => (f.rel + ' ' + (f.meta.description || '')).toLowerCase().includes(ql)),
        projects: sortProjects(projects().filter((p) => matches(p, q))),
      });
    }
    const L = st.loc;
    if (L.kind === 'recent') {
      const rec = app.state.settings.recent || [];
      const opened = rec.map((id) => projects().find((p) => p.id === id)).filter(Boolean);
      const modified = [...projects()].sort((a, b) => b.mtime - a.mtime).filter((p) => !opened.includes(p)).slice(0, Math.max(0, 24 - opened.length));
      return { title: 'Recientes', subtitle: 'Abiertos y modificados hace poco', folders: [], projects: [...opened, ...modified], flat: true, keepOrder: true };
    }
    if (L.kind === 'templates') return { title: 'Plantillas', templates: true, folders: [], projects: [], flat: true };
    if (L.kind === 'favorites') return { title: 'Favoritos', folders: [], projects: sortProjects(projects().filter((p) => p.meta.favorite)), flat: true };
    if (L.kind === 'archived') return { title: 'Archivados', folders: [], projects: sortProjects(projects().filter((p) => p.meta.status === 'archivado')), flat: true };
    if (L.kind === 'status') return { title: statusLabel(L.status), folders: [], projects: sortProjects(projects().filter((p) => p.meta.status === L.status)), flat: true };
    if (L.kind === 'tag') return { title: '#' + L.tag, folders: [], projects: sortProjects(projects().filter((p) => (p.meta.tags || []).includes(L.tag))), flat: true };
    const rel = L.rel;
    const here = projects().filter((p) => p.parent === rel);
    const visible = here.filter((p) => st.showArchived || p.meta.status !== 'archivado');
    const f = folderByRel(rel);
    return applyShow({
      title: rel ? f?.name || rel.split('/').pop() : 'Todos los proyectos',
      folder: f, rel,
      folders: sortFolders(childFolders(rel)),
      projects: sortProjects(visible),
      hiddenArchived: here.length - visible.length,
      flat: false,
    });
  }

  /** Filtro Todo / Carpetas / Proyectos. */
  function applyShow(v) {
    if (st.show === 'folders') return { ...v, projects: [], hiddenByFilter: v.projects.length ? `${plural(v.projects.length, 'proyecto oculto', 'proyectos ocultos')}` : null };
    if (st.show === 'projects') return { ...v, folders: [], hiddenByFilter: v.folders.length ? `${plural(v.folders.length, 'carpeta oculta', 'carpetas ocultas')}` : null };
    return v;
  }

  // ------------------------------------------------------------ acciones

  async function refresh() {
    await app.rescan();
    // limpiar selección de cosas que ya no existen
    for (const rel of [...st.selected]) if (!byRel(rel)) st.selected.delete(rel);
    if (st.loc.kind === 'folder' && st.loc.rel && !folderByRel(st.loc.rel)) st.loc = { kind: 'folder', rel: '' };
    render();
  }

  async function act(fn, okMsg) {
    try {
      const r = await fn();
      await refresh();
      if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg);
      return r;
    } catch (e) { errorToast(e); return undefined; }
  }

  const currentFolderRel = () => (st.loc.kind === 'folder' ? st.loc.rel : '');

  function go(loc) {
    st.loc = loc;
    st.query = '';
    if (searchInput) searchInput.value = '';
    st.selected.clear();
    if (loc.kind === 'folder' && loc.rel) {
      // expandir los ancestros en el árbol
      const parts = loc.rel.split('/');
      for (let i = 1; i < parts.length; i++) st.expanded.add(parts.slice(0, i).join('/'));
      saveExpanded();
    }
    render();
    scrollEl?.scrollTo(0, 0);
  }

  async function newProject(parentRel = currentFolderRel()) {
    let tpl = 'article';
    const input = h('input.input', { placeholder: 'Nombre del proyecto', spellcheck: false });
    const where = parentRel || 'Todos los proyectos (raíz)';
    const name = await modal({
      title: 'Nuevo proyecto',
      width: 520,
      body: [
        h('label.field-label', 'Nombre'), input,
        h('label.field-label', 'Plantilla'),
        segmentedList(TEMPLATES, tpl, (v) => { tpl = v; }),
        h('p.field-hint', 'Se creará en ', h('strong', where)),
      ],
      actions: [{ label: 'Cancelar' }, { label: 'Crear proyecto', primary: true, getValue: () => input.value.trim() || undefined }],
    });
    if (!name) return;
    const r = await act(() => api.call('ws:createProject', parentRel, name, tpl));
    if (r) app.openProject(r.id);
  }

  function segmentedList(options, value, onChange) {
    const wrap = h('div.choice-list');
    const render = (v) => {
      clear(wrap);
      for (const o of options) {
        wrap.append(h(`button.choice${o.value === v ? '.on' : ''}`, { type: 'button', onclick: () => { render(o.value); onChange(o.value); } },
          h('span.choice-label', o.label), h('span.choice-desc', o.desc)));
      }
    };
    render(value);
    return wrap;
  }

  async function newFolder(parentRel = currentFolderRel()) {
    const name = await prompt({ title: 'Nueva carpeta', label: parentRel ? `Dentro de ${parentRel}` : 'En la raíz', placeholder: 'Nombre de la carpeta', okText: 'Crear carpeta' });
    if (!name) return;
    const rel = await act(() => api.call('ws:createFolder', parentRel, name));
    if (rel) go({ kind: 'folder', rel });
  }

  async function renameProject(p) {
    const name = await prompt({ title: 'Renombrar proyecto', value: p.name, okText: 'Renombrar' });
    if (!name || name === p.name) return;
    const rel = await act(() => api.call('ws:rename', p.rel, name));
    if (rel) { st.selected = new Set([rel]); render(); }
  }

  async function renameFolder(f) {
    const name = await prompt({ title: 'Renombrar carpeta', value: f.name, okText: 'Renombrar' });
    if (!name || name === f.name) return;
    const rel = await act(() => api.call('ws:rename', f.rel, name));
    if (rel && st.loc.kind === 'folder' && (st.loc.rel === f.rel || st.loc.rel.startsWith(f.rel + '/'))) {
      st.loc = { kind: 'folder', rel: rel + st.loc.rel.slice(f.rel.length) };
      render();
    }
  }

  async function trashProjects(list) {
    const ok = await confirm({
      title: list.length === 1 ? `¿Eliminar “${list[0].name}”?` : `¿Eliminar ${list.length} proyectos?`,
      message: 'Se mueven a la Papelera de reciclaje de Windows. Puedes recuperarlos desde ahí.',
      okText: 'Mover a la papelera', danger: true,
    });
    if (!ok) return;
    await act(async () => { for (const p of list) await api.call('ws:trash', p.rel); }, list.length === 1 ? 'Proyecto enviado a la papelera' : `${list.length} proyectos enviados a la papelera`);
    st.selected.clear();
    render();
  }

  async function trashFolder(f) {
    const n = descendants(f.rel).length;
    const ok = await confirm({
      title: `¿Eliminar la carpeta “${f.name}”?`,
      message: n ? `Contiene ${plural(n, 'proyecto', 'proyectos')}. Todo se mueve a la Papelera de reciclaje.` : 'La carpeta está vacía.',
      okText: 'Mover a la papelera', danger: true,
    });
    if (!ok) return;
    await act(() => api.call('ws:trash', f.rel), 'Carpeta enviada a la papelera');
    if (st.loc.kind === 'folder' && (st.loc.rel === f.rel || st.loc.rel.startsWith(f.rel + '/'))) go({ kind: 'folder', rel: f.parent });
  }

  async function moveEntries(rels, destRel) {
    const moves = rels.filter((r) => {
      const parent = r.includes('/') ? r.slice(0, r.lastIndexOf('/')) : '';
      return parent !== destRel && destRel !== r && !destRel.startsWith(r + '/');
    });
    if (!moves.length) return;
    await act(async () => { for (const r of moves) await api.call('ws:move', r, destRel); },
      `${moves.length === 1 ? 'Movido' : `${moves.length} elementos movidos`} a ${destRel ? destRel.split('/').pop() : 'la raíz'}`);
    st.selected.clear();
    render();
  }

  async function pickFolder(title, excludeRel) {
    const filter = h('input.input', { placeholder: 'Filtrar carpetas', spellcheck: false });
    const list = h('div.folder-pick');
    let chosen = null;
    const rows = [{ rel: '', name: 'Todos los proyectos (raíz)', depth: 0 },
      ...[...folders()].sort((a, b) => collator.compare(a.rel, b.rel)).map((f) => ({ rel: f.rel, name: f.name, depth: f.rel.split('/').length }))]
      .filter((r) => !excludeRel || !(r.rel === excludeRel || r.rel.startsWith(excludeRel + '/')));
    const draw = () => {
      clear(list);
      const q = filter.value.toLowerCase();
      for (const r of rows) {
        if (q && !r.rel.toLowerCase().includes(q) && r.rel) continue;
        list.append(h(`button.pick-row${chosen === r.rel ? '.on' : ''}`, {
          type: 'button', style: { paddingLeft: (q ? 10 : 10 + r.depth * 16) + 'px' },
          onclick: () => { chosen = r.rel; draw(); },
          ondblclick: () => { chosen = r.rel; form.requestSubmit(); },
        }, icon(r.rel ? 'folder' : 'home'), h('span', q && r.rel ? r.rel : r.name)));
      }
    };
    filter.addEventListener('input', draw);
    draw();
    let form;
    return modal({
      title, width: 460,
      body: [filter, list],
      onOpen: (f) => { form = f; },
      actions: [{ label: 'Cancelar' }, { label: 'Mover aquí', primary: true, getValue: () => (chosen === null ? undefined : chosen) }],
    });
  }

  async function setMeta(p, patch, quiet = true) {
    try {
      const meta = await api.call('ws:setProjectMeta', p.rel, patch);
      p.meta = meta;
      if (!quiet) toast('Guardado');
      render();
    } catch (e) { errorToast(e); }
  }

  async function importInto(destRel = currentFolderRel(), kind = 'zip') {
    const stop = toast('Importando…', { timeout: 0 });
    try {
      const r = await api.call(kind === 'zip' ? 'ws:importZipDialog' : 'ws:importFolderDialog', destRel);
      stop();
      if (!r) return;
      await refresh();
      reportImport(Array.isArray(r) ? { imported: r, skipped: [], errors: [] } : r);
    } catch (e) { stop(); errorToast(e); }
  }

  function reportImport(r) {
    const parts = [plural(r.imported.length, 'proyecto importado', 'proyectos importados')];
    if (r.skipped?.length) parts.push(`${r.skipped.length} ya existían`);
    if (r.errors?.length) parts.push(`${r.errors.length} con error`);
    toast(parts.join(' · '), { kind: r.errors?.length ? 'error' : 'info' });
    if (r.errors?.length) console.warn('Errores de importación', r.errors);
  }

  // ------------------------------------------------------------ menús contextuales

  /** Descarga proyectos o carpetas a la carpeta Descargas, con la fecha de hoy. */
  async function download(rels) {
    const stop = toast('Preparando la descarga…', { timeout: 0 });
    try {
      const r = await api.call('ws:download', rels);
      stop();
      const first = r.paths[0];
      toast(r.paths.length === 1 ? `Descargado: ${first.split(/[\\/]/).pop()}` : `${r.paths.length} elementos descargados en Descargas`,
        { action: { label: 'Mostrar', run: () => api.call('app:showFile', first).catch(errorToast) } });
    } catch (e) { stop(); errorToast(e); }
  }

  function projectMenu(p, at) {
    const sel = st.selected.has(p.rel) && st.selected.size > 1 ? [...st.selected].map(byRel).filter(Boolean) : [p];
    if (sel.length > 1) {
      return menu([
        { heading: `${sel.length} proyectos` },
        { label: `Descargar (${sel.length})`, icon: 'download', hint: 'a Descargas', run: () => download(sel.map((x) => x.rel)) },
        { label: 'Mover a…', icon: 'move', run: async () => { const d = await pickFolder(`Mover ${sel.length} proyectos`); if (d !== null) moveEntries(sel.map((x) => x.rel), d); } },
        { label: 'Marcar como favoritos', icon: 'star', run: () => act(async () => { for (const x of sel) await api.call('ws:setProjectMeta', x.rel, { favorite: true }); }) },
        { label: 'Archivar', icon: 'archive', run: () => act(async () => { for (const x of sel) await api.call('ws:setProjectMeta', x.rel, { status: 'archivado' }); }, 'Archivados') },
        'sep',
        { label: 'Eliminar…', icon: 'trash', danger: true, run: () => trashProjects(sel) },
      ], at);
    }
    menu([
      { label: 'Abrir', icon: 'arrowRight', hint: 'Enter', run: () => app.openProject(p.id) },
      { label: 'Renombrar…', icon: 'edit', hint: 'F2', run: () => renameProject(p) },
      { label: p.meta.favorite ? 'Quitar de favoritos' : 'Agregar a favoritos', icon: 'star', run: () => setMeta(p, { favorite: !p.meta.favorite }) },
      { label: 'Mover a…', icon: 'move', run: async () => { const d = await pickFolder(`Mover “${p.name}”`); if (d !== null) moveEntries([p.rel], d); } },
      { label: 'Duplicar', icon: 'copy', run: () => act(() => api.call('ws:duplicate', p.rel), 'Proyecto duplicado') },
      'sep',
      ...STATUS.map((s) => ({ label: s.label, checked: (p.meta.status || 'activo') === s.value, run: () => setMeta(p, { status: s.value }) })),
      'sep',
      { label: 'Descargar', icon: 'download', hint: 'a Descargas', run: () => download([p.rel]) },
      { label: 'Exportar como .zip…', icon: 'download', run: () => api.call('ws:exportProject', p.rel).catch(errorToast) },
      { label: 'Guardar como plantilla…', icon: 'fileText', run: () => saveAsTemplate(p) },
      { label: 'Mostrar en el Explorador', icon: 'external', run: () => api.call('ws:reveal', p.rel) },
      'sep',
      { label: 'Eliminar…', icon: 'trash', danger: true, hint: 'Supr', run: () => trashProjects([p]) },
    ], at);
  }

  function folderMenu(f, at) {
    menu([
      { label: 'Abrir', icon: 'folderOpen', run: () => go({ kind: 'folder', rel: f.rel }) },
      { label: 'Nuevo proyecto aquí…', icon: 'filePlus', run: () => newProject(f.rel) },
      { label: 'Nueva subcarpeta…', icon: 'folderPlus', run: () => newFolder(f.rel) },
      { label: 'Importar .zip aquí…', icon: 'upload', run: () => importInto(f.rel, 'zip') },
      'sep',
      thumbItem(f.rel, f.name),
      'sep',
      { label: 'Renombrar…', icon: 'edit', run: () => renameFolder(f) },
      { label: 'Mover a…', icon: 'move', run: async () => { const d = await pickFolder(`Mover “${f.name}”`, f.rel); if (d !== null) moveEntries([f.rel], d); } },
      { label: 'Descripción…', icon: 'fileText', run: () => editFolderDescription(f) },
      { label: 'Descargar carpeta', icon: 'download', hint: 'a Descargas', run: () => download([f.rel]) },
      { label: 'Mostrar en el Explorador', icon: 'external', run: () => api.call('ws:reveal', f.rel) },
      'sep',
      { label: 'Eliminar carpeta…', icon: 'trash', danger: true, run: () => trashFolder(f) },
    ], at);
  }

  /** Proyectos de una carpeta (incluye subcarpetas) que todavía no tienen miniatura. */
  const missingThumbs = (rel) => descendants(rel).filter((p) => p.mainFile && !app.state.thumbs.has(p.id));
  function thumbItem(rel, name) {
    const n = missingThumbs(rel).length;
    return {
      label: n ? `Generar miniaturas (${n})` : 'Miniaturas al día', icon: 'image', disabled: !n,
      run: () => app.generateThumbnails({ projects: missingThumbs(rel), title: name }),
    };
  }

  async function editFolderDescription(f) {
    const ta = h('textarea.input.textarea', { rows: 4, placeholder: 'De qué trata esta carpeta, con quién, fechas…' }, f.meta.description || '');
    const v = await modal({
      title: f.name, body: [h('label.field-label', 'Descripción'), ta],
      actions: [{ label: 'Cancelar' }, { label: 'Guardar', primary: true, getValue: () => ta.value }],
    });
    if (v === null || v === undefined) return;
    act(() => api.call('ws:setFolderMeta', f.rel, { description: v.trim() }));
  }

  function newMenu(at) {
    const here = currentFolderRel();
    menu([
      { label: 'Proyecto…', icon: 'filePlus', hint: 'Ctrl N', run: () => newProject(here) },
      { label: 'Desde una plantilla…', icon: 'fileText', run: () => go({ kind: 'templates' }) },
      { label: 'Carpeta…', icon: 'folderPlus', hint: 'Ctrl Shift N', run: () => newFolder(here) },
      'sep',
      { label: 'Importar .zip…', icon: 'upload', run: () => importInto(here, 'zip') },
      { label: 'Importar carpeta…', icon: 'uploadFolder', run: () => importInto(here, 'folder') },
    ], at, { align: 'end' });
  }

  // ------------------------------------------------------------ arrastrar y soltar

  const DND = 'application/x-folio-rels';
  function draggable(el, getRels) {
    el.draggable = true;
    el.addEventListener('dragstart', (e) => {
      const rels = getRels();
      e.dataTransfer.setData(DND, JSON.stringify(rels));
      e.dataTransfer.effectAllowed = 'move';
      const ghost = h('div.drag-ghost', rels.length === 1 ? rels[0].split('/').pop() : `${rels.length} elementos`);
      document.body.append(ghost);
      e.dataTransfer.setDragImage(ghost, 12, 12);
      setTimeout(() => ghost.remove(), 0);
      root.classList.add('dragging');
    });
    el.addEventListener('dragend', () => root.classList.remove('dragging'));
  }
  function dropTarget(el, destRel) {
    let depth = 0;
    el.addEventListener('dragenter', (e) => {
      if (![...e.dataTransfer.types].some((t) => t === DND || t === 'Files')) return;
      e.preventDefault(); depth++; el.classList.add('drop-over');
    });
    el.addEventListener('dragover', (e) => {
      if (![...e.dataTransfer.types].some((t) => t === DND || t === 'Files')) return;
      e.preventDefault(); e.stopPropagation();
      e.dataTransfer.dropEffect = e.dataTransfer.types.includes(DND) ? 'move' : 'copy';
    });
    el.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; el.classList.remove('drop-over'); } });
    el.addEventListener('drop', (e) => {
      e.preventDefault(); e.stopPropagation(); depth = 0; el.classList.remove('drop-over'); root.classList.remove('dragging');
      const raw = e.dataTransfer.getData(DND);
      if (raw) moveEntries(JSON.parse(raw), destRel);
      else if (e.dataTransfer.files.length) dropFiles(e.dataTransfer.files, destRel);
    });
  }
  async function dropFiles(files, destRel) {
    const paths = [...files].map((f) => api.pathForFile(f)).filter(Boolean);
    if (!paths.length) return;
    const stop = toast('Importando…', { timeout: 0 });
    try {
      const r = await api.call('ws:importPaths', paths, destRel);
      stop(); await refresh(); reportImport(r);
    } catch (e) { stop(); errorToast(e); }
  }

  // ------------------------------------------------------------ plantillas

  const tpl = { data: null, cat: localStorage.getItem('folio.tplCat') || 'all', q: '' };
  const TPL_FIELDS = { title: 'Título del documento', author: 'Autor o autores', institution: 'Institución', email: 'Correo', date: 'Fecha (vacío = la de hoy)' };
  const tplUrl = (t) => `folio://template/${encodeURIComponent(t.id)}?v=${Math.round(t.thumb?.mtime || 0)}`;
  const catLabel = (id) => (id === 'mias' ? 'Mis plantillas' : tpl.data.categories.find((c) => c.id === id)?.label || id);

  async function loadTemplates() {
    tpl.data = await api.call('templates:list');
    return tpl.data;
  }

  /** Portada de una plantilla: su miniatura precompilada, o una hoja tipográfica si no tiene. */
  function tplPage(t) {
    const landscape = t.thumb && t.thumb.w > t.thumb.h;
    const el = h(`div.page${landscape ? '.landscape' : ''}`);
    if (t.thumb?.w && t.thumb?.h) el.style.aspectRatio = `${t.thumb.w} / ${t.thumb.h}`;
    if (t.thumb) el.append(h('img', { src: tplUrl(t), alt: '', draggable: false, loading: 'lazy' }));
    else el.append(h('div.cover', h('div.cover-title', t.name), h('div.cover-lines', Array.from({ length: 9 }, (_, i) => h('i', { style: { width: (i % 4 === 3 ? 62 : 100) + '%' } })))));
    return el;
  }

  async function renderTemplates() {
    clear(main);
    if (!tpl.data) { main.append(h('div.empty', h('p.empty-title', 'Cargando plantillas…'))); try { await loadTemplates(); } catch (e) { errorToast(e); return; } if (st.loc.kind !== 'templates') return; clear(main); }
    const { categories, templates } = tpl.data;
    const q = tpl.q.trim().toLowerCase();
    const mine = templates.filter((t) => t.source === 'user');
    const tabs = [{ id: 'all', label: 'Todas', n: templates.length }, ...categories.map((c) => ({ id: c.id, label: c.label, n: templates.filter((t) => t.category === c.id).length })), ...(mine.length ? [{ id: 'mias', label: 'Mis plantillas', n: mine.length }] : [])];
    if (!tabs.some((t) => t.id === tpl.cat)) tpl.cat = 'all';
    const match = (t) => !q || [t.name, t.description, ...(t.tags || []), catLabel(t.category)].join(' ').toLowerCase().includes(q);

    const gridEl = h('div.tpl-body');
    const countEl = h('span.tpl-count');
    const drawGrid = () => {
      clear(gridEl);
      const shown = templates.filter((t) => match(t) && (tpl.cat === 'all' || t.category === tpl.cat));
      countEl.textContent = plural(shown.length, 'plantilla', 'plantillas');
      if (!shown.length) { gridEl.append(h('div.empty', h('p.empty-title', q ? 'Ninguna plantilla coincide' : 'Aquí no hay plantillas todavía'), tpl.cat === 'mias' ? h('p.empty-text', 'Guarda un proyecto con clic derecho → “Guardar como plantilla”, o importa un .zip.') : null)); return; }
      const groups = tpl.cat === 'all' ? [...categories.map((c) => c.id), 'mias'] : [tpl.cat];
      for (const g of groups) {
        const items = shown.filter((t) => t.category === g);
        if (!items.length) continue;
        gridEl.append(h('section.tpl-group',
          tpl.cat === 'all' ? h('h2.tpl-group-title', catLabel(g), h('span', String(items.length))) : null,
          h(`div.tpl-gallery${items.every((t) => t.thumb && t.thumb.w > t.thumb.h) ? '.wide' : ''}`, items.map(tplCard))));
      }
    };
    const railEl = h('nav.tpl-rail');
    const drawRail = () => {
      clear(railEl);
      const item = (t) => h(`button.tpl-cat${tpl.cat === t.id ? '.on' : ''}`, { onclick: () => { tpl.cat = t.id; localStorage.setItem('folio.tplCat', t.id); drawRail(); drawGrid(); scrollEl.scrollTo({ top: 0 }); } }, h('span', t.label), h('em', String(t.n)));
      railEl.append(item(tabs[0]), h('div.tpl-rail-sep'), ...tabs.slice(1).map(item));
    };
    const input = h('input.search-input', { type: 'search', placeholder: 'Buscar: póster, IEEE, tesis…', value: tpl.q, spellcheck: false, oninput: debounce((e) => { tpl.q = e.target.value; drawGrid(); }, 100) });
    scrollEl = h('div.org-scroll');
    main.append(
      h('header.org-head.tpl-head',
        h('div.titlebar-drag'),
        h('div.crumbs'),
        h('div.tpl-head-row',
          h('div', h('h1.display.tpl-display', 'Plantillas'), h('p.head-desc.plain', 'Elige una base, personaliza lo básico y se crea el proyecto donde quieras.')),
          h('div.head-tools',
            h('label.search', icon('search'), input),
            h('button.btn', { onclick: importTemplateZip }, icon('upload'), h('span', 'Importar .zip')),
          ),
        ),
      ),
      scrollEl,
    );
    scrollEl.append(h('div.tpl-layout', railEl, h('div.tpl-main', countEl, gridEl)));
    drawRail(); drawGrid();
  }

  function tplCard(t) {
    const card = h('div.card.tpl', {
      tabIndex: 0, title: t.description,
      onclick: () => openTemplate(t),
      onkeydown: (e) => { if (e.key === 'Enter') openTemplate(t); },
      oncontextmenu: (e) => {
        e.preventDefault();
        menu([
          { label: 'Usar esta plantilla…', icon: 'arrowRight', run: () => openTemplate(t) },
          t.source === 'user' ? 'sep' : null,
          t.source === 'user' ? { label: 'Eliminar plantilla…', icon: 'trash', danger: true, run: () => removeTemplate(t) } : null,
        ], { x: e.clientX, y: e.clientY });
      },
    },
      h('div.card-stage', tplPage(t)),
      h('div.card-info',
        h('div.card-name', h('span', t.name)),
        h('div.card-meta', t.source === 'user' ? 'Mía' : ((t.tags || []).slice(0, 2).join(' · ') || catLabel(t.category))),
      ),
    );
    return card;
  }

  async function removeTemplate(t) {
    if (!(await confirm({ title: `¿Eliminar la plantilla “${t.name}”?`, message: 'Los proyectos que ya creaste con ella no cambian.', okText: 'Eliminar', danger: true }))) return;
    try { await api.call('templates:remove', t.id); await loadTemplates(); renderTemplates(); toast('Plantilla eliminada'); } catch (e) { errorToast(e); }
  }

  async function importTemplateZip() {
    try {
      const id = await api.call('templates:importZip');
      if (!id) return;
      await loadTemplates(); tpl.cat = 'mias'; renderTemplates();
      toast('Plantilla importada en “Mis plantillas”');
    } catch (e) { errorToast(e); }
  }

  /** Diálogo para crear un proyecto desde una plantilla: nombre, datos básicos y carpeta de destino. */
  async function openTemplate(t) {
    const saved = JSON.parse(localStorage.getItem('folio.tplVars') || '{}');
    const name = h('input.input', { value: t.name, spellcheck: false });
    const inputs = {};
    const fields = t.fields.map((k) => {
      inputs[k] = h('input.input', { value: k === 'author' || k === 'institution' || k === 'email' ? saved[k] || '' : '', placeholder: k === 'title' ? 'Por defecto, el nombre del proyecto' : '', spellcheck: false });
      return [h('label.field-label', TPL_FIELDS[k]), inputs[k]];
    });
    let where = st.loc.kind === 'folder' ? st.loc.rel : '';
    const sel = h('select.select', { onchange: (e) => { where = e.target.value; } },
      h('option', { value: '' }, 'Todos los proyectos (raíz)'),
      ...[...folders()].sort((a, b) => collator.compare(a.rel, b.rel)).map((f) => h('option', { value: f.rel, selected: f.rel === where }, ' '.repeat(f.rel.split('/').length - 1) + f.name)));
    sel.value = where;
    const body = h('div.tpl-dialog',
      h('div.tpl-preview', tplPage(t)),
      h('div.tpl-form',
        h('p.tpl-desc', t.description),
        t.tags?.length ? h('div.tpl-tags', t.tags.map((x) => h('span.tag', x))) : null,
        h('label.field-label', 'Nombre del proyecto'), name,
        fields,
        h('label.field-label', 'Crear en'), sel,
        h('p.field-hint', t.engine !== 'pdflatex' ? `Usa ${t.engine}. ` : '', `Incluye ${plural(t.files, 'archivo', 'archivos')}; puedes cambiar todo después.`),
      ),
    );
    const v = await modal({
      title: t.name, width: 760, cls: 'tpl-modal', body,
      actions: [{ label: 'Cancelar' }, { label: 'Crear proyecto', primary: true, getValue: () => (name.value.trim() ? { name: name.value.trim() } : undefined) }],
      onOpen: () => setTimeout(() => { name.focus(); name.select(); }, 30),
    });
    if (!v) return;
    const vars = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value.trim()]));
    localStorage.setItem('folio.tplVars', JSON.stringify({ ...saved, author: vars.author ?? saved.author, institution: vars.institution ?? saved.institution, email: vars.email ?? saved.email }));
    const r = await act(() => api.call('templates:create', t.id, where, v.name, vars));
    if (r) { toast(`Proyecto “${v.name}” creado`); app.openProject(r.id); }
  }

  async function saveAsTemplate(p) {
    const nm = h('input.input', { value: p.name, spellcheck: false });
    const desc = h('textarea.input.textarea', { rows: 3, placeholder: 'Para qué sirve esta plantilla', spellcheck: true }, p.meta.description || '');
    const v = await modal({
      title: 'Guardar como plantilla', body: [h('label.field-label', 'Nombre'), nm, h('label.field-label', 'Descripción'), desc,
        h('p.field-hint', 'Se guarda una copia de los archivos de este proyecto. Aparecerá en Plantillas → Mis plantillas.')],
      actions: [{ label: 'Cancelar' }, { label: 'Guardar plantilla', primary: true, getValue: () => (nm.value.trim() ? { name: nm.value.trim(), description: desc.value.trim() } : undefined) }],
    });
    if (!v) return;
    try { await api.call('templates:saveAs', p.rel, v); tpl.data = null; toast('Guardada en Plantillas → Mis plantillas', { action: { label: 'Ver', run: () => { tpl.cat = 'mias'; go({ kind: 'templates' }); } } }); } catch (e) { errorToast(e); }
  }

  // ------------------------------------------------------------ piezas visuales

  /** La "página": miniatura real si existe; si no, una portada tipográfica con el título del documento. */
  function page(p, { large = false } = {}) {
    const landscape = p.docClass === 'beamer';
    const el = h(`div.page${landscape ? '.landscape' : ''}${large ? '.large' : ''}`, { dataset: { id: p.id, thumb: app.state.thumbs.has(p.id) ? String(app.state.thumbVersion[p.id] || 0) : '' } });
    if (app.state.thumbs.has(p.id)) {
      const img = h('img', { src: app.thumbUrl(p.id), alt: '', draggable: false, loading: 'lazy' });
      img.onerror = () => { img.remove(); el.append(cover(p)); };
      el.append(img);
    } else el.append(cover(p));
    return el;
  }
  function cover(p) {
    const title = p.docTitle || p.name;
    return h('div.cover',
      h('div.cover-title', title.length > 110 ? title.slice(0, 108) + '…' : title),
      p.docAuthor ? h('div.cover-author', p.docAuthor.length > 60 ? p.docAuthor.slice(0, 58) + '…' : p.docAuthor) : null,
      h('div.cover-lines', Array.from({ length: p.docClass === 'beamer' ? 0 : 9 }, (_, i) => h('i', { style: { width: (i % 4 === 3 ? 62 : 100) + '%' } }))),
    );
  }

  function projectCard(p, flat) {
    const sel = st.selected.has(p.rel);
    const where = p.parent ? p.parent.split('/').pop() : 'Raíz';
    const meta = [];
    if (flat) meta.push(where);
    if (p.meta.status && p.meta.status !== 'activo') meta.push(statusLabel(p.meta.status));
    meta.push(timeAgo(p.mtime));
    const card = h(`div.card${sel ? '.selected' : ''}${p.meta.status === 'archivado' ? '.archived' : ''}`, {
      tabIndex: 0, dataset: { rel: p.rel },
      onclick: (e) => select(p, e),
      ondblclick: () => app.openProject(p.id),
      oncontextmenu: (e) => { e.preventDefault(); if (!st.selected.has(p.rel)) select(p, {}); projectMenu(p, { x: e.clientX, y: e.clientY }); },
      onkeydown: (e) => { if (e.key === 'Enter') app.openProject(p.id); },
    },
      h('div.card-stage', page(p)),
      h('div.card-info',
        h('div.card-name', p.meta.favorite ? icon('star', { filled: true, cls: 'fav' }) : null, h('span', p.name)),
        h('div.card-meta', meta.join(' · ')),
      ),
    );
    draggable(card, () => (st.selected.has(p.rel) ? [...st.selected] : [p.rel]));
    return card;
  }

  function projectRow(p, flat) {
    const sel = st.selected.has(p.rel);
    const row = h(`div.row${sel ? '.selected' : ''}${p.meta.status === 'archivado' ? '.archived' : ''}`, {
      tabIndex: 0, dataset: { rel: p.rel },
      onclick: (e) => select(p, e),
      ondblclick: () => app.openProject(p.id),
      oncontextmenu: (e) => { e.preventDefault(); if (!st.selected.has(p.rel)) select(p, {}); projectMenu(p, { x: e.clientX, y: e.clientY }); },
      onkeydown: (e) => { if (e.key === 'Enter') app.openProject(p.id); },
    },
      h('div.row-name', docMark(p), h('span.row-title', p.name), p.meta.favorite ? icon('star', { filled: true, cls: 'fav' }) : null),
      h('div.row-cell.row-doc', p.docTitle || ''),
      h('div.row-cell', flat ? (p.parent || 'Raíz') : statusLabel(p.meta.status)),
      h('div.row-cell.num', { title: fullDate(p.mtime) }, timeAgo(p.mtime)),
      h('div.row-cell.num', String(p.files)),
    );
    draggable(row, () => (st.selected.has(p.rel) ? [...st.selected] : [p.rel]));
    return row;
  }

  /** Una carpeta de verdad: pestaña, documentos asomándose y el nombre en la solapa. */
  function folderTile(f) {
    const inside = descendants(f.rel);
    const sample = [...inside].sort((a, b) => b.mtime - a.mtime).slice(0, 3);
    const subs = childFolders(f.rel).length;
    const last = inside.reduce((m, p) => Math.max(m, p.mtime), 0);
    const tile = h('div.ftile', {
      tabIndex: 0, title: f.meta.description || '',
      onclick: () => go({ kind: 'folder', rel: f.rel }),
      onkeydown: (e) => { if (e.key === 'Enter') go({ kind: 'folder', rel: f.rel }); },
      oncontextmenu: (e) => { e.preventDefault(); folderMenu(f, { x: e.clientX, y: e.clientY }); },
    },
      h('div.folder',
        h('div.folder-tab'),
        h('div.folder-back'),
        h('div.folder-sheets', sample.map((p, i) => h(`div.folder-sheet.s${i}`, page(p)))),
        h('div.folder-front',
          h('div.folder-name', f.name),
          h('div.folder-meta', [plural(inside.length, 'proyecto', 'proyectos'), subs ? plural(subs, 'carpeta', 'carpetas') : null, last ? timeAgo(last) : null].filter(Boolean).join(' · ')),
        ),
      ),
    );
    draggable(tile, () => [f.rel]);
    dropTarget(tile, f.rel);
    return tile;
  }

  /** Fila de carpeta para la vista de lista. */
  function folderRow(f) {
    const inside = descendants(f.rel);
    const last = inside.reduce((m, p) => Math.max(m, p.mtime), 0);
    const row = h('div.row.row-folder', {
      tabIndex: 0,
      onclick: () => go({ kind: 'folder', rel: f.rel }),
      onkeydown: (e) => { if (e.key === 'Enter') go({ kind: 'folder', rel: f.rel }); },
      oncontextmenu: (e) => { e.preventDefault(); folderMenu(f, { x: e.clientX, y: e.clientY }); },
    },
      h('div.row-name', h('span.row-mark', icon('folder', { cls: 'row-folder-icon', size: 22 })), h('span.row-title', f.name)),
      h('div.row-cell.row-doc', f.meta.description || ''),
      h('div.row-cell', st.query ? (f.parent || 'Raíz') : 'Carpeta'),
      h('div.row-cell.num', last ? timeAgo(last) : ''),
      h('div.row-cell.num', plural(inside.length, 'proy.', 'proy.')),
    );
    draggable(row, () => [f.rel]);
    dropTarget(row, f.rel);
    return row;
  }

  function select(p, e) {
    const view = currentView();
    const order = view.projects.map((x) => x.rel);
    if (e.shiftKey && st.anchor) {
      const a = order.indexOf(st.anchor), b = order.indexOf(p.rel);
      if (a >= 0 && b >= 0) { st.selected = new Set(order.slice(Math.min(a, b), Math.max(a, b) + 1)); render(); return; }
    }
    if (e.ctrlKey || e.metaKey) {
      if (st.selected.has(p.rel)) st.selected.delete(p.rel); else st.selected.add(p.rel);
    } else st.selected = new Set([p.rel]);
    st.anchor = p.rel;
    updateSelection();
  }

  /** Solo cambia las marcas de selección y el panel: no redibuja la galería. */
  function updateSelection() {
    for (const el of main.querySelectorAll('.card, .row:not(.row-head)')) el.classList.toggle('selected', st.selected.has(el.dataset.rel));
    renderDetail();
  }

  // ------------------------------------------------------------ barra lateral

  function renderSide() {
    clear(side);
    const L = st.loc;
    const navItem = (label, ic, loc, count) => {
      const on = !st.query && L.kind === loc.kind && (loc.kind !== 'folder' || L.rel === loc.rel) && (loc.kind !== 'tag' || L.tag === loc.tag) && (loc.kind !== 'status' || L.status === loc.status);
      const el = h(`button.nav${on ? '.on' : ''}`, { onclick: () => go(loc) }, icon(ic), h('span.nav-label', label), count != null ? h('span.nav-count', String(count)) : null);
      if (loc.kind === 'folder') dropTarget(el, loc.rel);
      return el;
    };
    const tree = h('div.tree');
    const drawFolder = (f, depth) => {
      const kids = childFolders(f.rel);
      const open = st.expanded.has(f.rel);
      const on = !st.query && L.kind === 'folder' && L.rel === f.rel;
      const row = h(`div.tree-row${on ? '.on' : ''}`, {
        style: { paddingLeft: 8 + depth * 14 + 'px' },
        onclick: () => go({ kind: 'folder', rel: f.rel }),
        oncontextmenu: (e) => { e.preventDefault(); folderMenu(f, { x: e.clientX, y: e.clientY }); },
        title: f.meta.description || f.name,
      },
        h('button.twisty' + (kids.length ? '' : '.empty'), {
          tabIndex: -1,
          onclick: (e) => { e.stopPropagation(); if (open) st.expanded.delete(f.rel); else st.expanded.add(f.rel); saveExpanded(); renderSide(); },
        }, kids.length ? icon(open ? 'chevronDown' : 'chevronRight', { size: 12 }) : null),
        h('span.tree-label', f.name),
        h('span.nav-count', String(descendants(f.rel).length)),
      );
      draggable(row, () => [f.rel]);
      dropTarget(row, f.rel);
      tree.append(row);
      if (open) for (const k of kids) drawFolder(k, depth + 1);
    };
    for (const f of childFolders('')) drawFolder(f, 0);

    const tags = allTags();
    const counts = { favorites: projects().filter((p) => p.meta.favorite).length, archived: projects().filter((p) => p.meta.status === 'archivado').length };
    const reviewN = projects().filter((p) => p.meta.status === 'revision').length;

    side.append(
      h('div.side-brand',
        h('span.brand', brandMark(), h('span.wordmark', 'Folio')),
        h('button.theme-btn', {
          title: app.isDark() ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro',
          'aria-label': 'Cambiar tema',
          onclick: () => app.toggleTheme(),
        }, icon(app.isDark() ? 'sun' : 'moon')),
      ),
      h('nav.side-nav',
        navItem('Todos los proyectos', 'layers', { kind: 'folder', rel: '' }, projects().length),
        navItem('Recientes', 'clock', { kind: 'recent' }),
        navItem('Favoritos', 'star', { kind: 'favorites' }, counts.favorites || null),
        reviewN ? navItem('En revisión', 'edit', { kind: 'status', status: 'revision' }, reviewN) : null,
        navItem('Archivados', 'archive', { kind: 'archived' }, counts.archived || null),
        h('div.nav-gap'),
        navItem('Plantillas', 'fileText', { kind: 'templates' }),
      ),
      h('div.side-scroll',
        h('div.side-head', h('span', 'Carpetas'), h('button.side-add', { title: 'Nueva carpeta en la raíz', onclick: () => newFolder('') }, icon('plus', { size: 14 }))),
        tree,
        tags.length ? h('div.side-head', h('span', 'Etiquetas')) : null,
        tags.length ? h('div.tags-side', tags.map(([t, n]) => {
          const on = L.kind === 'tag' && L.tag === t && !st.query;
          return h(`button.tag-side${on ? '.on' : ''}`, { onclick: () => go({ kind: 'tag', tag: t }) }, h('span', '#' + t), h('span.nav-count', String(n)));
        })) : null,
      ),
      h('div.thumb-job', { hidden: true },
        h('div.thumb-job-text'),
        h('div.thumb-job-bar', h('i'))),
      h('div.side-foot',
        h('button.ws-path', { title: app.state.data.root, onclick: (e) => menu([
          { label: 'Abrir carpeta en el Explorador', icon: 'external', run: () => api.call('ws:reveal', '') },
          { label: 'Cambiar carpeta de proyectos…', icon: 'folderOpen', run: () => app.chooseWorkspace() },
          'sep',
          { label: 'Hacer backup (formato Overleaf)…', icon: 'download', run: () => app.backup() },
        ], e.currentTarget) }, icon('folder', { size: 14 }), h('span', app.state.data.root.split(/[\\/]/).slice(-2).join('/'))),
        iconButton('sliders', 'Ajustes', () => app.openSettings(), 'on-dark'),
      ),
    );
    renderThumbJob();
  }

  // ------------------------------------------------------------ área principal

  function renderMain() {
    if (st.loc.kind === 'templates' && !st.query) return renderTemplates();
    clear(main);
    const s = app.state.settings;
    const view = currentView();

    // migas
    const crumbs = h('div.crumbs');
    if (!view.flat && view.rel) {
      const parts = view.rel.split('/');
      const home = h('button.crumb', { onclick: () => go({ kind: 'folder', rel: '' }) }, 'Todos');
      dropTarget(home, '');
      crumbs.append(home);
      parts.slice(0, -1).forEach((part, i) => {
        const rel = parts.slice(0, i + 1).join('/');
        const c = h('button.crumb', { onclick: () => go({ kind: 'folder', rel }) }, part);
        dropTarget(c, rel);
        crumbs.append(icon('chevronRight', { size: 12 }), c);
      });
    }

    searchInput = h('input.search-input', {
      type: 'search', placeholder: 'Buscar proyectos, carpetas, títulos, etiquetas, notas', value: st.query, spellcheck: false,
      oninput: debounce((e) => {
        const wasSearching = !!st.query.trim();
        st.query = e.target.value;
        st.selected.clear();
        // al empezar o terminar una búsqueda cambia el título; mientras se escribe solo cambian los resultados
        if (wasSearching !== !!st.query.trim()) { renderMain(); renderSide(); searchInput.focus(); }
        else renderContent();
        renderDetail();
      }, 110),
      onkeydown: (e) => { if (e.key === 'Escape') { st.query = ''; e.target.value = ''; render(); e.target.blur(); } },
    });

    const sortBtn = h('button.tool', { onclick: (e) => menu(SORTS.map((o) => ({ label: o.label, checked: s.organizerSort === o.value, run: () => app.setSetting({ organizerSort: o.value }).then(renderMain) })), e.currentTarget, { align: 'end' }) },
      h('span', SORTS.find((o) => o.value === s.organizerSort)?.label || 'Ordenar'), icon('chevronDown', { size: 12 }));

    const viewToggle = segmented([{ value: 'grid', icon: 'grid', title: 'Galería' }, { value: 'list', icon: 'list', title: 'Lista' }], s.organizerView, (v) => app.setSetting({ organizerView: v }).then(renderContent));
    viewToggle.classList.add('view-toggle');

    subEl = h('div.head-sub');
    const head = h('header.org-head',
      h('div.titlebar-drag'),
      crumbs,
      h('h1.display', { title: view.title }, view.title),
      view.folder?.meta?.description ? h('p.head-desc', { onclick: () => editFolderDescription(view.folder) }, view.folder.meta.description) : null,
      h('div.head-row',
        subEl,
        h('div.head-tools',
          h('label.search', icon('search'), searchInput),
          sortBtn,
          viewToggle,
          h('button.btn.btn-primary.btn-new', { onclick: (e) => newMenu(e.currentTarget) }, icon('plus'), h('span', 'Nuevo')),
        ),
      ),
    );

    scrollEl = h('div.org-scroll', {
      onclick: (e) => { if (e.target === scrollEl || e.target.classList.contains('gallery') || e.target.classList.contains('section')) { st.selected.clear(); updateSelection(); } },
      oncontextmenu: (e) => {
        if (e.target.closest('.card,.ftile,.row')) return;
        e.preventDefault();
        if (currentView().flat) return;
        newMenu({ x: e.clientX, y: e.clientY });
      },
    });
    if (!view.flat) dropTarget(scrollEl, view.rel);
    main.append(head, scrollEl);
    renderContent();
  }

  let subEl = null;

  /** Solo el contenido (carpetas y proyectos) y la línea de conteo: lo que cambia al buscar o filtrar. */
  function renderContent() {
    if (!scrollEl || (st.loc.kind === 'templates' && !st.query)) return;
    const prevScroll = scrollEl.scrollTop;
    const s = app.state.settings;
    const view = currentView();
    const list = s.organizerView === 'list';

    // línea de conteo
    // Pestañas con conteo: Todo · Carpetas · Proyectos (hacen de filtro y de resumen a la vez)
    clear(subEl);
    const saved = st.show; st.show = 'all';
    const full = currentView();
    st.show = saved;
    const tab = (value, label, n) => h(`button.ftab${st.show === value ? '.on' : ''}`, {
      onclick: () => { st.show = value; localStorage.setItem('folio.show', value); renderContent(); },
    }, label, n != null ? h('span.ftab-n', String(n)) : null);
    append(subEl, [
      view.subtitle ? h('span.head-query', view.subtitle) : null,
      full.folders.length
        ? h('div.ftabs', tab('all', 'Todo', full.folders.length + full.projects.length), tab('folders', 'Carpetas', full.folders.length), tab('projects', 'Proyectos', full.projects.length))
        : h('span', plural(full.projects.length, 'proyecto', 'proyectos')),
      view.hiddenArchived && st.show !== 'folders' ? h('button.linkish', { onclick: () => { st.showArchived = !st.showArchived; renderContent(); } }, st.showArchived ? 'Ocultar archivados' : `Mostrar ${plural(view.hiddenArchived, 'archivado', 'archivados')}`) : null,
    ]);
    // aviso de miniaturas faltantes en esta carpeta
    if (!view.flat && app.state.settings.autoThumbnails !== undefined) {
      const missing = missingThumbs(view.rel).length;
      if (missing && !app.state.thumbJob) {
        subEl.append(h('button.linkish', { title: 'Compila y genera la primera página de los proyectos de esta carpeta', onclick: () => app.generateThumbnails({ projects: missingThumbs(view.rel), title: view.title }) },
          `Generar ${plural(missing, 'miniatura', 'miniaturas')}`));
      }
    }

    clear(scrollEl);
    const showHeads = view.folders.length && view.projects.length && !list;
    if (list) {
      if (view.folders.length || view.projects.length) {
        scrollEl.append(h('section.section', h('div.table',
          h('div.row.row-head', h('div', 'Nombre'), h('div', 'Título o descripción'), h('div', view.flat ? 'Carpeta' : 'Estado'), h('div.num', 'Modificado'), h('div.num', 'Contenido')),
          view.folders.map(folderRow),
          view.projects.map((p) => projectRow(p, view.flat)),
        )));
      }
    } else {
      if (view.folders.length) {
        scrollEl.append(h('section.section',
          showHeads ? h('h2.section-title', 'Carpetas') : null,
          h('div.folders', view.folders.map(folderTile))));
      }
      if (view.projects.length) {
        scrollEl.append(h('section.section',
          showHeads ? h('h2.section-title', 'Proyectos') : null,
          h('div.gallery', view.projects.map((p) => projectCard(p, view.flat)))));
      }
    }
    if (!view.folders.length && !view.projects.length) scrollEl.append(emptyState(view));
    scrollEl.scrollTop = prevScroll;
  }

  /** Cambia en su lugar las portadas por miniaturas recién generadas (sin redibujar nada más). */
  function refreshThumbs() {
    for (const el of root.querySelectorAll('.page[data-id]')) {
      const id = el.dataset.id;
      if (!app.state.thumbs.has(id)) continue;
      const v = String(app.state.thumbVersion[id] || 0);
      if (el.dataset.thumb === v) continue;
      el.dataset.thumb = v;
      const img = h('img', { src: app.thumbUrl(id), alt: '', draggable: false, decoding: 'async' });
      img.onload = () => { clear(el).append(img); el.classList.add('fresh'); };
    }
    // el aviso de "Generar miniaturas" puede haber cambiado
    if (subEl && !st.query && st.loc.kind !== 'templates') renderContent();
  }

  /** Indicador discreto del generador automático, abajo en la barra lateral. */
  function renderThumbJob() {
    const el = side.querySelector('.thumb-job');
    if (!el) return;
    const j = app.state.thumbJob;
    el.hidden = !j;
    if (!j) return;
    el.title = j.label ? `Generando la miniatura de ${j.label}` : '';
    el.querySelector('.thumb-job-text').textContent = `Miniaturas ${Math.min(j.done + 1, j.total)} de ${j.total}`;
    el.querySelector('.thumb-job-bar i').style.width = (j.done / j.total) * 100 + '%';
  }

  function emptyState(view) {
    if (st.query) return h('div.empty', h('p.empty-title', 'Nada coincide con la búsqueda'), h('p.empty-text', 'Se busca en nombres, títulos de documentos, notas, etiquetas y estados.'));
    if (view.flat) return h('div.empty', h('p.empty-title', 'Aquí no hay nada todavía'));
    if (!projects().length) {
      return h('div.empty.empty-hero',
        h('p.empty-title', 'Tu biblioteca está vacía'),
        h('p.empty-text', 'Importa la carpeta de backup con tus proyectos (las carpetas con .zip de Overleaf o Prism) o crea tu primer proyecto.'),
        h('div.empty-actions',
          h('button.btn.btn-primary', { onclick: () => importInto('', 'folder') }, icon('uploadFolder'), 'Importar carpeta de proyectos'),
          h('button.btn', { onclick: () => newProject('') }, 'Nuevo proyecto'),
        ),
      );
    }
    return h('div.empty', h('p.empty-title', 'Carpeta vacía'), h('p.empty-text', 'Arrastra aquí archivos .zip o carpetas desde el Explorador, o crea un proyecto.'),
      h('div.empty-actions', h('button.btn', { onclick: () => newProject() }, 'Nuevo proyecto')));
  }

  // ------------------------------------------------------------ panel de detalle

  function renderDetail() {
    clear(detail);
    const sel = [...st.selected].map(byRel).filter(Boolean);
    root.classList.toggle('with-detail', sel.length > 0);
    if (!sel.length) return;
    if (sel.length > 1) {
      detail.append(
        h('div.detail-inner',
          h('div.multi-stack', sel.slice(0, 4).map((p, i) => h(`div.multi-sheet.s${i}`, page(p)))),
          h('h2.detail-title', plural(sel.length, 'proyecto seleccionado', 'proyectos seleccionados')),
          h('div.detail-actions.stack',
            h('button.btn', { onclick: async () => { const d = await pickFolder(`Mover ${sel.length} proyectos`); if (d !== null) moveEntries(sel.map((x) => x.rel), d); } }, icon('move'), 'Mover a…'),
            h('button.btn', { onclick: () => act(async () => { for (const x of sel) await api.call('ws:setProjectMeta', x.rel, { status: 'archivado' }); }, 'Archivados') }, icon('archive'), 'Archivar'),
            h('button.btn.btn-danger-quiet', { onclick: () => trashProjects(sel) }, icon('trash'), 'Eliminar…'),
          ),
        ),
      );
      return;
    }
    const p = sel[0];
    const m = p.meta;

    const notes = h('textarea.input.textarea.notes', {
      rows: 5, placeholder: 'Notas: de qué trata, qué falta, a quién se envió…', spellcheck: true,
      oninput: debounce((e) => api.call('ws:setProjectMeta', p.rel, { description: e.target.value }).then((meta) => { p.meta = meta; }).catch(errorToast), 500),
    }, m.description || '');

    const tagInput = h('input.tag-input', {
      placeholder: m.tags?.length ? 'Agregar' : 'Agregar etiqueta', list: 'folio-tags', spellcheck: false,
      onkeydown: (e) => {
        if ((e.key === 'Enter' || e.key === ',') && e.target.value.trim()) {
          e.preventDefault();
          const t = e.target.value.trim().replace(/^#/, '');
          setMeta(p, { tags: [...(m.tags || []), t] }).then(() => detail.querySelector('.tag-input')?.focus());
        } else if (e.key === 'Backspace' && !e.target.value && m.tags?.length) setMeta(p, { tags: m.tags.slice(0, -1) }).then(() => detail.querySelector('.tag-input')?.focus());
      },
    });
    const datalist = h('datalist#folio-tags', allTags().map(([t]) => h('option', { value: t })));

    const mainSel = h('select.select', { onchange: (e) => setMeta(p, { mainFile: e.target.value || null }) },
      (p.texFiles || []).map((f) => h('option', { value: f, selected: f === p.mainFile }, f)));
    const compSel = h('select.select', { onchange: (e) => setMeta(p, { compiler: e.target.value === 'default' ? null : e.target.value }) },
      [['default', 'Automático'], ['pdflatex', 'pdfLaTeX'], ['xelatex', 'XeLaTeX'], ['lualatex', 'LuaLaTeX']].map(([v, l]) => h('option', { value: v, selected: (m.compiler || 'default') === v }, l)));

    detail.append(h('div.detail-inner',
      h('div.detail-stage', { ondblclick: () => app.openProject(p.id), title: 'Doble clic para abrir' }, page(p, { large: true })),
      h('div.detail-titlebar',
        h('h2.detail-title', { title: 'Renombrar', onclick: () => renameProject(p) }, p.name),
        h(`button.icon-btn.star-btn${m.favorite ? '.on' : ''}`, { title: m.favorite ? 'Quitar de favoritos' : 'Agregar a favoritos', onclick: () => setMeta(p, { favorite: !m.favorite }) }, icon('star', { filled: m.favorite })),
      ),
      p.docTitle && p.docTitle !== p.name ? h('p.detail-doc', p.docTitle) : null,
      h('button.detail-where', { onclick: () => go({ kind: 'folder', rel: p.parent }) }, icon('folder', { size: 13 }), p.parent || 'Raíz'),
      h('div.detail-actions',
        h('button.btn.btn-primary.grow', { onclick: () => app.openProject(p.id) }, 'Abrir proyecto'),
        h('button.btn.icon-only', { title: 'Más acciones', onclick: (e) => projectMenu(p, e.currentTarget) }, icon('more')),
      ),
      h('div.field', h('div.field-label', 'Estado'), segmented(STATUS.map((s) => ({ value: s.value, label: s.label })), m.status || 'activo', (v) => setMeta(p, { status: v }))),
      h('div.field', h('div.field-label', 'Notas'), notes),
      h('div.field', h('div.field-label', 'Etiquetas'),
        h('div.tags-box', { onclick: () => tagInput.focus() },
          (m.tags || []).map((t) => h('span.tag', '#' + t, h('button.tag-x', { title: 'Quitar', onclick: (e) => { e.stopPropagation(); setMeta(p, { tags: m.tags.filter((x) => x !== t) }); } }, icon('x', { size: 10 })))),
          tagInput, datalist)),
      h('div.field-grid',
        h('div.field', h('div.field-label', 'Archivo principal'), mainSel),
        h('div.field', h('div.field-label', 'Compilador'), compSel),
      ),
      h('dl.facts',
        h('dt', 'Archivos'), h('dd', `${p.files} · ${formatSize(p.size)}`),
        h('dt', 'Modificado'), h('dd', { title: fullDate(p.mtime) }, timeAgo(p.mtime)),
        m.lastCompiled ? [h('dt', 'Compilado'), h('dd', timeAgo(m.lastCompiled))] : null,
        m.lastOpened ? [h('dt', 'Abierto'), h('dd', timeAgo(m.lastOpened))] : null,
        m.created ? [h('dt', 'Creado'), h('dd', new Date(m.created).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' }))] : null,
      ),
    ));
  }

  // ------------------------------------------------------------ render y teclado

  function render() {
    renderSide();
    renderMain();
    renderDetail();
  }

  function onKey(e) {
    if (!root.isConnected || document.querySelector('.overlay, .menu')) return;
    const inField = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
    const k = e.key.toLowerCase();
    if (e.ctrlKey && k === 'n') { e.preventDefault(); if (e.shiftKey) newFolder(); else newProject(); return; }
    if ((e.ctrlKey && k === 'f') || (!inField && k === '/')) { e.preventDefault(); searchInput?.focus(); searchInput?.select(); return; }
    if (inField) return;
    const sel = [...st.selected].map(byRel).filter(Boolean);
    if (k === 'escape' && sel.length) { st.selected.clear(); updateSelection(); }
    else if (k === 'enter' && sel.length === 1) app.openProject(sel[0].id);
    else if (k === 'f2' && sel.length === 1) renameProject(sel[0]);
    else if (k === 'delete' && sel.length) trashProjects(sel);
    else if (e.ctrlKey && k === 'a') { e.preventDefault(); st.selected = new Set(currentView().projects.map((p) => p.rel)); render(); }
    else if (k === 'backspace' && st.loc.kind === 'folder' && st.loc.rel) go({ kind: 'folder', rel: folderByRel(st.loc.rel)?.parent || '' });
    else if (['arrowright', 'arrowleft', 'arrowdown', 'arrowup'].includes(k)) moveSelection(k);
  }

  function moveSelection(k) {
    const cards = [...main.querySelectorAll('.card, .row:not(.row-head)')];
    if (!cards.length) return;
    const cur = cards.findIndex((c) => st.selected.has(c.dataset.rel));
    let cols = 1;
    if (cards[0].classList.contains('card')) {
      const top = cards[0].getBoundingClientRect().top;
      cols = cards.filter((c) => Math.abs(c.getBoundingClientRect().top - top) < 4).length || 1;
    }
    const delta = { arrowright: 1, arrowleft: -1, arrowdown: cols, arrowup: -cols }[k];
    const next = Math.max(0, Math.min(cards.length - 1, cur < 0 ? 0 : cur + delta));
    st.selected = new Set([cards[next].dataset.rel]);
    st.anchor = cards[next].dataset.rel;
    updateSelection();
    cards[next].scrollIntoView({ block: 'nearest' });
    cards[next].focus({ preventScroll: true });
  }

  document.addEventListener('keydown', onKey);

  return {
    el: root,
    render,
    renderChrome: renderSide,
    refreshThumbs,
    renderThumbJob,
    refresh,
    go,
    newProject,
    openTemplates: () => go({ kind: 'templates' }),
    reveal(rel) {
      const p = byRel(rel);
      if (!p) return;
      st.loc = { kind: 'folder', rel: p.parent };
      st.selected = new Set([rel]);
      render();
      requestAnimationFrame(() => main.querySelector(`[data-rel="${CSS.escape(rel)}"]`)?.scrollIntoView({ block: 'center' }));
    },
  };
}

const fullDate = (ms) => (ms ? new Date(ms).toLocaleString('es', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

// Iconos de la vista de lista: dicen de un vistazo qué tipo de documento es.
const DOC_MARKS = {
  // diapositiva apaisada con su barra de título
  slides: ['Presentación', '<rect class="m-sheet" x="1.5" y="6.5" width="29" height="21" rx="2.5"/>'
    + '<path class="m-band" d="M1.5 9a2.5 2.5 0 0 1 2.5-2.5h24A2.5 2.5 0 0 1 30.5 9v4h-29z"/>'
    + '<circle class="m-ink" cx="7" cy="18" r="1.2"/><circle class="m-ink" cx="7" cy="22.5" r="1.2"/>'
    + '<path class="m-line" d="M10.5 18h14M10.5 22.5h9"/>'],
  // artículo: hoja con esquina doblada, título centrado y texto
  article: ['Documento', '<path class="m-sheet" d="M7 1.5h13l7.5 7.5v19a2.5 2.5 0 0 1-2.5 2.5H7A2.5 2.5 0 0 1 4.5 28V4A2.5 2.5 0 0 1 7 1.5z"/>'
    + '<path class="m-fold" d="M20 1.5V7a2 2 0 0 0 2 2h5.5z"/>'
    + '<path class="m-title" d="M10 13h12"/><path class="m-line" d="M9 18h14M9 21.5h14M9 25h9"/>'],
  // libro, informe o tesis: hoja con lomo
  book: ['Libro, informe o tesis', '<rect class="m-sheet" x="4.5" y="1.5" width="23" height="29" rx="2.5"/>'
    + '<path class="m-band" d="M4.5 4A2.5 2.5 0 0 1 7 1.5h3v29H7A2.5 2.5 0 0 1 4.5 28z"/>'
    + '<path class="m-title" d="M14 9h9"/><path class="m-line" d="M14 13.5h6M14 25h9"/>'],
  // sin archivo .tex
  empty: ['Sin archivo .tex', '<rect class="m-empty" x="4.5" y="1.5" width="23" height="29" rx="2.5"/>'],
};
function docMark(p) {
  const cls = p.docClass || '';
  const kind = !p.mainFile ? 'empty' : /^beamer/.test(cls) ? 'slides' : /book|report|reprt|memoir|thesis|tesis/i.test(cls) ? 'book' : 'article';
  const el = h('span.row-mark', { title: DOC_MARKS[kind][0] });
  el.innerHTML = `<svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">${DOC_MARKS[kind][1]}</svg>`;
  return el;
}

/** La marca de Folio (la misma del ícono de la app, en claro sobre la barra oscura). */
function brandMark() {
  const el = document.createElement('span');
  el.className = 'brand-mark';
  el.innerHTML = '<svg viewBox="0 0 1024 1024" width="22" height="22" aria-hidden="true">'
    + '<path d="M 232 64 H 712 L 960 312 V 792 A 168 168 0 0 1 792 960 H 232 A 168 168 0 0 1 64 792 V 232 A 168 168 0 0 1 232 64 Z" fill="currentColor"/>'
    + '<path d="M 712 64 V 256 A 56 56 0 0 0 768 312 H 960 Z" fill="var(--panel-mute)"/>'
    + '<text x="482" y="752" font-family="Latin Modern Roman" font-style="italic" font-size="700" fill="var(--panel)" text-anchor="middle">f</text></svg>';
  return el;
}
