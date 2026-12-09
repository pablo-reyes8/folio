// Compila cada plantilla incluida con la app y guarda la primera página como templates/<cat>/<id>/thumb.png.
// Sirve a la vez de prueba: si una plantilla no compila, se informa y no se genera su miniatura.
//
//   npx electron scripts/build-template-thumbs.cjs [id1 id2 …]     (sin ids: todas)
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
process.env.FOLIO_USERDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-thumbs-'));
process.env.FOLIO_WORKSPACE = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-ws-'));
const { app } = require('electron');
require(path.join(root, 'electron/main.js'));
const templates = require(path.join(root, 'electron/templates.js'));

const only = process.argv.slice(2).filter((a) => !a.startsWith('-') && !a.endsWith('.cjs') && !/electron/i.test(a));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function tex(engine, args, cwd) {
  return spawnSync(engine, args, { cwd, encoding: 'latin1', timeout: 8 * 60 * 1000, windowsHide: true, maxBuffer: 1 << 26 });
}

function compile(dir, main, engine) {
  const base = path.basename(main, '.tex');
  const cwd = path.dirname(path.join(dir, main));
  const args = ['-interaction=nonstopmode', '-file-line-error', '-enable-installer', path.basename(main)];
  let r = tex(engine, args, cwd);
  const aux = fs.existsSync(path.join(cwd, base + '.aux')) ? fs.readFileSync(path.join(cwd, base + '.aux'), 'latin1') : '';
  if (/\\bibdata\{/.test(aux)) tex('bibtex', [base], cwd);
  for (let i = 0; i < 2; i++) r = tex(engine, args, cwd);
  const pdf = path.join(cwd, base + '.pdf');
  const log = fs.existsSync(path.join(cwd, base + '.log')) ? fs.readFileSync(path.join(cwd, base + '.log'), 'latin1') : (r.stdout || '');
  return { pdf: fs.existsSync(pdf) ? pdf : null, errors: [...log.matchAll(/^(?:.*:\d+:|!) .*$/gm)].map((m) => m[0]).slice(0, 6) };
}

app.on('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', async () => {
    await wait(2500);
    const root0 = path.join(root, 'templates');
    const all = templates.list().templates.filter((t) => t.source === 'builtin');
    const todo = all.filter((t) => !only.length || only.includes(t.id));
    let ok = 0; const bad = [];
    for (const t of todo) {
      const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-tpl-'));
      try {
        const info = templates.materialize(t.id, dest, {});
        const r = compile(dest, info.main, info.engine);
        if (!r.pdf) throw new Error(r.errors.join(' | ') || 'no se generó el PDF');
        const b64 = fs.readFileSync(r.pdf).toString('base64');
        const png = await Promise.race([win.webContents.executeJavaScript(`folioApp.pdfToPng(${JSON.stringify(b64)}, 460)`), wait(60000).then(() => { throw new Error('la miniatura tardó demasiado'); })]);
        fs.writeFileSync(path.join(root0, t.category, t.id, 'thumb.png'), Buffer.from(png.split(',')[1], 'base64'));
        ok++;
        console.log('OK   ', t.category + '/' + t.id, r.errors.length ? '(con avisos: ' + r.errors[0] + ')' : '');
      } catch (e) {
        bad.push(t.id);
        console.log('FALLA', t.category + '/' + t.id, '->', String(e.message).slice(0, 400));
      }
      fs.rmSync(dest, { recursive: true, force: true });
    }
    console.log(`\n${ok} de ${todo.length} plantillas compilaron.` + (bad.length ? ' Fallan: ' + bad.join(', ') : ''));
    app.exit(bad.length ? 1 : 0);
  });
});
