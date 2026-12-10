// Editor de código: CodeMirror 6 con modo LaTeX, búsqueda y autocompletado de
// comandos, \ref (etiquetas del proyecto), \cite (claves de los .bib) e \includegraphics.
import { EditorState, Compartment, EditorSelection, StateEffect, StateField, Prec } from '@codemirror/state';
import {
  EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection,
  dropCursor, rectangularSelection, crosshairCursor, highlightSpecialChars, Decoration,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab, toggleComment, insertNewlineKeepIndent } from '@codemirror/commands';
import { searchKeymap, highlightSelectionMatches, search, openSearchPanel } from '@codemirror/search';
import { StreamLanguage, HighlightStyle, syntaxHighlighting, bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit } from '@codemirror/language';
import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap, startCompletion } from '@codemirror/autocomplete';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { python } from '@codemirror/legacy-modes/mode/python';
import { json } from '@codemirror/legacy-modes/mode/javascript';
import { r } from '@codemirror/legacy-modes/mode/r';
import { tags as t } from '@lezer/highlight';

// Sección en la que estás (se sombrea suave mientras bajas por el documento)
const sectionEffect = StateEffect.define();
const sectionMark = Decoration.line({ class: 'cm-section-line' });
const sectionField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) if (e.is(sectionEffect)) deco = e.value;
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// Resaltado temporal de líneas (al saltar desde el PDF con SyncTeX)
const flashEffect = StateEffect.define();
const flashMark = Decoration.line({ class: 'cm-flash-line' });
const flashField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) if (e.is(flashEffect)) deco = e.value;
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const latexLang = StreamLanguage.define({ ...stex, languageData: { commentTokens: { line: '%' } } });
const pyLang = StreamLanguage.define({ ...python, languageData: { commentTokens: { line: '#' } } });
const jsonLang = StreamLanguage.define(json);
const rLang = StreamLanguage.define({ ...r, languageData: { commentTokens: { line: '#' } } });

function languageFor(name) {
  const e = name.split('.').pop().toLowerCase();
  if (['tex', 'sty', 'cls', 'bib', 'bbl', 'ltx', 'dtx', 'ins', 'def', 'cfg', 'clo', 'tikz', 'bst'].includes(e)) return latexLang;
  if (e === 'py') return pyLang;
  if (e === 'json') return jsonLang;
  if (e === 'r') return rLang;
  return [];
}

// Paleta sobria: tinta profunda en vez de colores de neón.
const lightHL = HighlightStyle.define([
  { tag: t.keyword, color: '#1d3b72' },          // \comandos
  { tag: t.tagName, color: '#1d3b72' },
  { tag: [t.atom, t.bool], color: '#7a4a12' },     // argumentos especiales
  { tag: t.number, color: '#7a4a12' },
  { tag: [t.string, t.special(t.string)], color: '#2e5a37' },
  { tag: t.keyword, color: '#1d3b72' },
  { tag: t.bracket, color: '#6f6f6f' },
  { tag: t.comment, color: '#8f8f8f', fontStyle: 'italic' },
  { tag: t.variableName, color: '#222' },
  { tag: t.typeName, color: '#5a2d6e' },
  { tag: t.meta, color: '#5a2d6e' },
  { tag: t.invalid, color: '#b3261e' },
  { tag: t.heading, fontWeight: '600' },
]);
const darkHL = HighlightStyle.define([
  { tag: t.keyword, color: '#9cb8ec' },
  { tag: t.tagName, color: '#9cb8ec' },
  { tag: [t.atom, t.bool], color: '#e0b27a' },
  { tag: t.number, color: '#e0b27a' },
  { tag: [t.string, t.special(t.string)], color: '#9fcca7' },
  { tag: t.bracket, color: '#9a9a9a' },
  { tag: t.comment, color: '#7d7d7d', fontStyle: 'italic' },
  { tag: t.variableName, color: '#e6e6e6' },
  { tag: t.typeName, color: '#d2a8e6' },
  { tag: t.meta, color: '#d2a8e6' },
  { tag: t.invalid, color: '#ff8a80' },
]);

