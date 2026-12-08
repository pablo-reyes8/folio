// Íconos propios, trazo de 1.5 px en una grilla de 16. Sin librerías ni emojis.
const P = {
  folder: 'M1.75 4.25c0-.69.56-1.25 1.25-1.25h3.1l1.4 1.5h5.5c.69 0 1.25.56 1.25 1.25v6.5c0 .69-.56 1.25-1.25 1.25H3c-.69 0-1.25-.56-1.25-1.25z',
  folderOpen: 'M1.75 12V4.25C1.75 3.56 2.31 3 3 3h3.1l1.4 1.5h4.75c.69 0 1.25.56 1.25 1.25V7M1.75 12l1.6-4.3c.18-.45.6-.7 1.07-.7h9.33c.5 0 .84.5.66.96L12.9 12.2c-.18.45-.6.8-1.08.8H2.75',
  file: 'M4 1.75h5l3.25 3.25v8.25c0 .55-.45 1-1 1H4c-.55 0-1-.45-1-1V2.75c0-.55.45-1 1-1zM8.75 1.75V5.25h3.5',
  fileText: 'M4 1.75h5l3.25 3.25v8.25c0 .55-.45 1-1 1H4c-.55 0-1-.45-1-1V2.75c0-.55.45-1 1-1zM8.75 1.75V5.25h3.5M5.5 8.25h5M5.5 10.75h3.5',
  image: 'M2.75 2.25h10.5c.28 0 .5.22.5.5v10.5c0 .28-.22.5-.5.5H2.75a.5.5 0 0 1-.5-.5V2.75c0-.28.22-.5.5-.5zM2.25 11l3.5-3.5 3 3 1.75-1.75 3.25 3.25M10.25 5.5a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0z',
  plus: 'M8 3v10M3 8h10',
  upload: 'M8 10.5V2.5M4.75 5.5 8 2.25l3.25 3.25M2.5 10v2.75c0 .41.34.75.75.75h9.5c.41 0 .75-.34.75-.75V10',
  download: 'M8 2.5v8M4.75 7.5 8 10.75l3.25-3.25M2.5 10v2.75c0 .41.34.75.75.75h9.5c.41 0 .75-.34.75-.75V10',
  search: 'M7 12.25a5.25 5.25 0 1 0 0-10.5 5.25 5.25 0 0 0 0 10.5zM10.75 10.75 14 14',
  grid: 'M2.5 2.5h4.25v4.25H2.5zM9.25 2.5h4.25v4.25H9.25zM2.5 9.25h4.25v4.25H2.5zM9.25 9.25h4.25v4.25H9.25z',
  list: 'M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.5M2.5 8h.5M2.5 12h.5',
  star: 'M8 1.9l1.85 3.75 4.15.6-3 2.92.7 4.13L8 11.35 4.3 13.3l.7-4.13-3-2.92 4.15-.6z',
  chevronRight: 'M6 3.5 10.5 8 6 12.5',
  chevronDown: 'M3.5 6 8 10.5 12.5 6',
  arrowLeft: 'M13 8H3M7 3.5 2.5 8 7 12.5',
  arrowRight: 'M3 8h10M9 3.5 13.5 8 9 12.5',
  more: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  trash: 'M2.75 4h10.5M6.25 4V2.5h3.5V4M4 4l.6 9.1c.04.5.46.9.97.9h4.86c.5 0 .93-.4.97-.9L12 4',
  play: 'M4.5 2.75v10.5L13 8z',
  stop: 'M4 4h8v8H4z',
  x: 'M4 4l8 8M12 4l-8 8',
  check: 'M3 8.5 6.5 12 13 4.5',
  sliders: 'M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6M10 3v3M6 10v3',
  archive: 'M2 3h12v3H2zM3 6v7h10V6M6.5 8.75h3',
  clock: 'M8 14.25A6.25 6.25 0 1 0 8 1.75a6.25 6.25 0 0 0 0 12.5zM8 4.5V8l2.5 1.5',
  refresh: 'M13.25 8A5.25 5.25 0 1 1 11.7 4.3M13.25 2.5v3h-3',
  zoomIn: 'M7 12.25a5.25 5.25 0 1 0 0-10.5 5.25 5.25 0 0 0 0 10.5zM10.75 10.75 14 14M5 7h4M7 5v4',
  zoomOut: 'M7 12.25a5.25 5.25 0 1 0 0-10.5 5.25 5.25 0 0 0 0 10.5zM10.75 10.75 14 14M5 7h4',
  external: 'M9.5 2.5h4v4M13.5 2.5 7.5 8.5M11.5 9.5v3c0 .55-.45 1-1 1h-7c-.55 0-1-.45-1-1v-7c0-.55.45-1 1-1h3',
  alert: 'M8 2 14.5 13.5h-13zM8 6.5v3.25M8 11.75h.01',
  tag: 'M2 2.75V7.5l6.6 6.6c.3.3.77.3 1.06 0l4.44-4.44c.3-.3.3-.77 0-1.06L7.5 2H2.75a.75.75 0 0 0-.75.75zM5 5h.01',
  folderPlus: 'M1.75 4.25c0-.69.56-1.25 1.25-1.25h3.1l1.4 1.5h5.5c.69 0 1.25.56 1.25 1.25v6.5c0 .69-.56 1.25-1.25 1.25H3c-.69 0-1.25-.56-1.25-1.25zM8 7v4M6 9h4',
  filePlus: 'M4 1.75h5l3.25 3.25v8.25c0 .55-.45 1-1 1H4c-.55 0-1-.45-1-1V2.75c0-.55.45-1 1-1zM8.75 1.75V5.25h3.5M7.75 7.5v4.5M5.5 9.75H10',
  uploadFolder: 'M1.75 4.25c0-.69.56-1.25 1.25-1.25h3.1l1.4 1.5h5.5c.69 0 1.25.56 1.25 1.25v6.5c0 .69-.56 1.25-1.25 1.25H3c-.69 0-1.25-.56-1.25-1.25zM8 11.5V7.25M6 9 8 7l2 2',
  layers: 'M8 2 14 5 8 8 2 5zM2 8l6 3 6-3M2 11l6 3 6-3',
  home: 'M2.5 7 8 2.5 13.5 7v6.25c0 .14-.11.25-.25.25H9.5V9.5h-3v4H2.75a.25.25 0 0 1-.25-.25z',
  chat: 'M2.5 3.25c0-.41.34-.75.75-.75h9.5c.41 0 .75.34.75.75v6.5c0 .41-.34.75-.75.75H6.5L3.5 13v-2.5h-.25a.75.75 0 0 1-.75-.75z',
  pdf: 'M4 1.75h5l3.25 3.25v8.25c0 .55-.45 1-1 1H4c-.55 0-1-.45-1-1V2.75c0-.55.45-1 1-1zM8.75 1.75V5.25h3.5M5.25 11.5V8.5h1c.55 0 1 .45 1 1s-.45 1-1 1h-1',
  locate: 'M8 13.5A5.5 5.5 0 1 0 8 2.5a5.5 5.5 0 0 0 0 11zM8 1v3M8 12v3M1 8h3M12 8h3',
  fit: 'M2.5 5.5v-3h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3',
  log: 'M3 3h10M3 6.33h10M3 9.66h6M3 13h4',
  pin: 'M10 2l4 4-2 .5-2.5 2.5.5 3-1.5 1.5L5.5 10 2 13.5M5.5 10 2.5 7 4 5.5l3 .5L9.5 3.5z',
  copy: 'M5.5 5.5h7.25c.41 0 .75.34.75.75v7c0 .41-.34.75-.75.75h-7a.75.75 0 0 1-.75-.75v-7.25zM3.25 10.5h-.5a.75.75 0 0 1-.75-.75v-7c0-.41.34-.75.75-.75h7c.41 0 .75.34.75.75v.5',
  move: 'M2 4.25c0-.69.56-1.25 1.25-1.25h3l1.4 1.5h5.1c.69 0 1.25.56 1.25 1.25v6.5c0 .69-.56 1.25-1.25 1.25h-9.5C2.56 13.5 2 12.94 2 12.25zM6 9.25h4.5M8.75 7.5l1.75 1.75L8.75 11',
  edit: 'M10.5 2.5l3 3L6 13H3v-3z',
  sidebar: 'M2.5 2.75h11v10.5h-11zM6 2.75v10.5',
  sun: 'M8 10.75a2.75 2.75 0 1 0 0-5.5 2.75 2.75 0 0 0 0 5.5zM8 1.5v1.25M8 13.25v1.25M1.5 8h1.25M13.25 8h1.25M3.4 3.4l.9.9M11.7 11.7l.9.9M3.4 12.6l.9-.9M11.7 4.3l.9-.9',
  moon: 'M13.5 9.6A5.75 5.75 0 0 1 6.4 2.5a5.75 5.75 0 1 0 7.1 7.1z',
  bold: 'M4.5 2.75h4.25a2.6 2.6 0 0 1 0 5.2H4.5zM4.5 7.95h5a2.65 2.65 0 0 1 0 5.3h-5z',
  italic: 'M6.5 2.75h6M3.5 13.25h6M9.5 2.75l-3 10.5',
  heading: 'M3 2.75v10.5M10 2.75v10.5M3 8h7M12.5 13.25V8.5l-1.5 1',
  listUl: 'M6 4h7.5M6 8h7.5M6 12h7.5M2.75 4h.01M2.75 8h.01M2.75 12h.01',
  listOl: 'M6.5 4h7M6.5 8h7M6.5 12h7M2.5 3l1-.5V6M2.25 9.5c.2-.6 1.75-.7 1.75.3 0 .7-1.75 1.4-1.75 2.2h1.9',
  math: 'M2.5 3.5h11M4 8.5l3 4.5M7 8.5l-3 4.5M9.5 9.5h4M9.5 12h4',
  link: 'M6.75 9.25a3 3 0 0 0 4.25 0l2-2a3 3 0 0 0-4.25-4.25l-.75.75M9.25 6.75a3 3 0 0 0-4.25 0l-2 2a3 3 0 0 0 4.25 4.25l.75-.75',
  quote: 'M3 10.5c0-3 1-5 3.5-6M9.5 10.5c0-3 1-5 3.5-6M3 10.5a1.75 1.75 0 1 0 3.5 0 1.75 1.75 0 0 0-3.5 0zM9.5 10.5a1.75 1.75 0 1 0 3.5 0 1.75 1.75 0 0 0-3.5 0z',
  table: 'M2.5 3h11v10h-11zM2.5 6.5h11M2.5 9.75h11M6.25 3v10',
  comment: 'M3 4.5h10M3 8h6M3 11.5h8',
  present: 'M1.75 2.75h12.5v8.5H1.75zM8 11.25v2.5M5.25 13.75h5.5M6.75 5.25v3.5L9.75 7z',
  chart: 'M2.5 13.5h11M4 11V7.5M7 11V4M10 11V6M13 11V8.5',
  dot:'M8 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
};

