// Puente seguro entre la interfaz y el proceso principal.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const EVENTS = new Set(['compile:output', 'compile:status', 'project:changed', 'import:progress', 'upload:progress']);

contextBridge.exposeInMainWorld('folio', {
  /** Llama a un handler del proceso principal. Lanza error si falla. */
  async call(channel, ...args) {
    const r = await ipcRenderer.invoke(channel, ...args);
    if (!r.ok) throw new Error(r.error);
    return r.data;
  },
  on(event, cb) {
    if (!EVENTS.has(event)) throw new Error('Evento desconocido: ' + event);
    const fn = (_e, payload) => cb(payload);
    ipcRenderer.on(event, fn);
    return () => ipcRenderer.removeListener(event, fn);
  },
  /** Ruta real en disco de un archivo arrastrado desde el Explorador. */
  pathForFile(file) { return webUtils.getPathForFile(file); },
});