function baseTheme(dark, fontSize) {
  return EditorView.theme({
    '&': { height: '100%', fontSize: fontSize + 'px', backgroundColor: 'var(--paper)', color: 'var(--ink)' },
    '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.62', overflow: 'auto' },
    '.cm-content': { padding: '18px 0 40vh', caretColor: 'var(--ink)' },
    '.cm-line': { padding: '0 22px 0 14px' },
    '.cm-gutters': { backgroundColor: 'var(--paper)', color: 'var(--mute)', border: 'none', paddingLeft: '8px' },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 6px 0 4px', minWidth: '32px', fontVariantNumeric: 'tabular-nums' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--ink)' },
    '.cm-activeLine': { backgroundColor: dark ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.028)' },
    '.cm-cursor': { borderLeftWidth: '2px', borderLeftColor: 'var(--ink)' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: dark ? 'rgba(156,184,236,0.28) !important' : 'rgba(29,59,114,0.16) !important' },
    '.cm-selectionMatch': { backgroundColor: dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)' },
    '.cm-matchingBracket': { backgroundColor: 'transparent', outline: '1px solid var(--mute)' },
    '.cm-foldGutter .cm-gutterElement': { color: 'var(--mute)', cursor: 'pointer' },
    '.cm-foldPlaceholder': { background: 'var(--tone-1)', border: 'none', color: 'var(--ash)', padding: '0 6px', borderRadius: '4px' },
    '.cm-tooltip': { border: 'none', backgroundColor: 'var(--float)', borderRadius: '8px', boxShadow: 'var(--shadow-float)', overflow: 'hidden' },
    '.cm-tooltip-autocomplete ul li': { padding: '3px 10px !important', fontFamily: 'var(--mono)', fontSize: '12.5px' },
    '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--ink) !important', color: 'var(--paper) !important' },
    '.cm-completionDetail': { fontFamily: 'var(--sans)', color: 'var(--mute)', fontStyle: 'normal', marginLeft: '12px' },
    '.cm-panels': { backgroundColor: 'var(--canvas)', color: 'var(--ink)', border: 'none' },
    '.cm-panels-top': { borderBottom: 'none' },
    '.cm-search': { padding: '8px 12px', fontFamily: 'var(--sans)', fontSize: '12.5px', display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' },
    '.cm-search input, .cm-search button': { fontFamily: 'var(--sans)' },
    '.cm-textfield': { background: 'var(--paper)', border: 'none', borderRadius: '6px', padding: '5px 8px', color: 'var(--ink)', boxShadow: 'inset 0 0 0 1px var(--tone-2)' },
    '.cm-button': { backgroundImage: 'none', background: 'var(--tone-1)', border: 'none', borderRadius: '6px', padding: '4px 10px', color: 'var(--ink)' },
    '.cm-search label': { display: 'inline-flex', alignItems: 'center', gap: '4px', color: 'var(--ash)' },
    '.cm-search [name=close]': { fontSize: '18px', color: 'var(--ash)', padding: '0 6px' },
    '.cm-searchMatch': { backgroundColor: dark ? 'rgba(224,178,122,0.25)' : 'rgba(255,196,0,0.28)' },
    '.cm-searchMatch-selected': { backgroundColor: dark ? 'rgba(224,178,122,0.5)' : 'rgba(255,170,0,0.5)' },
    '.cm-section-line': { backgroundColor: dark ? 'rgba(110,140,255,0.085)' : 'rgba(60,90,220,0.07)', boxShadow: dark ? 'inset 3px 0 0 rgba(130,160,255,0.55)' : 'inset 3px 0 0 rgba(60,90,220,0.45)' },
    '.cm-flash-line': { backgroundColor: dark ? 'rgba(255,196,0,0.16)' : 'rgba(255,196,0,0.28)', transition: 'background-color 600ms ease' },
    '.cm-diag-line': { backgroundColor: dark ? 'rgba(255,138,128,0.10)' : 'rgba(179,38,30,0.07)' },
  }, { dark });
}

// ---------------------------------------------------------------- autocompletado

