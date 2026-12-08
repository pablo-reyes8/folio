// Componentes base: avisos, modales, diálogos de texto/confirmación y menús contextuales.
import { h, clear } from './dom.js';
import { icon } from './icons.js';

// ---------------------------------------------------------------- avisos

let toastHost;
export function toast(message, { kind = 'info', action, timeout = 3800 } = {}) {
  if (!toastHost) { toastHost = h('div.toasts'); document.body.append(toastHost); }
  const el = h(`div.toast.toast-${kind}`,
    kind === 'error' ? icon('alert') : null,
    h('span.toast-text', message),
    action ? h('button.toast-action', { onclick: () => { action.run(); close(); } }, action.label) : null,
  );
  const close = () => { el.classList.add('leaving'); setTimeout(() => el.remove(), 180); };
  toastHost.append(el);
  if (timeout) setTimeout(close, kind === 'error' ? timeout * 2 : timeout);
  return close;
}

export function errorToast(err) { toast(err?.message || String(err), { kind: 'error' }); }

// ---------------------------------------------------------------- modales

/** Modal genérico. resolve(valor) al cerrar; Escape/clic fuera = null. */
export function modal({ title, body, actions = [], width = 440, onOpen, cls = '' }) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const close = (value) => {
      overlay.classList.add('leaving');
      document.removeEventListener('keydown', onKey, true);
      setTimeout(() => { overlay.remove(); prevFocus?.focus?.(); }, 140);
      resolve(value);
    };
    const footer = actions.length ? h('div.modal-actions', actions.map((a) => h(`button.btn${a.primary ? '.btn-primary' : ''}${a.danger ? '.btn-danger' : ''}`, {
      type: a.primary ? 'submit' : 'button',
      onclick: (e) => { if (!a.primary) { e.preventDefault(); close(a.value ?? null); } },
    }, a.label))) : null;
    const form = h('form.modal' + (cls ? '.' + cls : ''), {
      style: { width: width + 'px' },
      onsubmit: (e) => { e.preventDefault(); const p = actions.find((a) => a.primary); const v = p?.getValue ? p.getValue() : p?.value ?? true; if (v !== undefined) close(v); },
    },
      title ? h('h2.modal-title', title) : null,
      h('div.modal-body', body),
      footer,
    );
    const overlay = h('div.overlay', { onmousedown: (e) => { if (e.target === overlay) close(null); } }, form);
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } };
    document.addEventListener('keydown', onKey, true);
    document.body.append(overlay);
    requestAnimationFrame(() => {
      const first = form.querySelector('[autofocus], input, textarea, select, button.btn-primary');
      first?.focus();
      if (first?.select && first.dataset.selectBase) {
        const v = first.value; const dot = v.lastIndexOf('.');
        first.setSelectionRange(0, dot > 0 ? dot : v.length);
      } else first?.select?.();
    });
    onOpen?.(form, close);
  });
}

export function prompt({ title, label, value = '', placeholder = '', okText = 'Aceptar', selectBase = false, hint }) {
  const input = h('input.input', { value, placeholder, spellcheck: false, dataset: selectBase ? { selectBase: '1' } : {} });
  return modal({
    title,
    body: [label ? h('label.field-label', label) : null, input, hint ? h('p.field-hint', hint) : null],
    actions: [{ label: 'Cancelar' }, { label: okText, primary: true, getValue: () => input.value.trim() || undefined }],
  });
}

export function confirm({ title, message, okText = 'Aceptar', danger = false }) {
  return modal({
    title,
    body: h('p.modal-text', message),
    actions: [{ label: 'Cancelar', value: false }, { label: okText, primary: true, danger, value: true }],
  }).then((v) => !!v);
}

// ---------------------------------------------------------------- menús

let openMenu = null;
export function closeMenu() { openMenu?.close(); }

/**
 * menu(items, posición). items: { label, icon, run, danger, disabled, hint, checked } | 'sep' | { heading }
 * posición: {x, y} o un elemento (el menú se abre debajo).
 */
export function menu(items, at, { align = 'start' } = {}) {
  closeMenu();
  const el = h('div.menu', { role: 'menu' });
  const buttons = [];
  for (const it of items.filter(Boolean)) {
    if (it === 'sep') { el.append(h('div.menu-sep')); continue; }
    if (it.heading) { el.append(h('div.menu-heading', it.heading)); continue; }
    const b = h(`button.menu-item${it.danger ? '.danger' : ''}`, {
      disabled: it.disabled, role: 'menuitem',
      onclick: () => { close(); it.run?.(); },
    },
      h('span.menu-icon', it.checked ? icon('check') : it.icon ? icon(it.icon) : null),
      h('span.menu-label', it.label),
      it.hint ? h('span.menu-hint', it.hint) : null,
    );
    buttons.push(b);
    el.append(b);
  }
  document.body.append(el);
  let x, y;
  if (at instanceof Element) {
    const r = at.getBoundingClientRect();
    x = align === 'end' ? r.right - el.offsetWidth : r.left; y = r.bottom + 4;
  } else ({ x, y } = at);
  const w = el.offsetWidth, hgt = el.offsetHeight;
  x = Math.max(6, Math.min(x, innerWidth - w - 6));
  if (y + hgt > innerHeight - 6) y = Math.max(6, (at instanceof Element ? at.getBoundingClientRect().top - 4 : y) - hgt);
  y = Math.max(6, Math.min(y, innerHeight - hgt - 6));
  el.style.left = x + 'px'; el.style.top = y + 'px';

  let idx = -1;
  const focus = (i) => { idx = (i + buttons.length) % buttons.length; buttons[idx]?.focus(); };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); focus(idx + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focus(idx - 1); }
  };
  const onDown = (e) => { if (!el.contains(e.target)) close(); };
  const close = () => {
    if (openMenu?.el !== el) return;
    openMenu = null;
    el.remove();
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('mousedown', onDown, true);
    window.removeEventListener('blur', close);
  };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('mousedown', onDown, true);
  window.addEventListener('blur', close);
  openMenu = { el, close };
  return close;
}

/** Botón de ícono con tooltip nativo. */
export function iconButton(name, title, onclick, cls = '') {
  return h(`button.icon-btn${cls ? '.' + cls : ''}`, { title, 'aria-label': title, onclick, type: 'button' }, icon(name));
}

/** Control segmentado: [{value, label}] */
export function segmented(options, value, onChange) {
  const el = h('div.segmented', { role: 'radiogroup' });
  const render = (v) => {
    clear(el);
    for (const o of options) {
      el.append(h(`button.seg${o.value === v ? '.on' : ''}`, {
        type: 'button', role: 'radio', 'aria-checked': String(o.value === v), title: o.title || '',
        onclick: () => { render(o.value); onChange(o.value); },
      }, o.icon ? icon(o.icon) : null, o.label ? h('span', o.label) : null));
    }
  };
  render(value);
  return el;
}
