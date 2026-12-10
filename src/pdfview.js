// Visor de PDF sobre pdf.js: páginas blancas sobre el lienzo gris, texto seleccionable,
// enlaces internos, zoom, y recarga sin parpadeo que conserva la posición.
import * as pdfjs from 'pdfjs-dist';
import { h, clear } from './lib/dom.js';

pdfjs.GlobalWorkerOptions.workerSrc = './pdf.worker.min.mjs';

// Un solo worker para toda la app. Cada documento se libera con loadingTask.destroy()
// (en pdf.js 5 el PDFDocumentProxy ya no tiene destroy()).
let sharedWorker = null;
function worker() { if (!sharedWorker || sharedWorker.destroyed) sharedWorker = new pdfjs.PDFWorker(); return sharedWorker; }

const GAP = 14;

/** Rectángulo PDF -> pantalla. (pdf.js 5 quitó convertToViewportRectangle.) */
function rectToViewport(vp, [x1, y1, x2, y2]) {
  const [ax, ay] = vp.convertToViewportPoint(x1, y1);
  const [bx, by] = vp.convertToViewportPoint(x2, y2);
  return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
}

export function createPdfView({ onDoubleClick, onState } = {}) {
  let pagesEl = h('div.pdf-pages');
  const el = h('div.pdf-scroll', pagesEl);
  let doc = null;
  let docTask = null;
  let pages = [];        // { num, base: {width,height}, wrap, canvas, rendered, renderTask }
  let zoom = 1;
  let mode = 'fit';      // 'fit' | 'manual'
  let observer = null;
  let loadToken = 0;
  const dpr = () => Math.min(window.devicePixelRatio || 1, 2.5);

  function fitZoom() {
    if (!pages.length) return 1;
    const w = Math.max(...pages.map((p) => p.base.width));
    return Math.max(0.25, Math.min(4, (el.clientWidth - 2 * GAP - 4) / w));
  }

  function emit() { onState?.({ zoom, mode, pages: pages.length, page: currentPage() }); }

  function currentPage() {
    const mid = el.scrollTop + el.clientHeight * 0.35;
    for (const p of pages) if (p.wrap.offsetTop + p.wrap.offsetHeight >= mid) return p.num;
    return pages.length;
  }

  function layout() {
    for (const p of pages) {
      p.wrap.style.width = Math.floor(p.base.width * zoom) + 'px';
      p.wrap.style.height = Math.floor(p.base.height * zoom) + 'px';
      p.wrap.style.setProperty('--scale-factor', zoom);
      p.wrap.style.setProperty('--total-scale-factor', zoom);
      if (p.rendered && p.rendered !== zoom) p.stale = true;
    }
  }

  async function renderPage(p) {
    if (!doc || (p.rendered === zoom && !p.stale)) return;
    const token = loadToken;
    const scale = zoom;
    p.renderTask?.cancel();
    const page = await doc.getPage(p.num);
    if (token !== loadToken) return;
    const viewport = page.getViewport({ scale: scale * dpr() });
    const canvas = h('canvas.pdf-canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const task = page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport });
    p.renderTask = task;
    try { await task.promise; } catch { return; }
    if (token !== loadToken || scale !== zoom) return;
    p.canvas?.remove();
    p.canvas = canvas;
    p.wrap.prepend(canvas);
    p.rendered = scale;
    p.stale = false;
    // capa de texto y enlaces
    p.textLayer?.remove(); p.linkLayer?.remove();
    const cssViewport = page.getViewport({ scale });
    try {
      const tl = h('div.textLayer');
      p.wrap.append(tl);
      p.textLayer = tl;
      const layer = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: tl, viewport: cssViewport });
      await layer.render();
      // tope al final de la capa: evita que la selección salte a toda la página al pasar por un hueco
      tl.append(h('div.endOfContent'));
      tl.addEventListener('pointerdown', () => {
        tl.classList.add('selecting');
        window.addEventListener('pointerup', () => tl.classList.remove('selecting'), { once: true });
      });
    } catch { /* sin texto */ }
    try {
      const annots = await page.getAnnotations();
      const ll = h('div.linkLayer');
      for (const a of annots) {
        if (a.subtype !== 'Link') continue;
        const [x1, y1, x2, y2] = rectToViewport(cssViewport, a.rect);
        const link = h('a.pdf-link', { style: { left: x1 + 'px', top: y1 + 'px', width: x2 - x1 + 'px', height: y2 - y1 + 'px' } });
        if (a.url) { link.href = a.url; link.target = '_blank'; link.title = a.url; }
        else if (a.dest) link.addEventListener('click', (e) => { e.preventDefault(); goToDest(a.dest); });
        ll.append(link);
      }
      p.wrap.append(ll);
      p.linkLayer = ll;
    } catch {}
  }

  async function goToDest(dest) {
    if (!doc) return;
    const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
    if (!explicit) return;
    const idx = await doc.getPageIndex(explicit[0]);
    const p = pages[idx];
    if (!p) return;
    let y = 0;
    if (explicit[1]?.name === 'XYZ' && explicit[3] != null) y = (p.base.height - explicit[3]) * zoom;
    el.scrollTo({ top: p.wrap.offsetTop + Math.max(0, y - 30) });
  }

  function observe() {
    observer?.disconnect();
    observer = new IntersectionObserver((entries) => {
      for (const en of entries) if (en.isIntersecting) renderPage(pages[+en.target.dataset.i]);
    }, { root: el, rootMargin: '900px 0px' });
    pages.forEach((p) => observer.observe(p.wrap));
  }

  function rerenderVisible() {
    const top = el.scrollTop - 900, bottom = el.scrollTop + el.clientHeight + 900;
    for (const p of pages) {
      const y = p.wrap.offsetTop;
      if (y + p.wrap.offsetHeight >= top && y <= bottom) renderPage(p);
    }
  }

  function setZoom(z, anchorY) {
    const old = zoom;
    zoom = Math.max(0.25, Math.min(5, z));
    const ratio = zoom / old;
    // arriba del todo se queda arriba (si no, el primer ajuste al ancho saltaba a la página 2)
    const ay = anchorY ?? (el.scrollTop < 4 ? 0 : el.clientHeight / 2);
    const contentY = el.scrollTop + ay;
    layout();
    el.scrollTop = contentY * ratio - ay;
    for (const p of pages) if (p.canvas) { p.canvas.style.width = '100%'; p.canvas.style.height = '100%'; }
    clearTimeout(setZoom.t);
    setZoom.t = setTimeout(rerenderVisible, 120);
    emit();
  }

  /** Carga un PDF. Mantiene la página y desplazamiento relativos si keepPosition. */
  async function load(url, { keepPosition = true } = {}) {
    const token = ++loadToken;
    const prev = keepPosition && pages.length ? { top: el.scrollTop, left: el.scrollLeft, h: el.scrollHeight } : null;
    let data;
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error('No se pudo leer el PDF');
      data = new Uint8Array(await res.arrayBuffer());
    } catch (e) { if (token === loadToken) showMessage(e.message); return; }
    const task = pdfjs.getDocument({ data, isEvalSupported: false, worker: worker() });
    let next;
    try { next = await task.promise; } catch (e) { task.destroy(); if (token === loadToken) showMessage('El PDF está dañado o incompleto'); return; }
    if (token !== loadToken) { task.destroy(); return; }
    const oldTask = docTask;
    doc = next;
    docTask = task;
    // tamaños de todas las páginas
    const bases = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = await doc.getPage(i);
      const vp = pg.getViewport({ scale: 1 });
      bases.push({ width: vp.width, height: vp.height });
      if (token !== loadToken) { oldTask?.destroy(); return; }
    }
    const newPages = bases.map((base, i) => ({ num: i + 1, base, wrap: h('div.pdf-page', { dataset: { i, page: i + 1 } }), rendered: 0 }));
    // construir fuera de pantalla y pintar las páginas visibles antes de cambiar (sin parpadeo)
    const oldPages = pages;
    pages = newPages;
    if (mode === 'fit') zoom = fitZoom();
    layout();
    const fresh = h('div.pdf-pages');
    newPages.forEach((p) => fresh.append(p.wrap));
    fresh.style.visibility = 'hidden';
    fresh.style.position = 'absolute';
    fresh.style.left = '0'; fresh.style.right = '0'; fresh.style.top = '0';
    el.append(fresh);
    const targetTop = prev ? Math.min(prev.top, Math.max(0, fresh.scrollHeight - el.clientHeight)) : 0;
    const visible = newPages.filter((p) => p.wrap.offsetTop + p.wrap.offsetHeight >= targetTop - 100 && p.wrap.offsetTop <= targetTop + el.clientHeight + 100);
    await Promise.all(visible.map(renderPage));
    if (token !== loadToken) { fresh.remove(); oldTask?.destroy(); return; }
    fresh.style.cssText = '';
    pagesEl.replaceWith(fresh);
    pagesEl = fresh;
    el.scrollTop = targetTop;
    if (prev) el.scrollLeft = prev.left;
    for (const p of oldPages) p.renderTask?.cancel();
    oldTask?.destroy();
    observe();
    emit();
  }

  function showMessage(msg) {
    clear(pagesEl);
    pagesEl.append(h('div.pdf-message', msg));
  }

  function reset(message) {
    loadToken++;
    observer?.disconnect();
    docTask?.destroy(); docTask = null; doc = null; pages = [];
    clear(pagesEl);
    if (message) showMessage(message);
    emit();
  }

  /** Resalta una zona (coordenadas de SyncTeX en puntos, origen arriba-izquierda) y la centra. */
  function highlight(results) {
    if (!results?.length) return;
    pagesEl.querySelectorAll('.sync-mark').forEach((m) => m.remove());
    const first = results[0];
    for (const r of results.slice(0, 6)) {
      const p = pages[r.page - 1];
      if (!p) continue;
      const mark = h('div.sync-mark', { style: {
        left: (r.h ?? r.x) * zoom - 2 + 'px', top: ((r.v ?? r.y) - (r.H || 10)) * zoom - 2 + 'px',
        width: Math.max(20, (r.W || 60) * zoom) + 4 + 'px', height: Math.max(8, (r.H || 10) * zoom) + 4 + 'px',
      } });
      p.wrap.append(mark);
      setTimeout(() => mark.classList.add('fade'), 900);
      setTimeout(() => mark.remove(), 1800);
    }
    const p = pages[first.page - 1];
    if (p) el.scrollTo({ top: p.wrap.offsetTop + ((first.v ?? first.y) - (first.H || 10)) * zoom - el.clientHeight / 3, behavior: 'smooth' });
  }

  // doble clic -> código
  el.addEventListener('dblclick', (e) => {
    const wrap = e.target.closest('.pdf-page');
    if (!wrap || !onDoubleClick) return;
    const r = wrap.getBoundingClientRect();
    onDoubleClick({ page: +wrap.dataset.page, x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom });
  });
  // Ctrl + rueda = zoom
  el.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    mode = 'manual';
    const r = el.getBoundingClientRect();
    setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientY - r.top);
  }, { passive: false });
  el.addEventListener('scroll', () => { clearTimeout(el._t); el._t = setTimeout(emit, 80); });
  // Al cambiar el ancho del panel (arrastrando la barra): vista previa instantánea con un
  // transform (GPU, sin redibujar), y el redibujado nítido solo cuando se deja de mover.
  let resizeCommit = null;
  new ResizeObserver(() => {
    if (el.clientWidth < 50) return; // oculto (p. ej. mientras se ve el registro)
    if (mode !== 'fit' || !pages.length) return;
    const z = fitZoom();
    if (Math.abs(z - zoom) < 0.005) { pagesEl.style.transform = ''; return; }
    pagesEl.style.transformOrigin = 'top center';
    pagesEl.style.transform = `scale(${z / zoom})`;
    clearTimeout(resizeCommit);
    resizeCommit = setTimeout(() => {
      pagesEl.style.transform = '';
      setZoom(fitZoom());
    }, 140);
  }).observe(el);

  return {
    el,
    load,
    reset,
    highlight,
    get zoom() { return zoom; },
    get hasDoc() { return !!doc; },
    zoomIn() { mode = 'manual'; setZoom(zoom * 1.15); },
    zoomOut() { mode = 'manual'; setZoom(zoom / 1.15); },
    fit() { mode = 'fit'; setZoom(fitZoom()); },
    setZoomPercent(pct) { mode = 'manual'; setZoom(pct / 100); },
    /** Punto de pantalla -> {page, x, y} en puntos PDF (para SyncTeX desde el clic derecho). */
    pointAt(clientX, clientY) {
      const wrap = document.elementFromPoint(clientX, clientY)?.closest('.pdf-page');
      if (!wrap || !el.contains(wrap)) return null;
      const r = wrap.getBoundingClientRect();
      return { page: +wrap.dataset.page, x: (clientX - r.left) / zoom, y: (clientY - r.top) / zoom };
    },
    goToPage(n) { const p = pages[n - 1]; if (p) el.scrollTo({ top: p.wrap.offsetTop - GAP }); },
  };
}