const COMMANDS = [
  'section{}', 'subsection{}', 'subsubsection{}', 'paragraph{}', 'chapter{}', 'section*{}', 'subsection*{}',
  'textbf{}', 'textit{}', 'emph{}', 'underline{}', 'texttt{}', 'textsc{}', 'footnote{}', 'url{}', 'href{}{}',
  'label{}', 'ref{}', 'eqref{}', 'cref{}', 'Cref{}', 'pageref{}', 'autoref{}',
  'cite{}', 'citet{}', 'citep{}', 'citeauthor{}', 'citeyear{}', 'parencite{}', 'textcite{}',
  'includegraphics[width=\\linewidth]{}', 'input{}', 'include{}', 'caption{}', 'centering',
  'begin{}', 'end{}', 'item', 'usepackage{}', 'documentclass{}', 'newcommand{}{}', 'renewcommand{}{}',
  'title{}', 'author{}', 'date{}', 'maketitle', 'tableofcontents', 'appendix', 'bibliography{}', 'bibliographystyle{}',
  'printbibliography', 'addbibresource{}', 'newpage', 'clearpage', 'vspace{}', 'hspace{}', 'noindent', 'linewidth', 'textwidth',
  'frac{}{}', 'dfrac{}{}', 'sqrt{}', 'sum', 'prod', 'int', 'lim', 'infty', 'partial', 'nabla', 'cdot', 'times', 'leq', 'geq', 'neq',
  'approx', 'equiv', 'in', 'subset', 'mathbb{}', 'mathcal{}', 'mathrm{}', 'mathbf{}', 'boldsymbol{}', 'hat{}', 'bar{}', 'tilde{}',
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'theta', 'lambda', 'mu', 'sigma', 'tau', 'phi', 'varphi', 'rho', 'omega', 'Omega', 'Delta', 'Gamma', 'Sigma',
  'left(', 'right)', 'left[', 'right]', 'quad', 'qquad', 'text{}', 'operatorname{}', 'mathbb{E}', 'Pr',
  'toprule', 'midrule', 'bottomrule', 'cmidrule{}', 'multicolumn{}{}{}', 'multirow{}{}{}', 'hline',
  'small', 'footnotesize', 'scriptsize', 'large', 'Large', 'normalsize', 'resizebox{}{!}{}',
  'frametitle{}', 'pause', 'onslide', 'only', 'alert{}', 'column{}', 'framesubtitle{}',
];
const ENVS = ['figure', 'table', 'tabular', 'equation', 'equation*', 'align', 'align*', 'itemize', 'enumerate', 'description',
  'center', 'abstract', 'frame', 'columns', 'column', 'minipage', 'subfigure', 'threeparttable', 'tablenotes', 'proof',
  'theorem', 'lemma', 'proposition', 'definition', 'remark', 'gather', 'multline', 'cases', 'pmatrix', 'bmatrix', 'quote', 'verbatim', 'landscape'];

const TRIGGER = /\\(includegraphics|includepdf|input|include|subfile|bibliography|addbibresource|ref|eqref|cref|Cref|autoref|pageref|vref|nameref|cite[a-zA-Z]*|nocite|begin|end|href|url)\*?(\[[^\]]*\])*(\{[^}]*)?$/;