const FILLED = new Set(['play', 'stop', 'dot']);

export function icon(name, { size = 16, filled = false, cls = '' } = {}) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `icon ${cls}`.trim());
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', P[name] || P.file);
  const fill = filled || FILLED.has(name);
  path.setAttribute('fill', fill ? 'currentColor' : 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', name === 'more' ? '2.4' : '1.5');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

/** Clase de color según el tipo de archivo (ver .ic-* en styles.css). */
export function fileKind(name) {
  const e = name.split('.').pop().toLowerCase();
  if (['tex', 'ltx'].includes(e)) return 'tex';
  if (['bib', 'bst', 'bbl'].includes(e)) return 'bib';
  if (['sty', 'cls', 'def', 'cfg'].includes(e)) return 'sty';
  if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp', 'eps'].includes(e)) return 'img';
  if (e === 'pdf') return 'pdf';
  if (['csv', 'tsv', 'xlsx', 'dat', 'npy', 'db', 'parquet', 'dta'].includes(e)) return 'data';
  if (['py', 'r', 'm', 'do', 'jl', 'ipynb', 'lua'].includes(e)) return 'code';
  if (e === 'json' && /conversation|cdx/i.test(name)) return 'chat';
  if (['md', 'txt'].includes(e)) return 'txt';
  return 'other';
}

/** Ícono según la extensión de un archivo. */
export function fileIcon(name) {
  const e = name.split('.').pop().toLowerCase();
  if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp', 'eps'].includes(e)) return 'image';
  if (e === 'pdf') return 'pdf';
  if (['tex', 'bib', 'sty', 'cls', 'md', 'txt'].includes(e)) return 'fileText';
  if (e === 'json' && /conversation|cdx/i.test(name)) return 'chat';
  return 'file';
}
