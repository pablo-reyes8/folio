<div align="center">

<br>

![The Folio organizer: nested folders and projects, each showing the first page of its PDF](docs/screenshots/organizer.png)

## Why Folio

Overleaf is great until you have seventy heavy projects. Long compiles get cut off, everything lives in the cloud, and a flat project list stops scaling. Folio does the same job on your computer with your own MiKTeX or TeX Live, and its main focus is **organization**: nested folders, statuses, tags, notes, and the first page of every document at a glance.

Your projects stay plain folders on disk. Folio has no database and no proprietary format, so copying a folder copies everything, including how it is organized.

> [!NOTE]
> The interface is currently in Spanish.

## Features

### Organize

![A folder open with the project detail panel](docs/screenshots/folder-detail.png)

- **Real folders**, nested as deep as you like, each previewing the documents inside it.
- **A gallery of first pages.** Thumbnails are generated in the background and cached.
- **Statuses** (active, in review, done, archived), **favorites**, **tags** and **notes** for every project.
- **Search** across names, document titles, notes, tags and folders.
- **Drag and drop**: move projects between folders, or drop `.zip` files and folders from Explorer to import them.
- **Gallery or list view**, filters for folders or projects, and **light or dark** theme.

<table>
<tr>
<td><img src="docs/screenshots/list-view.png" alt="List view"></td>
<td><img src="docs/screenshots/dark-theme.png" alt="Dark theme"></td>
</tr>
</table>

### Start from a template

![The template gallery](docs/screenshots/templates.png)

A gallery of **35 ready-to-compile templates**, grouped the way you look for them, with a real preview of the first page of each:

| Category                           | Templates                                                                                                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Articles and reports**     | Classic article, paper with bibliography (natbib), economics working paper, two-column article, extended abstract, results memo, technical report, lab report |
| **Journals and conferences** | IEEE conference and transactions, Elsevier, APS Physical Review (RevTeX), AMS article, Springer LNCS, ACM sigconf                                             |
| **Presentations**            | Beamer Madrid, understated, Metropolis, academic seminar, dark background                                                                                     |
| **Posters**                  | A0 portrait (tikzposter), A0 landscape (beamerposter), simple A1                                                                                              |
| **Theses and books**         | Single-file thesis, modular thesis (one file per chapter), A5 book                                                                                            |
| **Classes and study**        | Problem set, class notes, exam, research proposal, formula cheat sheet                                                                                        |
| **Letters and CV**           | Formal letter, cover letter, academic CV, modern CV                                                                                                           |

![Creating a project from a template](docs/screenshots/template-dialog.png)

- **Personalize before creating.** Pick the template, then fill in only what it uses (title, authors, institution, e-mail, date) and choose the folder where the project will live.
- **Your own templates.** Right-click a project, *Save as template*, and it shows up under *My templates*. You can also **import any `.zip`** as a template.
- **Everything is tested.** `npm run templates` compiles all of them with your TeX distribution and regenerates the previews, so a template that stops compiling is caught immediately.
- Templates are plain folders in [`templates/`](templates). To add one, create `templates/<category>/<name>/` with a `template.json` and your `.tex` files. Use `@@TITLE@@`, `@@AUTHOR@@`, `@@INSTITUTION@@`, `@@EMAIL@@` and `@@DATE@@` wherever the user's answers should go.

> Overleaf's template gallery requires an account to download and offers no public API, so Folio ships its own catalog instead of scraping it.

### Write

![The editor with the outline panel and the compiled PDF](docs/screenshots/editor.png)