function latexCompletions(getProjectData) {
  return (ctx) => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const before = line.text.slice(0, ctx.pos - line.from);
    // dentro de un argumento: \ref{, \cite{, \includegraphics{, \input{, \begin{
    const arg = before.match(/\\([a-zA-Z]+)\*?(?:\[[^\]]*\])*\{([^}]*)$/);
    if (arg) {
      const [, cmd, typed] = arg;
      const lastComma = typed.lastIndexOf(',');
      const from = ctx.pos - (typed.length - (lastComma + 1));
      const data = getProjectData();
      let options = null;
      if (/^(ref|eqref|cref|Cref|pageref|autoref|vref|nameref|labelcref)$/.test(cmd)) options = data.labels.map((l) => ({ label: l.label, detail: l.file, type: 'variable' }));
      else if (/cite|^nocite$/i.test(cmd)) options = data.citations.map((c) => ({ label: c.key, detail: c.title, type: 'text' }));
      else if (cmd === 'includegraphics' || cmd === 'includepdf') options = data.images.map((f) => ({ label: f, detail: /\//.test(f) ? '' : 'imagen', type: 'text' }));
      else if (cmd === 'href' || cmd === 'url') options = [...new Set(['https://', 'mailto:', ...(data.urls || [])])].map((u) => ({ label: u, detail: /^(https:\/\/|mailto:)$/.test(u) ? '' : 'ya usado', type: 'text' }));
      else if (/^(input|include|subfile)$/.test(cmd)) options = data.texFiles.map((f) => ({ label: f.replace(/\.tex$/, ''), type: 'text' }));
      else if (/^(begin|end)$/.test(cmd)) options = ENVS.map((e) => ({ label: e, type: 'keyword' }));
      else if (/^(bibliography|addbibresource)$/.test(cmd)) options = data.bibFiles.map((f) => ({ label: cmd === 'bibliography' ? f.replace(/\.bib$/, '') : f, type: 'text' }));
      if (options) return { from, options, validFor: /^[^,}]*$/ };
      return null;
    }
    const word = ctx.matchBefore(/\\[a-zA-Z]*/);
    if (!word || (word.from === word.to && !ctx.explicit)) return null;
    return {
      from: word.from,
      validFor: /^\\[a-zA-Z]*$/,
      options: [
        ...COMMANDS.map((c) => ({ label: '\\' + c.replace(/\{.*$|\[.*$/, ''), apply: snippetApply('\\' + c), detail: c.includes('{') ? c.replace(/^[a-zA-Z*]+/, '') : '', type: 'keyword' })),
        ...ENVS.map((e) => ({ label: '\\begin{' + e + '}', apply: envApply(e), type: 'class', detail: 'entorno', boost: -1 })),
      ],
    };
  };
}

function snippetApply(text) {
  return (view, _c, from, to) => {
    const i = text.indexOf('{}');
    const ins = text;
    view.dispatch({ changes: { from, to, insert: ins }, selection: { anchor: from + (i >= 0 ? i + 1 : ins.length) } });
  };
}
function envApply(env) {
  return (view, _c, from, to) => {
    const line = view.state.doc.lineAt(from);
    const indent = line.text.match(/^\s*/)[0];
    const body = env === 'figure'
      ? `\\begin{figure}[htbp]\n${indent}  \\centering\n${indent}  \\includegraphics[width=\\linewidth]{}\n${indent}  \\caption{}\n${indent}  \\label{fig:}\n${indent}\\end{figure}`
      : env === 'table'
        ? `\\begin{table}[htbp]\n${indent}  \\centering\n${indent}  \\caption{}\n${indent}  \\label{tab:}\n${indent}  \\begin{tabular}{lcc}\n${indent}    \\toprule\n${indent}     &  &  \\\\\n${indent}    \\midrule\n${indent}     &  &  \\\\\n${indent}    \\bottomrule\n${indent}  \\end{tabular}\n${indent}\\end{table}`
        : /itemize|enumerate/.test(env)
          ? `\\begin{${env}}\n${indent}  \\item \n${indent}\\end{${env}}`
          : `\\begin{${env}}\n${indent}  \n${indent}\\end{${env}}`;
    const cursor = env === 'figure' ? body.indexOf('{}') + 1 : /itemize|enumerate/.test(env) ? body.indexOf('\\item ') + 6 : body.indexOf('\n') + indent.length + 3;
    view.dispatch({ changes: { from, to, insert: body }, selection: { anchor: from + cursor } });
  };
}

// ---------------------------------------------------------------- insertar símbolos

/** ¿Está la posición dentro de una fórmula? Recorre el texto anterior contando $, \[ \] y entornos matemáticos. */
function inMath(before) {
  const src = before.replace(/(^|[^\\])%.*$/gm, '$1').slice(-20000);
  const re = /\\[[\]()]|\$\$|(?<!\\)\$|\\(begin|end)\{(?:equation|align|gather|multline|eqnarray|flalign|alignat)\*?\}|\\(begin|end)\{(?:displaymath|math)\}/g;
  let inline = false, display = false;
  for (const m of src.matchAll(re)) {
    const t = m[0];
    if (t === '\\[') display = true; else if (t === '\\]') display = false;
    else if (t === '\\(') inline = true; else if (t === '\\)') inline = false;
    else if (t === '$$') display = !display;
    else if (t === '$') inline = !inline;
    else if ((m[1] || m[2]) === 'begin') display = true; else display = false;
  }
  return inline || display;
}


/** Texto pegado tal cual, salvo saltos de línea raros (CRLF, U+2028) y la línea en blanco "fantasma" que algunas fuentes meten entre cada línea. */
function cleanPaste(raw) {
  const lines = [];
  let cur = '';
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '\r' || c === ' ' || c === ' ' || c === '\n') {
      if (c === '\r' && raw[i + 1] === '\n') i++;
      lines.push(cur); cur = '';
    } else cur += c;
  }
  lines.push(cur);
  // A, "", B, "", C…: todas las líneas intermedias vacías -> eran saltos duplicados
  const body = lines[lines.length - 1] === '' ? lines.slice(0, -1) : lines;
  if (body.length >= 3 && body.every((l, i) => (i % 2 === 1 ? l.trim() === '' : l.trim() !== ''))) {
    const kept = body.filter((_, i) => i % 2 === 0);
    return kept.join('\n') + (lines.length !== body.length ? '\n' : '');
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------- vista

export function createEditor({ onChange, onCursor, onSave, onCompile, onSyncToPdf, onDefinition, onContextMenu, getProjectData, onScroll, dark = false, fontSize = 14, wrap = true, smart = false }) {
  const themeC = new Compartment();
  const hlC = new Compartment();
  const wrapC = new Compartment();
  const langC = new Compartment();
  const roC = new Compartment();
  const smartC = new Compartment();
  const cfg = { dark, fontSize, wrap, smart };
  // ayudas de escritura: sangría al teclear, cierre automático de llaves y sangría al dar Enter
  const smartExt = (on) => on
    ? [indentOnInput(), closeBrackets(), keymap.of(closeBracketsKeymap)]
    : [Prec.high(keymap.of([{ key: 'Enter', run: insertNewlineKeepIndent }]))];

  const shared = () => [
    lineNumbers(), highlightActiveLineGutter(), highlightSpecialChars(), history(), foldGutter({ openText: '▾', closedText: '▸' }),
    drawSelection(), dropCursor(), EditorState.allowMultipleSelections.of(true), bracketMatching(), smartC.of(smartExt(cfg.smart)),
    autocompletion({ override: [latexCompletions(getProjectData)], icons: false, activateOnTyping: true }),
    // al abrir la llave de \includegraphics{, \input{, \ref{, \cite{… se ofrecen enseguida las opciones
    EditorView.inputHandler.of((v, from, _to, text) => {
      if (text !== '{' && text !== ',' && text !== '/') return false;
      const line = v.state.doc.lineAt(from);
      const before = line.text.slice(0, from - line.from);
      const open = text === '{' ? before : before.match(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])*\{[^}]*$/)?.[0];
      if (open && TRIGGER.test(open) && (text === '{' || !/^\\(begin|end)/.test(open))) setTimeout(() => startCompletion(v), 30);
      return false;
    }),
    rectangularSelection(), crosshairCursor(), highlightActiveLine(), highlightSelectionMatches(), search({ top: true }),
    indentUnit.of('  '),
    flashField, sectionField,
    keymap.of([
      { key: 'Mod-s', preventDefault: true, run: () => { onSave?.(); return true; } },
      { key: 'Mod-Enter', preventDefault: true, run: () => { onCompile?.(); return true; } },
      { key: 'Mod-/', run: toggleComment },
      { key: 'Mod-Alt-ArrowRight', run: () => { onSyncToPdf?.(); return true; } },
      { key: 'Mod-b', run: wrapWith('\\textbf{', '}') },
      { key: 'Mod-i', run: wrapWith('\\textit{', '}') },
      ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab,
    ]),
    themeC.of(baseTheme(dark, fontSize)),
    hlC.of(syntaxHighlighting(dark ? darkHL : lightHL)),
    wrapC.of(wrap ? EditorView.lineWrapping : []),
    roC.of(EditorState.readOnly.of(false)),
    EditorView.updateListener.of((u) => { if (u.docChanged) onChange?.(u); if (u.docChanged || u.selectionSet) onCursor?.(); }),
    EditorView.domEventHandlers({
      // Pegar siempre literal: exactamente el texto copiado, sin sangrías ni cambios
      paste: (e, v) => {
        const raw = e.clipboardData?.getData('text/plain');
        if (!raw) return false;
        e.preventDefault();
        const text = cleanPaste(raw);
        v.dispatch(v.state.changeByRange((r) => ({ changes: { from: r.from, to: r.to, insert: text }, range: EditorSelection.cursor(r.from + text.length) })), { scrollIntoView: true, userEvent: 'input.paste' });
        return true;
      },
      // Ctrl + clic: ir a la definición (\ref -> \label, \cite -> .bib, \input -> archivo)
      mousedown: (e, v) => {
        if (!(e.ctrlKey || e.metaKey) || e.button !== 0) return false;
        const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
        if (pos == null) return false;
        e.preventDefault();
        onDefinition?.(pos);
        return true;
      },
      contextmenu: (e, v) => {
        if (!onContextMenu) return false;
        e.preventDefault();
        onContextMenu(e, v.posAtCoords({ x: e.clientX, y: e.clientY }));
        return true;
      },
    }),
  ];

  const view = new EditorView({ state: EditorState.create({ doc: '', extensions: [shared(), langC.of([])] }) });
  view.scrollDOM.addEventListener('scroll', () => onScroll?.(), { passive: true });
  const states = new Map(); // path -> EditorState (conserva deshacer/rehacer por archivo)
  let currentPath = null;

  function wrapWith(a, b) {
    return (v) => {
      const changes = v.state.changeByRange((range) => ({
        changes: [{ from: range.from, insert: a }, { from: range.to, insert: b }],
        range: range.empty ? { anchor: range.from + a.length } : { anchor: range.from + a.length, head: range.to + a.length },
      }));
      v.dispatch(v.state.update(changes, { scrollIntoView: true }));
      return true;
    };
  }

  return {
    view,
    get path() { return currentPath; },
    open(path, text) {
      if (currentPath) states.set(currentPath, view.state);
      let st = states.get(path);
      if (!st) st = EditorState.create({ doc: text ?? '', extensions: [shared(), langC.of(languageFor(path))] });
      view.setState(st);
      // los estados guardados pueden tener otro tema/ajuste: aplicar los actuales
      view.dispatch({ effects: [themeC.reconfigure(baseTheme(cfg.dark, cfg.fontSize)), hlC.reconfigure(syntaxHighlighting(cfg.dark ? darkHL : lightHL)), wrapC.reconfigure(cfg.wrap ? EditorView.lineWrapping : []), smartC.reconfigure(smartExt(cfg.smart))] });
      currentPath = path;
      view.focus();
    },
    /** Reemplaza el contenido (cambio externo) conservando el cursor en lo posible. */
    replaceAll(path, text) {
      if (path !== currentPath) {
        const st = states.get(path);
        if (st) states.set(path, st.update({ changes: { from: 0, to: st.doc.length, insert: text } }).state);
        return;
      }
      const sel = view.state.selection.main.head;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: Math.min(sel, text.length) } });
    },
    textOf(path) {
      if (path === currentPath) return view.state.doc.toString();
      return states.get(path)?.doc.toString();
    },
    forget(path) { states.delete(path); if (currentPath === path) currentPath = null; },
    rename(from, to) {
      if (states.has(from)) { states.set(to, states.get(from)); states.delete(from); }
      if (currentPath === from) currentPath = to;
    },
    detach() { if (currentPath) states.set(currentPath, view.state); currentPath = null; },
    /** Sombrea unas líneas un momento (destino de SyncTeX desde el PDF). */
    flash(fromLine, toLine = fromLine) {
      const doc = view.state.doc;
      const marks = [];
      for (let n = Math.max(1, fromLine); n <= Math.min(doc.lines, toLine); n++) marks.push(flashMark.range(doc.line(n).from));
      view.dispatch({ effects: flashEffect.of(Decoration.set(marks)) });
      clearTimeout(this._flashT);
      this._flashT = setTimeout(() => view.dispatch({ effects: flashEffect.of(Decoration.none) }), 1600);
    },
    goTo(line, column = 0, y = 'center') {
      const l = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines)));
      const pos = Math.min(l.from + column, l.to);
      view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, y === 'start' ? { y: 'start', yMargin: 12 } : { y: 'center' }) });
      view.focus();
    },
    cursor() {
      const head = view.state.selection.main.head;
      const l = view.state.doc.lineAt(head);
      return { line: l.number, column: head - l.from };
    },
    setTheme(darkMode, size) {
      cfg.dark = darkMode; cfg.fontSize = size;
      view.dispatch({ effects: [themeC.reconfigure(baseTheme(darkMode, size)), hlC.reconfigure(syntaxHighlighting(darkMode ? darkHL : lightHL))] });
    },
    setWrap(on) { cfg.wrap = on; view.dispatch({ effects: wrapC.reconfigure(on ? EditorView.lineWrapping : []) }); },
    setSmart(on) { cfg.smart = on; view.dispatch({ effects: smartC.reconfigure(smartExt(on)) }); },
    /** Línea (1-based) que está arriba del todo en la vista, un poco hacia dentro. */
    topLine() {
      const sd = view.scrollDOM;
      if (sd.scrollHeight > sd.clientHeight + 10 && sd.scrollTop + sd.clientHeight >= sd.scrollHeight - 3) return view.state.doc.lines;
      const b = view.lineBlockAtHeight(sd.scrollTop + 24 - view.documentPadding.top);
      return view.state.doc.lineAt(Math.min(b.from, view.state.doc.length)).number;
    },
    /** Sombrea las líneas de la sección actual (from..to, 1-based) o la quita con null. */
    setSection(fromLine, toLine) {
      const doc = view.state.doc;
      let deco = Decoration.none;
      if (fromLine) {
        const marks = [];
        for (let n = Math.max(1, fromLine); n <= Math.min(doc.lines, toLine); n++) marks.push(sectionMark.range(doc.line(n).from));
        deco = Decoration.set(marks);
      }
      view.dispatch({ effects: sectionEffect.of(deco) });
    },
    focus() { view.focus(); },
    /**
     * Escribe un símbolo o plantilla en el cursor. ‸ marca dónde queda el cursor; la selección,
     * si hay, entra en ese hueco. Si el símbolo es matemático y el cursor está en texto normal,
     * lo envuelve en $…$ (o \[…\] si es un bloque).
     */
    insert(text, { math = false, block = false, wrap = false } = {}) {
      const sel = view.state.selection.main;
      const doc = view.state.doc;
      const picked = doc.sliceString(sel.from, sel.to);
      let body = text;
      let at = body.indexOf('‸');
      body = body.replace('‸', picked);
      at = at < 0 ? body.length : at + picked.length;
      if (!block && /\\[a-zA-Z]+$/.test(body) && /[a-zA-Z]/.test(doc.sliceString(sel.to, sel.to + 1))) { body += ' '; }
      if ((math || wrap) && !block && !inMath(doc.sliceString(0, sel.from))) {
        const multi = body.includes('\n');
        const [a, b] = multi ? ['\\[\n', '\n\\]'] : ['$', '$'];
        body = a + body + b; at += a.length;
      }
      view.dispatch({ changes: { from: sel.from, to: sel.to, insert: body }, selection: { anchor: sel.from + at }, scrollIntoView: true });
      view.focus();
    },
    /** Comandos de la barra de formato y del menú contextual. */
    exec(name) {
      const run = COMMANDS_EXEC[name];
      if (!run) return false;
      run(view);
      view.focus();
      return true;
    },
    /** Posición del documento bajo unas coordenadas de pantalla (para el clic derecho). */
    posAt(x, y) { return view.posAtCoords({ x, y }); },
    /** Si hay una selección, conserva el cursor; si no, lo pone donde se hizo clic. */
    placeCursor(pos) {
      const sel = view.state.selection.main;
      if (pos == null || (!sel.empty && pos >= sel.from && pos <= sel.to)) return;
      view.dispatch({ selection: { anchor: pos } });
    },
    hasSelection() { return !view.state.selection.main.empty; },
    selectedText() { const s = view.state.selection.main; return view.state.sliceDoc(s.from, s.to); },
    /** El comando LaTeX con argumento bajo una posición: {cmd: 'ref', arg: 'fig:x'} */
    commandAt(pos) {
      const line = view.state.doc.lineAt(pos);
      const re = /\\([a-zA-Z]+)\*?(?:\[[^\]]*\])*\{([^}]*)\}/g;
      let m;
      while ((m = re.exec(line.text))) {
        const from = line.from + m.index, to = from + m[0].length;
        if (pos >= from && pos <= to) {
          // dentro de \cite{a,b,c}: la clave bajo el cursor
          const argStart = to - 1 - m[2].length;
          let arg = m[2];
          if (arg.includes(',') && pos >= argStart) {
            let acc = argStart;
            for (const part of m[2].split(',')) { if (pos <= acc + part.length) { arg = part; break; } acc += part.length + 1; }
          }
          return { cmd: m[1], arg: arg.trim() };
        }
      }
      return null;
    },
    /** Busca un texto y pone el cursor ahí (para saltar a \label{...} o a una entrada del .bib). */
    find(text) {
      const i = view.state.doc.toString().indexOf(text);
      if (i < 0) return false;
      view.dispatch({ selection: { anchor: i, head: i + text.length }, effects: EditorView.scrollIntoView(i, { y: 'center' }) });
      view.focus();
      return true;
    },
  };
}

