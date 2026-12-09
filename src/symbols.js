// Panel de símbolos y ecuaciones: se ve el símbolo, se lee su comando y un clic lo escribe.
import { h, clear } from './lib/dom.js';

// [comando, símbolo]. Los comandos de las letras griegas son iguales en español.
const G = (list) => list.map(([c, g]) => ['\\' + c, g]);

const GROUPS = [
  { id: 'lower', label: 'Griegas minúsculas', math: true, items: G([
    ['alpha', 'α'], ['beta', 'β'], ['gamma', 'γ'], ['delta', 'δ'], ['epsilon', 'ϵ'], ['varepsilon', 'ε'], ['zeta', 'ζ'], ['eta', 'η'],
    ['theta', 'θ'], ['vartheta', 'ϑ'], ['iota', 'ι'], ['kappa', 'κ'], ['lambda', 'λ'], ['mu', 'μ'], ['nu', 'ν'], ['xi', 'ξ'],
    ['pi', 'π'], ['varpi', 'ϖ'], ['rho', 'ρ'], ['varrho', 'ϱ'], ['sigma', 'σ'], ['varsigma', 'ς'], ['tau', 'τ'], ['upsilon', 'υ'],
    ['phi', 'ϕ'], ['varphi', 'φ'], ['chi', 'χ'], ['psi', 'ψ'], ['omega', 'ω']]) },
  { id: 'upper', label: 'Griegas mayúsculas', math: true, items: G([
    ['Gamma', 'Γ'], ['Delta', 'Δ'], ['Theta', 'Θ'], ['Lambda', 'Λ'], ['Xi', 'Ξ'], ['Pi', 'Π'], ['Sigma', 'Σ'], ['Upsilon', 'Υ'],
    ['Phi', 'Φ'], ['Psi', 'Ψ'], ['Omega', 'Ω']]) },
  { id: 'ops', label: 'Operadores', math: true, items: G([
    ['pm', '±'], ['mp', '∓'], ['times', '×'], ['div', '÷'], ['cdot', '⋅'], ['ast', '∗'], ['star', '⋆'], ['circ', '∘'], ['bullet', '•'],
    ['oplus', '⊕'], ['ominus', '⊖'], ['otimes', '⊗'], ['odot', '⊙'], ['cap', '∩'], ['cup', '∪'], ['wedge', '∧'], ['vee', '∨'],
    ['setminus', '∖'], ['sum', '∑'], ['prod', '∏'], ['int', '∫'], ['iint', '∬'], ['oint', '∮'], ['partial', '∂'], ['nabla', '∇'], ['sqrt{}', '√']]) },
  { id: 'rel', label: 'Relaciones', math: true, items: G([
    ['leq', '≤'], ['geq', '≥'], ['neq', '≠'], ['approx', '≈'], ['equiv', '≡'], ['sim', '∼'], ['simeq', '≃'], ['cong', '≅'], ['propto', '∝'],
    ['ll', '≪'], ['gg', '≫'], ['prec', '≺'], ['succ', '≻'], ['subset', '⊂'], ['subseteq', '⊆'], ['supset', '⊃'], ['supseteq', '⊇'],
    ['in', '∈'], ['notin', '∉'], ['ni', '∋'], ['perp', '⊥'], ['parallel', '∥'], ['mid', '∣'], ['to', '→']]) },
  { id: 'arrows', label: 'Flechas', math: true, items: G([
    ['to', '→'], ['leftarrow', '←'], ['leftrightarrow', '↔'], ['Rightarrow', '⇒'], ['Leftarrow', '⇐'], ['Leftrightarrow', '⇔'],
    ['mapsto', '↦'], ['uparrow', '↑'], ['downarrow', '↓'], ['longrightarrow', '⟶'], ['longleftarrow', '⟵'], ['implies', '⟹'], ['iff', '⟺'],
    ['hookrightarrow', '↪'], ['nearrow', '↗'], ['searrow', '↘']]) },
  { id: 'logic', label: 'Lógica y varios', math: true, items: G([
    ['forall', '∀'], ['exists', '∃'], ['nexists', '∄'], ['neg', '¬'], ['emptyset', '∅'], ['infty', '∞'], ['aleph', 'ℵ'], ['hbar', 'ℏ'],
    ['ell', 'ℓ'], ['Re', 'ℜ'], ['Im', 'ℑ'], ['wp', '℘'], ['top', '⊤'], ['angle', '∠'], ['triangle', '△'], ['therefore', '∴'],
    ['because', '∵'], ['ldots', '…'], ['cdots', '⋯'], ['vdots', '⋮'], ['ddots', '⋱'], ['prime', '′'], ['dagger', '†'], ['ddagger', '‡']]) },
  { id: 'letters', label: 'Letras especiales', math: true, items: [
    ['\\mathbb{R}', 'ℝ'], ['\\mathbb{N}', 'ℕ'], ['\\mathbb{Z}', 'ℤ'], ['\\mathbb{Q}', 'ℚ'], ['\\mathbb{C}', 'ℂ'], ['\\mathbb{E}', '𝔼'], ['\\mathbb{P}', 'ℙ'], ['\\mathbb{1}', '𝟙'],
    ['\\mathcal{L}', 'ℒ'], ['\\mathcal{F}', 'ℱ'], ['\\mathcal{N}', '𝒩'], ['\\mathcal{O}', '𝒪'], ['\\mathcal{H}', 'ℋ'], ['\\mathcal{D}', '𝒟'], ['\\mathcal{X}', '𝒳'], ['\\mathcal{Y}', '𝒴']] },
  { id: 'funcs', label: 'Funciones', math: true, items: G(['sin', 'cos', 'tan', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'log', 'ln', 'exp', 'lim', 'max', 'min', 'sup', 'inf', 'arg', 'det', 'dim', 'ker', 'gcd', 'Pr', 'deg'].map((f) => [f, f])) },
  // plantillas: ‸ marca dónde queda el cursor. block: ocupa su propio renglón; wrap: necesita modo matemático
  { id: 'eq', label: 'Ecuaciones', templates: true, items: [
    ['\\frac{‸}{}', 'a⁄b', 'fracción'], ['\\sqrt{‸}', '√x', 'raíz'], ['\\sqrt[n]{‸}', 'ⁿ√x', 'raíz n'], ['_{‸}', 'xₙ', 'subíndice'], ['^{‸}', 'xⁿ', 'potencia'],
    ['\\sum_{i=1}^{n} ‸', 'Σ', 'suma'], ['\\prod_{i=1}^{n} ‸', 'Π', 'producto'], ['\\int_{a}^{b} ‸\\, dx', '∫', 'integral'], ['\\lim_{x \\to \\infty} ‸', 'lim', 'límite'],
    ['\\frac{\\partial ‸}{\\partial x}', '∂/∂x', 'derivada parcial'], ['\\binom{‸}{}', '(ⁿₖ)', 'binomial'], ['\\left( ‸ \\right)', '( )', 'paréntesis'],
    ['\\left[ ‸ \\right]', '[ ]', 'corchetes'], ['\\left\\{ ‸ \\right\\}', '{ }', 'llaves'], ['\\left| ‸ \\right|', '| |', 'valor absoluto'], ['\\left\\| ‸ \\right\\|', '‖ ‖', 'norma'],
    ['\\hat{‸}', 'x̂', 'sombrero'], ['\\bar{‸}', 'x̄', 'barra'], ['\\tilde{‸}', 'x̃', 'tilde'], ['\\vec{‸}', 'x⃗', 'vector'], ['\\dot{‸}', 'ẋ', 'punto'], ['\\overline{‸}', 'x̅', 'línea arriba'],
    ['\\underbrace{‸}_{}', '⏟', 'llave abajo'], ['\\text{‸}', 'abc', 'texto'], ['\\mathbf{‸}', '𝐱', 'negrita'], ['\\boldsymbol{‸}', '𝜷', 'símbolo en negrita'],
    ['\\mathbb{E}\\left[ ‸ \\right]', '𝔼[ ]', 'esperanza'], ['\\Pr\\left( ‸ \\right)', 'Pr( )', 'probabilidad'],
    ['\\begin{pmatrix}\n  ‸ &  \\\\\n   &  \n\\end{pmatrix}', '(▦)', 'matriz 2×2', 'wrap'],
    ['\\begin{cases}\n  ‸ & \\text{si } \\\\\n   & \\text{si } \n\\end{cases}', '{▤', 'por casos', 'wrap'],
    ['\\begin{equation}\n  ‸\n  \\label{eq:}\n\\end{equation}', '(1)', 'ecuación numerada', 'block'],
    ['\\begin{equation*}\n  ‸\n\\end{equation*}', '═', 'ecuación sin número', 'block'],
    ['\\begin{align}\n  ‸ &=  \\\\\n   &= \n\\end{align}', '=\n=', 'alinear (align)', 'block'],
    ['\\begin{align*}\n  ‸ &=  \\\\\n   &= \n\\end{align*}', '=\n=', 'alinear sin número', 'block'],
    ['\\begin{gather}\n  ‸ \\\\\n  \n\\end{gather}', '≡', 'varias líneas', 'block'],
  ] },
];