- A LaTeX editor (CodeMirror 6) with a **formatting toolbar** and a **right-click menu**.
- **Outline panel** under the file tree: parts, chapters, sections, subsections and beamer frames. Click a heading to jump to it, and the heading at the cursor is highlighted.
- **Completion that knows your project**: your `\label`s in `\ref{`, your `.bib` keys in `\cite{`, your images in `\includegraphics{`.
- **Ctrl + click to go to the definition**: from `\ref` to its `\label`, from `\cite` to the `.bib` entry, from `\input` to the file.
- **Symbols and equations panel** (the Ω button): Greek letters, operators, relations, arrows and equation templates, each shown as the symbol with its command, inserted with one click. Outside math mode it wraps the symbol in `$…$` for you.
- **Smarter uploads**: files and folders are checked first, and if names collide you choose between replacing and keeping both as `name (1)`, `name (2)`. Folders upload with a progress panel and the new files are highlighted in the tree.
- **Two-way SyncTeX**: double-click the PDF to jump to the line, or show the cursor position in the PDF.
- **Several documents per project.** If the open file is a full document (`\documentclass` … `\begin{document}`), Folio compiles that file, so different versions can sit side by side. Chapters compile the document you were last viewing, and `% !TEX root = main.tex` always wins.
- Autosave, tabs, quick file search (`Ctrl P`), file and folder upload, and built-in viewers for images and PDFs.

### Compile

- **pdfLaTeX, XeLaTeX or LuaLaTeX**, picked automatically from the preamble (`fontspec` means XeLaTeX), plus BibTeX or Biber and makeindex, rerun until references settle.
- **Missing packages install themselves** through MiKTeX, and the document recompiles.
- **Clickable errors and warnings** that take you to the right file and line, plus the full log.
- Build files never clutter your projects. They go to a separate build directory, the way Overleaf's compile service does it.

### Review and present

<table>
<tr>
<td width="50%"><img src="docs/screenshots/statistics.png" alt="Document statistics"></td>
<td width="50%"><img src="docs/screenshots/presentation.png" alt="Presentation mode"></td>
</tr>
<tr>
<td><b>Statistics</b>: words (excluding commands and math), pages, reading time, equations, figures, tables, citations, and words per section.</td>
<td><b>Presentation mode</b> (<code>F5</code>): the PDF full screen, with arrow keys, clickable beamer links, and black or white screen (<code>B</code> / <code>W</code>).</td>
</tr>
</table>

## Install

**Requirements**