// ---------------------------------------------------------------- comandos de formato

function wrapCmd(before, after, placeholder = '') {
  return (view) => {
    const changes = view.state.changeByRange((range) => {
      const text = view.state.sliceDoc(range.from, range.to) || placeholder;
      const insert = before + text + after;
      return {
        changes: { from: range.from, to: range.to, insert },
        range: range.empty && !placeholder
          ? EditorSelection.cursor(range.from + before.length)
          : EditorSelection.range(range.from + before.length, range.from + before.length + text.length),
      };
    });
    view.dispatch(view.state.update(changes, { scrollIntoView: true, userEvent: 'input' }));
  };
}
function lineCmd(prefix) {
  return (view) => {
    const line = view.state.doc.lineAt(view.state.selection.main.from);
    const content = line.text.replace(/^\\(section|subsection|subsubsection|paragraph|chapter)\*?\{(.*)\}\s*$/, '$2');
    const insert = prefix + '{' + content + '}';
    view.dispatch({ changes: { from: line.from, to: line.to, insert }, selection: { anchor: line.from + insert.length - 1 } });
  };
}
function blockCmd(body, cursorMarker = '§') {
  return (view) => {
    const sel = view.state.selection.main;
    const line = view.state.doc.lineAt(sel.from);
    const indent = line.text.match(/^\s*/)[0];
    const selected = view.state.sliceDoc(sel.from, sel.to);
    let text = body.replace(/\n/g, '\n' + indent).replace('%SEL%', selected);
    const at = text.indexOf(cursorMarker);
    text = text.replace(cursorMarker, '');
    const lead = line.text.trim() && sel.from === line.to ? '\n' + indent : '';
    view.dispatch({ changes: { from: sel.from, to: sel.to, insert: lead + text }, selection: { anchor: sel.from + lead.length + (at < 0 ? text.length : at) }, scrollIntoView: true });
  };
}
function listCmd(env) {
  return (view) => {
    const sel = view.state.selection.main;
    const text = view.state.sliceDoc(sel.from, sel.to);
    if (text.includes('\n')) {
      const items = text.split('\n').filter((l) => l.trim()).map((l) => '  \\item ' + l.trim()).join('\n');
      view.dispatch({ changes: { from: sel.from, to: sel.to, insert: `\\begin{${env}}\n${items}\n\\end{${env}}` } });
    } else blockCmd(`\\begin{${env}}\n  \\item §%SEL%\n\\end{${env}}`)(view);
  };
}