/**
 * Modo presentación: una página a la vez, a pantalla completa, con enlaces y teclado.
 * Solo el teclado cambia de página (el clic no): flechas / espacio / Av Pág / Enter: avanzar ·
 * Re Pág / retroceso: volver · Inicio / Fin · B / W: pantalla negra / blanca · Esc: salir.
 * El texto se puede sombrear y copiar con el mouse, igual que en el visor.
 */
export async function createPresenter(url, { startPage = 1, onClose, setFullScreen } = {}) {
  const res = await fetch(url, { cache: 'no-store' });
  const data = new Uint8Array(await res.arrayBuffer());
  const task = pdfjs.getDocument({ data, isEvalSupported: false, worker: worker() });
  const doc = await task.promise;
  let page = Math.min(Math.max(1, startPage), doc.numPages);
  let blank = null; // 'black' | 'white'
  const cache = new Map(); // num -> { canvas, links, w, h, scale }

  const stage = h('div.present-stage');
  const hud = h('div.present-hud');
  const curtain = h('div.present-curtain');
  const root = h('div.present', { tabIndex: 0 }, stage, curtain, hud);
  document.body.append(root);
  setFullScreen?.(true);
  root.focus();

  async function renderPageAt(num) {
    const key = `${num}@${innerWidth}x${innerHeight}`;
    if (cache.has(key)) return cache.get(key);
    const p = await doc.getPage(num);
    const base = p.getViewport({ scale: 1 });
    const scale = Math.min(innerWidth / base.width, innerHeight / base.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const vp = p.getViewport({ scale: scale * dpr });
    const canvas = h('canvas.present-canvas');
    canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
    canvas.style.width = Math.floor(base.width * scale) + 'px';
    canvas.style.height = Math.floor(base.height * scale) + 'px';
    await p.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport: vp }).promise;
    const cssVp = p.getViewport({ scale });
    const links = [];
    for (const a of await p.getAnnotations()) {
      if (a.subtype !== 'Link') continue;
      const [x1, y1, x2, y2] = rectToViewport(cssVp, a.rect);
      links.push({ x: x1, y: y1, w: x2 - x1, h: y2 - y1, url: a.url, dest: a.dest });
    }
    // capa de texto: permite sombrear y copiar con el mouse
    const textDiv = h('div.textLayer');
    textDiv.style.setProperty('--total-scale-factor', String(scale));
    try {
      await new pdfjs.TextLayer({ textContentSource: p.streamTextContent(), container: textDiv, viewport: cssVp }).render();
      textDiv.append(h('div.endOfContent'));
      textDiv.addEventListener('pointerdown', () => {
        textDiv.classList.add('selecting');
        window.addEventListener('pointerup', () => textDiv.classList.remove('selecting'), { once: true });
      });
    } catch { /* página sin texto */ }
    const entry = { canvas, textDiv, links, w: base.width * scale, h: base.height * scale };
    cache.set(key, entry);
    if (cache.size > 8) cache.delete(cache.keys().next().value);
    return entry;
  }

  let showToken = 0;
  async function show(num) {
    page = Math.min(Math.max(1, num), doc.numPages);
    const token = ++showToken;
    const e = await renderPageAt(page);
    if (token !== showToken) return;
    const frame = h('div.present-page', { style: { width: e.w + 'px', height: e.h + 'px' } }, e.canvas, e.textDiv);
    getSelection()?.removeAllRanges();
    for (const l of e.links) {
      const a = h('a.present-link', { style: { left: l.x + 'px', top: l.y + 'px', width: l.w + 'px', height: l.h + 'px' }, title: l.url || '' });
      a.addEventListener('click', async (ev) => {
        ev.stopPropagation(); ev.preventDefault();
        if (l.url) window.open(l.url, '_blank');
        else if (l.dest) {
          const dest = typeof l.dest === 'string' ? await doc.getDestination(l.dest) : l.dest;
          if (dest) show((await doc.getPageIndex(dest[0])) + 1);
        }
      });
      frame.append(a);
    }
    clear(stage).append(frame);
    hud.textContent = `${page} / ${doc.numPages}`;
    pokeHud();
    // dibujar de antemano la siguiente y la anterior para que el cambio sea instantáneo
    if (page < doc.numPages) renderPageAt(page + 1);
    if (page > 1) renderPageAt(page - 1);
  }

  let hudTimer;
  function pokeHud() {
    root.classList.add('awake');
    clearTimeout(hudTimer);
    hudTimer = setTimeout(() => root.classList.remove('awake'), 1600);
  }
  function setBlank(kind) {
    blank = blank === kind ? null : kind;
    curtain.className = 'present-curtain' + (blank ? ' ' + blank : '');
  }

  const onKey = (e) => {
    const k = e.key;
    if (k === 'Escape') { e.preventDefault(); close(); return; }
    if (blank && !['b', 'B', 'w', 'W', '.'].includes(k)) { setBlank(blank); if (!['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', ' '].includes(k)) return; }
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n', 'N'].includes(k)) { e.preventDefault(); show(page + 1); }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P'].includes(k)) { e.preventDefault(); show(page - 1); }
    else if (k === 'Home') show(1);
    else if (k === 'End') show(doc.numPages);
    else if (k === 'b' || k === 'B' || k === '.') setBlank('black');
    else if (k === 'w' || k === 'W') setBlank('white');
  };
  const onResize = () => { clearTimeout(onResize.t); onResize.t = setTimeout(() => show(page), 150); };
  root.addEventListener('keydown', onKey);
  root.addEventListener('mousemove', pokeHud);
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('resize', onResize);

  function close() {
    window.removeEventListener('resize', onResize);
    clearTimeout(hudTimer);
    root.remove();
    setFullScreen?.(false);
    task.destroy();
    onClose?.(page);
  }

  await show(page);
  return { close, get page() { return page; } };
}

/** Dibuja la primera página de un PDF como PNG (para la miniatura del organizador). */
export async function renderThumbnail(source, width = 420) {
  const data = source instanceof Uint8Array ? source : new Uint8Array(await (await fetch(source, { cache: 'no-store' })).arrayBuffer());
  const task = pdfjs.getDocument({ data, isEvalSupported: false, worker: worker() });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: width / base.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext('2d'); // con alfa: sin el borde de color del suavizado LCD
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    return canvas.toDataURL('image/png');
  } finally {
    task.destroy();
  }
}