1. A TeX distribution: [MiKTeX](https://miktex.org/download) (recommended on Windows) or [TeX Live](https://tug.org/texlive/). You do not need `latexmk` or Perl.
2. To build from source: [Node.js](https://nodejs.org) 20 or newer.

**Windows installer**

Download `Folio-Setup-x.y.z.exe` from [Releases](https://github.com/pablo-reyes8/folio/releases), or build it yourself:

```bash
git clone https://github.com/pablo-reyes8/folio.git
cd folio
npm install
npm run dist             # release/Folio-Setup-x.y.z.exe
npm run dist:portable    # release/Folio-x.y.z-x64.zip (unzip once, run Folio.exe)
```

The installer runs per user (no admin rights), adds Start menu and desktop shortcuts, and opens in under a second. The `.zip` is a portable alternative: unzip it once and run `Folio.exe`.

About 100 MB of the download is the runtime Electron bundles (Chromium and Node.js), the same as VS Code or Slack. Your projects and your TeX distribution are not inside it.

**Run from source**

```bash
npm install
npm start
```

## Getting started

On first launch Folio asks where your projects live:

- **Open a projects folder** that already holds your unzipped projects.
- **Import a backup**: a folder with one `.zip` per project (Overleaf's download format). Folio unzips it and keeps the subfolders.
- **Start with an empty folder.**

Want to try it without your own projects? `npm run demo` creates a sample workspace with nine documents. Then open it from *Settings → Projects folder*.

> [!IMPORTANT]
> The app and your projects are kept apart. This repository contains only the app. Your projects live in a separate folder (by default `Documents\Mis proyectos LaTeX`, or `../Mis proyectos LaTeX` next to the repo when running from source) and are never committed.

## How your work is stored

```
Mis proyectos LaTeX/
├── Papers/                                  ← a folder (nest as deep as you like)
│   ├── .folio-folder.json                   ← folder description (optional)
│   └── Monetary Shocks and Credit Supply/   ← a project
│       ├── .folio.json                      ← status, tags, notes, main file, engine
│       ├── main.tex
│       └── figures/…
└── Memo - Preliminary results/              ← a project at the top level
```

| What                                                            | Where                                                       |
| --------------------------------------------------------------- | ----------------------------------------------------------- |
| Projects (your `.tex`, `.bib` and images)                   | The projects folder you chose. Plain folders, never zipped. |
| Compiled output (`.pdf`, `.aux`, `.log`, `.synctex.gz`) | `%APPDATA%\folio\builds\<project>`                        |
| Thumbnails                                                      | `%APPDATA%\folio\thumbs`                                  |
| Settings                                                        | `%APPDATA%\folio\settings.json`                           |

- A directory is a **project** if it has a `.folio.json` or a `.tex` file at its root. Otherwise it is a **folder**.
- **Settings → Make backup** writes `Backup Folio YYYY-MM-DD (zips para Overleaf)/`: the same folder tree with one `.zip` per project. Each zip uploads to Overleaf as is, and the whole folder can be imported back into Folio from the welcome screen, *New → Import folder*, or `npm run import -- "<folder>"`.

## Keyboard shortcuts

| Where        | Shortcut                               | Action                                             |
| ------------ | -------------------------------------- | -------------------------------------------------- |
| Organizer    | `Ctrl N` / `Ctrl Shift N`          | New project / new folder                           |
|              | `Ctrl F` or `/`                    | Search                                             |
|              | `Enter`, `F2`, `Del`             | Open, rename, move to trash                        |
|              | Arrows, `Ctrl`/`Shift` + click     | Move and multi-select                              |
|              | `Backspace`                          | Go up one folder                                   |
| Project      | `Ctrl S` or `Ctrl Enter`           | Save and compile                                   |
|              | `Ctrl P`                             | Find a file                                        |
|              | `Ctrl B`, `Ctrl I`, `Ctrl /`     | Bold, italic, toggle comment                       |
|              | `Ctrl` + click                       | Go to definition (`\ref`, `\cite`, `\input`) |
|              | `Ctrl Alt →` / double-click the PDF | Code to PDF / PDF to code                          |
|              | `F5`                                 | Presentation mode                                  |
|              | `Ctrl W`, `Ctrl Tab`, `Alt ←`   | Close tab, next tab, back to the organizer         |
| Presentation | Arrows, space, click                   | Next or previous slide                             |
|              | `B` / `W`, `Esc`                 | Black or white screen, exit                        |

## Architecture

Electron with [CodeMirror 6](https://codemirror.net) and [pdf.js](https://mozilla.github.io/pdf.js/), and no UI framework. Compilation re-implements in Node the loop Overleaf runs inside Docker: engine, then BibTeX/Biber and makeindex, then the engine again until the output is stable.

```
electron/   main.js (window, IPC, folio:// protocol) · workspace.js (organizer on the file system)
            compiler.js (compile loop, package install, SyncTeX) · logparser.js · importer.js · settings.js
src/        app.js · organizer.js · project.js · editor.js · pdfview.js (viewer and presenter)
            texstats.js · lib/ (DOM helpers, icons, UI components) · styles.css
scripts/    build.mjs (esbuild) · demo-workspace.mjs · import-cli.mjs · render-icon.cjs
build/      icon.html → icon.png (npm run icon)
```

The editor, the PDF viewer and the project view load lazily, so the organizer opens in under a second. `F12` opens the developer tools.

## Contributing

Issues and pull requests are welcome. Dependabot keeps dependencies up to date, and CI bundles the app on every push. To cut a release, push a `v*` tag and the release workflow builds and attaches the installer.

## License

[AGPL-3.0](LICENSE). The compile logic is inspired by Overleaf's [CLSI](https://github.com/overleaf/overleaf) service (AGPL-3.0). Folio uses CodeMirror (MIT), pdf.js (Apache 2.0), Inter and JetBrains Mono (OFL), and Latin Modern (GUST Font License), the typeface of the logo's *f*.