const COMMANDS_EXEC = {
  bold: wrapCmd('\\textbf{', '}'),
  italic: wrapCmd('\\textit{', '}'),
  emph: wrapCmd('\\emph{', '}'),
  underline: wrapCmd('\\underline{', '}'),
  mono: wrapCmd('\\texttt{', '}'),
  inlineMath: wrapCmd('$', '$'),
  displayMath: blockCmd('\\begin{equation}\n  §%SEL%\n  \\label{eq:}\n\\end{equation}'),
  section: lineCmd('\\section'),
  subsection: lineCmd('\\subsection'),
  subsubsection: lineCmd('\\subsubsection'),
  paragraph: lineCmd('\\paragraph'),
  itemize: listCmd('itemize'),
  enumerate: listCmd('enumerate'),
  ref: wrapCmd('\\ref{', '}'),
  cite: wrapCmd('\\cite{', '}'),
  href: wrapCmd('\\href{https://}{', '}'),
  footnote: wrapCmd('\\footnote{', '}'),
  figure: blockCmd('\\begin{figure}[htbp]\n  \\centering\n  \\includegraphics[width=\\linewidth]{§}\n  \\caption{}\n  \\label{fig:}\n\\end{figure}'),
  table: blockCmd('\\begin{table}[htbp]\n  \\centering\n  \\caption{§}\n  \\label{tab:}\n  \\begin{tabular}{lcc}\n    \\toprule\n     &  &  \\\\\n    \\midrule\n     &  &  \\\\\n    \\bottomrule\n  \\end{tabular}\n\\end{table}'),
  comment: (view) => toggleComment(view),
  selectAll: (view) => view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } }),
  search: (view) => openSearchPanel(view),
};
