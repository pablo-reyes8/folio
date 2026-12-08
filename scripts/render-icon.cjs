// Renderiza build/icon.html a build/icon.png (1024 px, fondo transparente) con Electron.
// Uso: npm run icon
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1024, height: 1024, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } });
  win.webContents.setZoomFactor(1);
  await win.loadFile(path.join(root, 'build', 'icon.html'));
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
  await new Promise((r) => setTimeout(r, 300));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: 1024, height: 1024 });
  const png = img.getSize().width === 1024 ? img : img.resize({ width: 1024, height: 1024, quality: 'best' });
  fs.writeFileSync(path.join(root, 'build', 'icon.png'), png.toPNG());
  for (const s of [256, 64]) fs.writeFileSync(path.join(root, 'docs', `logo-${s}.png`), png.resize({ width: s, height: s, quality: 'best' }).toPNG());
  console.log('build/icon.png', png.getSize());
  app.quit();
});
