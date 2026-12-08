// Estadísticas de un documento LaTeX, al estilo de texcount: palabras del texto (sin comandos,
// sin matemática, sin comentarios), ecuaciones, figuras, tablas, citas, secciones…
// Sigue \input / \include / \subfile desde el archivo principal.

const TEXT_ARG_CMDS = new Set(['textbf', 'textit', 'emph', 'underline', 'textsc', 'textsf', 'textrm', 'texttt', 'textsl', 'textup', 'mbox', 'text',
  'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph', 'chapter', 'part', 'caption', 'footnote', 'title', 'author', 'item',
  'frametitle', 'framesubtitle', 'alert', 'textcolor', 'href', 'hl', 'enquote', 'small', 'large']);
const MATH_ENVS = ['equation', 'equation\\*', 'align', 'align\\*', 'gather', 'gather\\*', 'multline', 'multline\\*', 'eqnarray', 'eqnarray\\*', 'displaymath', 'flalign', 'flalign\\*', 'alignat', 'alignat\\*', 'math'];
const SKIP_ENVS = ['tabular', 'tabular\\*', 'tabularx', 'longtable', 'tikzpicture', 'verbatim', 'lstlisting', 'minted', 'comment', 'thebibliography', 'axis'];

function stripComments(src) {
  return src.replace(/(^|[^\\])%.*$/gm, '$1');
}

function countMatches(src, re) {
  return (src.match(re) || []).length;
}

/** Palabras del texto corrido de un fragmento LaTeX (sin la matemática ni los comandos). */
export function countWords(src) {
  let s = src;
  for (const env of [...MATH_ENVS, ...SKIP_ENVS]) s = s.replace(new RegExp(`\\\\begin\\{${env}\\}[\\s\\S]*?\\\\end\\{${env}\\}`, 'g'), ' ');
  s = s.replace(/\\\[[\s\S]*?\\\]/g, ' ').replace(/\$\$[\s\S]*?\$\$/g, ' ').replace(/\\\([\s\S]*?\\\)/g, ' ').replace(/\$[^$]*\$/g, ' ');
  // comandos: los de texto conservan su contenido; el resto se va con sus argumentos
  s = s.replace(/\\([a-zA-Z]+)\*?((?:\[[^\]]*\])*)((?:\{[^{}]*\})*)/g, (_m, cmd, _opt, args) => (TEXT_ARG_CMDS.has(cmd) ? ' ' + args.replace(/[{}]/g, ' ') + ' ' : ' '));
  s = s.replace(/\\[^a-zA-Z]/g, ' ').replace(/[{}&~^_]/g, ' ');
  return (s.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) || []).filter((w) => /\p{L}/u.test(w) || w.length > 1).length;
}

/**
 * readFile(path) -> Promise<string>. files: lista de rutas del proyecto.
 * Devuelve { words, chars, equations, inlineMath, figures, tables, citations, uniqueCitations, labels, refs, footnotes, sections: [{title, level, words}], files }
 */
export async function computeStats({ mainFile, files, readFile }) {
  const texFiles = new Set(files.filter((f) => f.endsWith('.tex')));
  const mainDir = mainFile.includes('/') ? mainFile.slice(0, mainFile.lastIndexOf('/')) : '';
  const seen = new Set();
  const parts = [];

  const resolve = (arg) => {
    const clean = arg.trim().replace(/^\.\//, '');
    for (const cand of [mainDir ? `${mainDir}/${clean}` : clean, clean]) {
      if (texFiles.has(cand)) return cand;
      if (texFiles.has(cand + '.tex')) return cand + '.tex';
    }
    return null;
  };

  async function visit(path, isMain) {
    if (seen.has(path) || seen.size > 200) return;
    seen.add(path);
    let src = stripComments(await readFile(path).catch(() => ''));
    if (isMain) {
      const i = src.indexOf('\\begin{document}');
      if (i >= 0) src = src.slice(i + '\\begin{document}'.length);
      src = src.split('\\end{document}')[0];
    }
    // expandir \input en orden, para que las secciones queden en su lugar
    const re = /\\(input|include|subfile)\s*\{([^}]+)\}/g;
    let last = 0, m;
    while ((m = re.exec(src))) {
      parts.push(src.slice(last, m.index));
      const target = resolve(m[2]);
      if (target) await visit(target, false);
      last = m.index + m[0].length;
    }
    parts.push(src.slice(last));
  }
  await visit(mainFile, true);
  const body = parts.join('\n');

  const cites = [];
  for (const m of body.matchAll(/\\[a-zA-Z]*cite[a-zA-Z]*\*?(?:\[[^\]]*\])*\{([^}]*)\}/g)) for (const k of m[1].split(',')) if (k.trim()) cites.push(k.trim());

  // secciones con sus palabras
  const sections = [];
  const secRe = /\\(part|chapter|section|subsection|subsubsection)\*?\s*(?:\[[^\]]*\])?\{((?:[^{}]|\{[^{}]*\})*)\}/g;
  let prev = { title: 'Antes de la primera sección', level: 0, start: 0 };
  const levels = { part: 0, chapter: 0, section: 1, subsection: 2, subsubsection: 3 };
  for (const m of body.matchAll(secRe)) {
    sections.push({ ...prev, words: countWords(body.slice(prev.start, m.index)) });
    prev = { title: m[2].replace(/\\[a-zA-Z]+\*?/g, '').replace(/[{}$]/g, '').trim(), level: levels[m[1]], start: m.index + m[0].length };
  }
  sections.push({ ...prev, words: countWords(body.slice(prev.start)) });
  const cleanSections = sections.filter((s, i) => !(i === 0 && s.words < 15)).map(({ start, ...s }) => s);

  const mathEnvRe = new RegExp(`\\\\begin\\{(${MATH_ENVS.filter((e) => e !== 'math').join('|')})\\}`, 'g');
  return {
    words: countWords(body),
    chars: body.replace(/\\[a-zA-Z]+|[{}\s%]/g, '').length,
    equations: countMatches(body, mathEnvRe) + countMatches(body, /\\\[/g) + countMatches(body, /\$\$[^$]/g) / 2,
    inlineMath: countMatches(body.replace(/\$\$/g, ''), /\$[^$\n]+\$/g) + countMatches(body, /\\\(/g),
    figures: countMatches(body, /\\begin\{(figure|figure\*|subfigure|wrapfigure)\}/g),
    tables: countMatches(body, /\\begin\{(table|table\*|longtable)\}/g),
    images: countMatches(body, /\\includegraphics/g),
    citations: cites.length,
    uniqueCitations: new Set(cites).size,
    labels: countMatches(body, /\\label\{/g),
    refs: countMatches(body, /\\(ref|eqref|cref|Cref|autoref|pageref)\{/g),
    footnotes: countMatches(body, /\\footnote\{/g),
    frames: countMatches(body, /\\begin\{frame\}/g),
    sections: cleanSections,
    files: [...seen],
  };
}