export function createSymbolPanel({ onInsert, onClose }) {
  let active = GROUPS[0].id;
  let query = '';
  const tabs = h('div.sym-tabs');
  const grid = h('div.sym-grid');
  const hint = h('div.sym-hint');
  const search = h('input.sym-search', { placeholder: 'Buscar: lambda, flecha, ≤…', spellcheck: false, oninput: (e) => { query = e.target.value.trim().toLowerCase(); draw(); } });
  const el = h('div.sym-panel', { role: 'dialog', 'aria-label': 'Símbolos y ecuaciones' }, search, tabs, grid, hint);
  // no quitarle el foco al editor al hacer clic en el panel (salvo en el buscador)
  el.addEventListener('mousedown', (e) => { if (e.target !== search) e.preventDefault(); });

  function cell(g, [cmd, glyph, name, kind]) {
    const tpl = !!g.templates;
    const shown = tpl ? name : cmd.replace(/\{.*$/, '');
    const b = h(`button.sym-cell${tpl ? '.tpl' : ''}`, {
      type: 'button', title: tpl ? cmd.replace('‸', '').replace(/\n\s*/g, ' ') : cmd,
      onmouseenter: () => { hint.textContent = tpl ? cmd.replace('‸', '').replace(/\n\s*/g, ' ') : cmd; },
      onclick: () => onInsert(cmd, { math: g.math, block: kind === 'block', wrap: kind === 'wrap' || (tpl && kind !== 'block') }),
    }, h('span.sym-glyph', glyph), h('span.sym-cmd', shown));
    return b;
  }

  function draw() {
    clear(tabs);
    if (!query) {
      for (const g of GROUPS) tabs.append(h(`button.sym-tab${g.id === active ? '.on' : ''}`, { type: 'button', onclick: () => { active = g.id; grid.scrollTop = 0; draw(); } }, g.label));
    }
    clear(grid);
    const groups = query ? GROUPS : GROUPS.filter((g) => g.id === active);
    let n = 0;
    for (const g of groups) {
      const items = query ? g.items.filter(([c, gl, name]) => (c + ' ' + gl + ' ' + (name || '')).toLowerCase().includes(query)) : g.items;
      if (!items.length) continue;
      if (query) grid.append(h('div.sym-sep', g.label));
      grid.append(h(`div.sym-cells${g.templates ? '.wide' : ''}`, items.map((it) => cell(g, it))));
      n += items.length;
    }
    if (!n) grid.append(h('div.sym-none', 'Nada con ese nombre'));
    hint.textContent = query ? `${n} resultados` : 'Clic para escribir el comando en el editor';
  }
  draw();
  setTimeout(() => search.focus(), 0);
  return { el, search, destroy: () => onClose?.() };
}
