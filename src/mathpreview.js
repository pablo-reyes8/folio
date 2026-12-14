// Vista previa de fórmulas: al hacer clic dentro de una fórmula del editor (entre $…$, \[…\], equation…)
// aparece encima, ya dibujada, y se cierra al hacer clic en cualquier otro lado.
import { h } from './lib/dom.js';

// ---------------------------------------------------------------- dónde empieza y termina la fórmula

const MATH_ENVS = new Set(['equation', 'equation*', 'align', 'align*', 'alignat', 'alignat*', 'aligned', 'gather', 'gather*', 'multline', 'multline*',
  'flalign', 'flalign*', 'eqnarray', 'eqnarray*', 'displaymath', 'math', 'split', 'dmath', 'dmath*']);
const VERBATIM_ENVS = new Set(['verbatim', 'verbatim*', 'lstlisting', 'minted', 'comment', 'Verbatim', 'alltt']);

/**
 * Busca la fórmula que contiene la posición `pos` de `text` (o null). Ignora comentarios (%), código
 * verbatim y los símbolos escapados (\$). Devuelve { from, to, inner, display, env }.
 */
export function findMath(text, pos) {
  const n = text.length;
  const blankLineAt = (j) => /^\n[ \t]*\n/.test(text.slice(j, j + 40)) || /^\r\n[ \t]*\r\n/.test(text.slice(j, j + 40));
  const skipComment = (j) => { while (j < n && text[j] !== '\n') j++; return j; };
  /** Cierra con un solo carácter ($): sin cruzar una línea en blanco y respetando \$ y comentarios. */
  const closeDollar = (j, double) => {
    while (j < n) {
      const c = text[j];
      if (c === '\\') { j += 2; continue; }
      if (c === '%') { j = skipComment(j); continue; }
      if (c === '\n' && blankLineAt(j)) return -1;
      if (c === '$') { if (!double) return j; if (text[j + 1] === '$') return j; }
      j++;
    }
    return -1;
  };
  const make = (from, to, innerFrom, innerTo, display, env = null) => ({ from, to, inner: text.slice(innerFrom, innerTo), display, env });

  let i = 0;
  while (i < n) {
    if (i > pos + 1 && i > 0) break; // las siguientes empiezan después del cursor
    const c = text[i];
    if (c === '%') { i = skipComment(i); continue; }
    if (c === '\\') {
      const rest = text.slice(i, i + 40);
      let m;
      if (rest.startsWith('\\(')) {
        const e = text.indexOf('\\)', i + 2);
        if (e < 0) { i += 2; continue; }
        if (pos >= i && pos <= e + 2) return make(i, e + 2, i + 2, e, false);
        i = e + 2; continue;
      }
      if (rest.startsWith('\\[')) {
        const e = text.indexOf('\\]', i + 2);
        if (e < 0) { i += 2; continue; }
        if (pos >= i && pos <= e + 2) return make(i, e + 2, i + 2, e, true);
        i = e + 2; continue;
      }
      if ((m = rest.match(/^\\begin\{([A-Za-z]+\*?)\}/))) {
        const env = m[1];
        const endTag = `\\end{${env}}`;
        if (VERBATIM_ENVS.has(env)) { const e = text.indexOf(endTag, i); i = e < 0 ? n : e + endTag.length; continue; }
        if (MATH_ENVS.has(env)) {
          const e = text.indexOf(endTag, i + m[0].length);
          if (e < 0) { i += m[0].length; continue; }
          let from = i + m[0].length;
          // los argumentos de alignat/…: {2}
          const arg = text.slice(from, from + 12).match(/^\{\d+\}/);
          if (arg && /^alignat/.test(env)) from += arg[0].length;
          if (pos >= i && pos <= e + endTag.length) return make(i, e + endTag.length, from, e, true, env.replace('*', ''));
          i = e + endTag.length; continue;
        }
        i += m[0].length; continue;
      }
      if (rest.startsWith('\\verb')) { // \verb|…|
        const d = text[i + 5] === '*' ? text[i + 6] : text[i + 5];
        const s = text[i + 5] === '*' ? i + 7 : i + 6;
        const e = d ? text.indexOf(d, s) : -1;
        i = e < 0 ? i + 5 : e + 1; continue;
      }
      i += 2; continue; // \$ \% \\ \{ …
    }
    if (c === '$') {
      const double = text[i + 1] === '$';
      const open = double ? i + 2 : i + 1;
      const e = closeDollar(open, double);
      if (e < 0) { i += double ? 2 : 1; continue; }
      const to = e + (double ? 2 : 1);
      if (pos >= i && pos <= to) return make(i, to, open, e, double);
      i = to; continue;
    }
    i++;
  }
  return null;
}

