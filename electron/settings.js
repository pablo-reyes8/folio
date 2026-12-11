// Ajustes globales de la app (no de los proyectos).
// Se guardan en %APPDATA%/Folio/settings.json, fuera del repo.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULTS = {
  workspace: null,          // carpeta raíz donde viven carpetas y proyectos
  theme: 'system',          // 'system' (el de Windows) | 'light' | 'dark'
  editorFontSize: 14,
  defaultCompiler: 'auto',  // auto | pdflatex | xelatex | lualatex
  autoCompile: false,       // compilar al dejar de escribir
  wrapLines: true,
  smartEditing: false,
  restoreTabs: false,       // al volver a un proyecto, reabrir las pestañas y carpetas de la última vez (apagado: solo el principal)
  autoThumbnails: true,     // generar miniaturas en segundo plano
  autoInstallPackages: true, // MiKTeX: instalar solos los paquetes que falten
  distro: null,             // caché de la detección de LaTeX (MiKTeX tarda en contestar)
  organizerView: 'grid',    // grid | list
  organizerSort: 'modified',
  texBinDir: '',            // vacío = usar el PATH (MiKTeX / TeX Live)
  recent: [],               // ids de proyectos abiertos recientemente
};

let cache = null;

function file() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function load() {
  if (cache) return cache;
  try {
    cache = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file(), 'utf8').replace(/^﻿/, '')) };
  } catch {
    cache = { ...DEFAULTS };
  }
  return cache;
}

function save(patch) {
  cache = { ...load(), ...patch };
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(cache, null, 2));
  return cache;
}

/**
 * Carpeta de proyectos sugerida. Nunca dentro de la app: así Folio se clona de GitHub
 * y los proyectos viven aparte. En desarrollo: al lado del repo (../Mis proyectos LaTeX).
 */
function defaultWorkspace() {
  if (!app.isPackaged) return path.join(__dirname, '..', '..', 'Mis proyectos LaTeX');
  return path.join(app.getPath('documents'), 'Mis proyectos LaTeX');
}

module.exports = { load, save, defaultWorkspace };
