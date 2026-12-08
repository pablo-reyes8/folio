// Lector del .log de LaTeX: errores, advertencias y avisos de cajas, con archivo y línea.
// Inspirado en el LatexParser del frontend de Overleaf, en versión compacta.
const path = require('path');

function toProjectPath(file, { buildRoot, mainDir }) {
  if (!file) return null;
  let f = file.trim().replace(/^"|"$/g, '');
  const absPath = path.isAbsolute(f) ? path.normalize(f) : path.resolve(mainDir, f);
  const rel = path.relative(buildRoot, absPath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null; // archivo del sistema (paquetes)
  return rel.split(path.sep).join('/');
}

const FILE_OPEN = /\((\.{0,2}[\\/]?(?:[A-Za-z]:)?[^()\s"{}]*?\.(?:tex|sty|cls|cfg|def|clo|fd|bbl|aux|toc|lof|lot|out|ltx|bib|tikz|pgf|code\.tex)|"[^"]+\.tex")/g;

function parseLog(log, opts) {
  const errors = [];
  const warnings = [];
  const typesetting = [];
  if (!log) return { errors, warnings, typesetting };
  const lines = log.split(/\r?\n/);
  const stack = [];
  const current = () => {
    for (let i = stack.length - 1; i >= 0; i--) { const p = toProjectPath(stack[i], opts); if (p) return p; }
    return null;
  };

  const seen = new Set();
  const push = (list, item) => {
    const key = `${item.level}|${item.file}|${item.line}|${item.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    list.push(item);
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Error con -file-line-error:  ./main.tex:23: Undefined control sequence.
    const fle = line.match(/^((?:[A-Za-z]:)?[^:]+\.(?:tex|sty|cls|bbl|ltx|aux)):(\d+): (.*)$/);
    if (fle) {
      // contexto: hasta la línea "l.N ..." y la siguiente (dónde se cortó), sin el texto de ayuda de TeX
      const ctx = [];
      for (let j = i + 1; j < Math.min(lines.length, i + 10); j++) {
        if (lines[j].trim() === '' && ctx.length) break;
        ctx.push(lines[j]);
        if (/^l\.\d+/.test(lines[j])) { if (lines[j + 1]?.trim()) ctx.push(lines[j + 1]); break; }
      }
      push(errors, { level: 'error', file: toProjectPath(fle[1], opts), line: +fle[2], message: fle[3].trim(), context: ctx.join('\n') });
      continue;
    }
    // Error clásico:  ! LaTeX Error: ...   (con l.23 más abajo)
    if (line.startsWith('! ')) {
      const ctx = [];
      let ln = null;
      for (let j = i + 1; j < Math.min(lines.length, i + 12); j++) {
        const m = lines[j].match(/^l\.(\d+)/);
        if (m) { ln = +m[1]; ctx.push(lines[j]); break; }
        ctx.push(lines[j]);
      }
      push(errors, { level: 'error', file: current(), line: ln, message: line.slice(2).trim(), context: ctx.join('\n') });
      continue;
    }
    // Advertencias de LaTeX / paquetes (pueden seguir en las líneas siguientes)
    const w = line.match(/^(?:LaTeX|Package ([\w-]+)|Class ([\w-]+)|LaTeX Font) Warning: (.*)$/);
    if (w) {
      let msg = w[3];
      const pkg = w[1] || w[2];
      for (let j = i + 1; j < lines.length; j++) {
        const cont = lines[j];
        if (pkg && cont.startsWith(`(${pkg})`)) { msg += ' ' + cont.replace(`(${pkg})`, '').trim(); continue; }
        if (!pkg && cont && /^\s{2,}/.test(cont) === false && !/^(LaTeX|Package|Class|Overfull|Underfull|\(|\)|<|\[)/.test(cont) && cont.length && msg.length < 400 && !/\.$/.test(msg)) { msg += ' ' + cont.trim(); continue; }
        break;
      }
      if (/^LaTeX Font/.test(line)) continue; // sustituciones de fuentes: ruido
      const ln = msg.match(/on input line (\d+)/)?.[1];
      push(warnings, { level: 'warning', file: current(), line: ln ? +ln : null, message: (pkg ? `${pkg}: ` : '') + msg.trim() });
      continue;
    }
    const box = line.match(/^(Overfull|Underfull) \\[hv]box (.*?)(?:in paragraph |in alignment |detected )?at lines? (\d+)/);
    if (box) {
      push(typesetting, { level: 'typesetting', file: current(), line: +box[3], message: `${box[1]} ${line.includes('\\hbox') ? '\\hbox' : '\\vbox'} ${box[2].trim()}` });
    }

    // Seguimiento aproximado del archivo actual por paréntesis
    let m;
    FILE_OPEN.lastIndex = 0;
    let consumed = 0;
    while ((m = FILE_OPEN.exec(line))) {
      const before = line.slice(consumed, m.index);
      for (const ch of before) if (ch === ')' && stack.length) stack.pop();
      stack.push(m[1]);
      consumed = m.index + m[0].length;
    }
    for (const ch of line.slice(consumed)) {
      if (ch === ')' && stack.length) stack.pop();
      else if (ch === '(') stack.push('');
    }
  }

  // "Missing $" y similares también salen como '!'; evitar duplicar errores que ya vinieron con -file-line-error
  const dedup = [];
  const realErrors = errors.filter((e) => !/^(Emergency stop|==> Fatal error occurred)/.test(e.message));
  for (const e of realErrors.length ? realErrors : errors) {
    if (!e.file && dedup.some((d) => d.message === e.message)) continue;
    dedup.push(e);
  }
  return { errors: dedup, warnings, typesetting };
}

/** Advertencias/errores de BibTeX (.blg). */
function parseBlg(blg) {
  const out = [];
  if (!blg) return out;
  for (const line of blg.split(/\r?\n/)) {
    let m;
    if ((m = line.match(/^Warning--(.*)$/))) out.push({ level: 'warning', file: null, line: null, message: 'BibTeX: ' + m[1] });
    else if ((m = line.match(/^I (couldn't open .*|found no .*)$/))) out.push({ level: 'error', file: null, line: null, message: 'BibTeX: I ' + m[1] });
    else if ((m = line.match(/^(.*)---line (\d+) of file (.*)$/))) out.push({ level: 'error', file: m[3].trim(), line: +m[2], message: 'BibTeX: ' + m[1] });
  }
  return out;
}

module.exports = { parseLog, parseBlg };