// ---------------------------------------------------------------- macros del documento

/** Texto entre llaves que empieza en `at` (donde hay un `{`). Devuelve [contenido, índice tras la llave de cierre]. */
function braceGroup(src, at) {
  if (src[at] !== '{') return null;
  let depth = 0;
  for (let j = at; j < src.length; j++) {
    const c = src[j];
    if (c === '\\') { j++; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return [src.slice(at + 1, j), j + 1];
  }
  return null;
}

/** \newcommand, \renewcommand, \DeclareMathOperator y \def del documento, en el formato de KaTeX. */
export function parseMacros(sources) {
  const macros = {};
  for (const src of sources) {
    if (!src) continue;
    const text = src.replace(/(^|[^\\])%.*$/gm, '$1');
    for (const m of text.matchAll(/\\(?:re)?newcommand\*?\s*\{?\s*(\\[A-Za-z@]+)\s*\}?\s*(?:\[(\d)\])?\s*(\[[^\]]*\])?\s*(?=\{)|\\providecommand\*?\s*\{?\s*(\\[A-Za-z@]+)\s*\}?\s*(?:\[(\d)\])?\s*(\[[^\]]*\])?\s*(?=\{)|\\DeclareRobustCommand\*?\s*\{?\s*(\\[A-Za-z@]+)\s*\}?\s*(?:\[(\d)\])?\s*(?=\{)/g)) {
      const name = m[1] || m[4] || m[7];
      const optionalDefault = m[3] || m[6];
      if (optionalDefault) continue; // KaTeX no admite argumentos opcionales con valor por defecto
      const body = braceGroup(text, m.index + m[0].length);
      if (name && body && !NOT_MACROS.has(name)) macros[name] = body[0];
    }
    for (const m of text.matchAll(/\\DeclareMathOperator(\*?)\s*\{?\s*(\\[A-Za-z@]+)\s*\}?\s*(?=\{)/g)) {
      const body = braceGroup(text, m.index + m[0].length);
      if (body) macros[m[2]] = `\\operatorname${m[1]}{${body[0]}}`;
    }
    for (const m of text.matchAll(/\\def\s*(\\[A-Za-z@]+)\s*(?=\{)/g)) {
      const body = braceGroup(text, m.index + m[0].length);
      if (body) macros[m[1]] = body[0];
    }
  }
  return macros;
}

// Comandos de paquetes comunes que KaTeX no trae (o llama distinto).
export const DEFAULT_MACROS = {
  '\\mathbbm': '\\mathbb{#1}', '\\mathds': '\\mathbb{#1}', '\\bm': '\\boldsymbol{#1}', '\\emph': '\\textit{#1}',
  '\\eqref': '(\\text{#1})', '\\ref': '\\text{#1}', '\\qedhere': '',
};
// ajustes de LaTeX que no son comandos de fórmula (y que en KaTeX harían más mal que bien)
const NOT_MACROS = new Set(['\\arraystretch', '\\baselinestretch', '\\tabcolsep', '\\arrayrulewidth']);

/** Pasa el contenido de la fórmula a algo que KaTeX entienda. */
export function toKatex(region) {
  let s = region.inner
    .replace(/(^|[^\\])%.*$/gm, '$1')                 // comentarios
    .replace(/\\(label|nonumber|notag|qedhere)\b(\{[^}]*\})?/g, '') // sin efecto visible
    .replace(/\\(?:vspace|hspace)\*?\{[^}]*\}/g, '')
    .replace(/\\begin\{split\}/g, '\\begin{aligned}').replace(/\\end\{split\}/g, '\\end{aligned}');
  const env = region.env;
  if (env && /^(align|flalign|eqnarray)$/.test(env)) s = `\\begin{aligned}${s.replace(/\\\\\s*$/, '')}\\end{aligned}`;
  else if (env && /^alignat$/.test(env)) s = `\\begin{aligned}${s}\\end{aligned}`;
  else if (env && /^(gather|multline|dmath)$/.test(env)) s = `\\begin{gathered}${s.replace(/\\\\\s*$/, '')}\\end{gathered}`;
  return s.trim();
}

// ---------------------------------------------------------------- ventana flotante

export function createMathPreview({ editor, getSources }) {
  const el = h('div.math-pop', { hidden: true, onmousedown: (e) => e.preventDefault() });
  document.body.append(el);
  let region = null;
  let katexMod = null;
  let token = 0;
  let timer = 0;

  async function load() {
    if (!katexMod) katexMod = (await import('katex')).default;
    return katexMod;
  }

  function hide() {
    token++;
    clearTimeout(timer);
    region = null;
    el.hidden = true;
    el.style.visibility = '';
  }

  /** Coloca la ventana encima del inicio de la fórmula (o debajo si arriba no cabe). */
  function place() {
    if (!region || el.hidden) return;
    const view = editor.view;
    const start = view.coordsAtPos(region.from);
    const end = view.coordsAtPos(region.to) || start;
    const host = view.scrollDOM.getBoundingClientRect();
    if (!start || start.bottom < host.top || start.top > host.bottom) { el.style.visibility = 'hidden'; return; }
    el.style.visibility = '';
    const w = el.offsetWidth, hgt = el.offsetHeight;
    let top = start.top - hgt - 10;
    if (top < host.top + 4) top = Math.min(end.bottom + 10, innerHeight - hgt - 8);
    const left = Math.max(host.left + 8, Math.min(start.left, host.right - w - 12));
    el.style.left = Math.round(left) + 'px';
    el.style.top = Math.round(Math.max(4, top)) + 'px';
    el.style.maxWidth = Math.max(240, Math.min(900, host.width - 24)) + 'px';
  }

  async function draw(r) {
    const my = ++token;
    const katex = await load();
    const user = parseMacros(await getSources());
    if (my !== token) return;
    const tex = toKatex(r);
    el.replaceChildren();
    if (!tex) { el.append(h('span.math-pop-empty', 'Fórmula vacía')); }
    else {
      const box = h('div.math-pop-body');
      el.append(box);
      katex.render(tex, box, {
        displayMode: r.display, throwOnError: false, errorColor: '#cf4a4a', strict: 'ignore', output: 'html', maxExpand: 2000, trust: false,
        macros: { ...DEFAULT_MACROS, ...user },
      });
    }
    el.hidden = false;
    place();
  }

  /** Mira dónde está el cursor: dentro de una fórmula la muestra (o la actualiza); fuera la cierra. */
  function evaluate({ open }) {
    const view = editor.view;
    const sel = view.state.selection.main;
    if (!open && el.hidden) return;
    const r = findMath(view.state.doc.toString(), sel.head);
    if (!r) { hide(); return; }
    const same = region && region.from === r.from && region.to === r.to && region.inner === r.inner;
    region = r;
    if (!same || el.hidden) draw(r); else place();
  }

  // clic en el editor: abre o cierra según dónde se hizo clic
  const onMouseUp = (e) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey) return;
    setTimeout(() => evaluate({ open: true }), 0);
  };
  // cualquier clic fuera del editor y de la propia ventana la cierra
  const onOutside = (e) => {
    if (el.hidden) return;
    if (el.contains(e.target) || editor.view.dom.contains(e.target)) return;
    hide();
  };
  const onKey = (e) => { if (e.key === 'Escape' && !el.hidden) hide(); };
  const onScroll = () => place();
  const onResize = () => place();
  editor.view.contentDOM.addEventListener('mouseup', onMouseUp);
  document.addEventListener('mousedown', onOutside, true);
  editor.view.dom.addEventListener('keydown', onKey, true);
  editor.view.scrollDOM.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('blur', hide);
  window.addEventListener('resize', onResize);

  return {
    hide,
    /** Después de escribir o mover el cursor: si está abierta, la mantiene al día. */
    refresh() {
      if (el.hidden) return;
      clearTimeout(timer);
      timer = setTimeout(() => evaluate({ open: false }), 120);
    },
    dispose() {
      hide(); el.remove();
      editor.view.contentDOM.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('mousedown', onOutside, true);
      editor.view.dom.removeEventListener('keydown', onKey, true);
      editor.view.scrollDOM.removeEventListener('scroll', onScroll);
      window.removeEventListener('blur', hide);
      window.removeEventListener('resize', onResize);
    },
  };
}
