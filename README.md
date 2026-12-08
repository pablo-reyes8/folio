# Folio

Organizador y editor LaTeX **local**. Funciona como un Overleaf de escritorio: carpetas y proyectos, editor con pestañas, PDF al lado y compilación en tu propio computador, **sin Docker y sin internet**.

- **Organizador**: carpetas anidadas, galería con la primera página de cada PDF (miniaturas automáticas), vista de lista, filtro Todo / Carpetas / Proyectos, estados (activo, revisión, terminado, archivado), favoritos, etiquetas, notas por proyecto, búsqueda y arrastrar y soltar.
- **Editor**: CodeMirror con resaltado LaTeX, barra de formato (negrita, cursiva, secciones, listas, ecuaciones, tablas, figuras, `\ref`, `\cite`), menú de clic derecho, autocompletado de comandos, `\ref` (tus etiquetas), `\cite` (tus `.bib`) e `\includegraphics` (tus imágenes), y **Ctrl + clic** para ir a la definición. Guardado automático.
- **PDF**: visor integrado con zoom, texto seleccionable, enlaces internos y SyncTeX (doble clic en el PDF salta al código; *Ver en el PDF* salta del código al PDF).
- **Compilación**: pdfLaTeX, XeLaTeX o LuaLaTeX (detecta solo cuál usar), BibTeX/Biber y makeindex, con registro de errores clicable.
- **Archivos**: crear, renombrar, mover, subir archivos o carpetas enteras (botones o arrastrando desde el Explorador); vista de imágenes, PDFs y de las conversaciones de Prism.

## Requisitos

1. **Node.js 20 o más nuevo**: https://nodejs.org
2. **Una distribución de LaTeX**:
   - Windows: **MiKTeX** (https://miktex.org/download). En *MiKTeX Console → Settings* conviene marcar *Always install missing packages on-the-fly*.
   - También sirve TeX Live.

`latexmk` no hace falta (necesita Perl): Folio hace el ciclo de compilación por su cuenta.

## Instalar en un computador nuevo

```bash
git clone <url-del-repo> folio
cd folio
npm install
npm start
```

La primera vez Folio pregunta dónde viven tus proyectos:

- **Abrir una carpeta de proyectos**: una carpeta que ya tenga tus proyectos descomprimidos.
- **Importar un backup**: la carpeta con un `.zip` por proyecto (`proyectos-para-overleaf`). Se descomprime, respetando las carpetas, en `proyectos-overleaf` al lado de la app.
- **Empezar con una carpeta vacía**.

**La app y los proyectos están separados**: Folio (este repositorio) puede vivir en cualquier parte, y la carpeta de proyectos en otra (por defecto `../proyectos-overleaf`, al lado del repo). Se cambia en Ajustes → Carpeta de proyectos.

También se puede importar por consola (`npm run import -- "D:\ruta\a\proyectos-para-overleaf"`), desde la app con **Nuevo → Importar carpeta…**, o arrastrando `.zip` o carpetas a la ventana. El importador se puede correr varias veces: lo que ya existe se salta.

## Crear el ejecutable (.exe)

```bash
npm run dist            # instalador + versión portable en release/
npm run dist:portable   # solo el .exe portable
```

**¿Por qué pesa ~100 MB?** Electron trae adentro su propio Chromium (el motor de Chrome) y Node.js; es lo mismo que pasa con VS Code, Discord o Slack. Tus proyectos y LaTeX no van dentro: LaTeX es el MiKTeX instalado en el computador.

**Instalador vs. portable:** el `.exe` portable se descomprime en una carpeta temporal *cada vez que se abre*, por eso tarda unos segundos en arrancar. El instalador (`Folio Setup.exe`) lo instala una sola vez y abre en menos de un segundo. Para uso diario, usa el instalador.

## Cómo se organiza todo

**El organizador ES la carpeta de proyectos en disco.** No hay base de datos: si copias la carpeta, copias la organización.

```
proyectos-overleaf/
├── FinAgro/                          ← carpeta (se pueden anidar sin límite)
│   ├── .folio-folder.json            ← opcional: descripción de la carpeta
│   └── Regresiones LP - Plazas - t-1/   ← proyecto
│       ├── .folio.json               ← id, estado, etiquetas, notas, archivo principal, motor
│       ├── main.tex
│       └── LP_FINAGRO_1/…
└── Paper Envejecimiento/             ← proyecto suelto en la raíz
```

- Un directorio es **proyecto** si tiene `.folio.json` o algún `.tex` en su raíz. Si no, es **carpeta**.
- Lo que genera la compilación (`.aux`, `.log`, `.pdf`, `.synctex.gz`) **no** se guarda en el proyecto: va a `%APPDATA%\folio\builds\<id>`, igual que el servicio CLSI de Overleaf. Así tus carpetas y tus backups quedan limpios.
- Las miniaturas se generan solas en segundo plano (de una en una, y se pausan mientras editas) y quedan guardadas en `%APPDATA%\folio\thumbs`. Si un proyecto no compila, no se reintenta hasta que cambie. Para hacerlo a mano: clic derecho en una carpeta → *Generar miniaturas*, el aviso que aparece dentro de cada carpeta, o Ajustes.

## Backup

Ajustes → **Hacer backup…** (o el menú de la ruta abajo a la izquierda) crea `proyectos-para-overleaf-AAAA-MM-DD/`, con el mismo árbol de carpetas y un `.zip` por proyecto. Cada zip se puede subir tal cual a Overleaf, y la carpeta entera se vuelve a importar en Folio con `npm run import`.

Los proyectos **no** se suben a GitHub (están en `.gitignore`). El repositorio solo guarda la app.

## Atajos

| Dónde | Atajo | Acción |
| --- | --- | --- |
| Organizador | `Ctrl N` / `Ctrl Shift N` | Nuevo proyecto / nueva carpeta |
| | `Ctrl F` o `/` | Buscar (nombres, títulos de los documentos, notas, etiquetas) |
| | `Enter`, `F2`, `Supr` | Abrir, renombrar, enviar a la papelera |
| | Flechas, `Ctrl`/`Shift` + clic | Moverse y seleccionar varios |
| | `Retroceso` | Subir a la carpeta superior |
| Proyecto | `Ctrl S` o `Ctrl Enter` | Guardar y compilar |
| | `Ctrl P` | Buscar archivo |
| | `Ctrl W`, `Ctrl Tab` | Cerrar pestaña, cambiar de pestaña |
| | `Ctrl /` | Comentar o descomentar líneas |
| | `Ctrl` + clic | Ir a la definición: `\ref` → su `\label`, `\cite` → la entrada del `.bib`, `\input` / `\includegraphics` → el archivo |
| | Clic derecho | Menú de formato, ir al PDF, cortar/copiar/pegar, buscar (también en el PDF: ir al código, zoom, guardar) |
| | `Ctrl B`, `Ctrl I` | `\textbf{}`, `\textit{}` |
| | `Ctrl F` | Buscar y reemplazar en el archivo |
| | `Ctrl Alt →` | Ir a esa posición en el PDF |
| | Doble clic en el PDF | Ir a esa línea en el código |
| | `Alt ←` | Volver al organizador |

## Estructura del código

```
electron/
  main.js        ventana, protocolo folio:// y todas las operaciones de disco (IPC)
  preload.js     puente seguro hacia la interfaz
  workspace.js   modelo del organizador: carpetas, proyectos y metadatos
  compiler.js    compilación local (motor → bibtex/biber → makeindex → motor…) y SyncTeX
  logparser.js   lectura del .log y del .blg
  importer.js    importar y exportar .zip, árbol completo y backup
  settings.js    ajustes de la app
src/
  app.js         estado global y navegación
  organizer.js   vista del organizador
  project.js     vista de proyecto (archivos, pestañas, PDF, registro)
  editor.js      CodeMirror y autocompletado
  pdfview.js     visor de PDF (pdf.js)
  lib/           DOM, íconos y componentes (modales, menús, avisos)
  styles.css     diseño
scripts/
  build.mjs      empaqueta la interfaz con esbuild
  import-cli.mjs importador por consola
```

`F12` abre las herramientas de desarrollo.

## Licencias

Folio usa CodeMirror (MIT), pdf.js (Apache 2.0), Inter y JetBrains Mono (OFL) y Latin Modern (GUST Font License). La lógica de compilación está inspirada en el servicio CLSI de Overleaf (AGPL-3.0), por eso el proyecto usa la misma licencia.
