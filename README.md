<div align="center">

<img src="build/icon.png" width="88" alt="">

# Folio

**Tus proyectos LaTeX, organizados como una biblioteca y compilados en tu propio computador.**

Un Overleaf de escritorio para quien tiene decenas de papers, memos y presentaciones.<br>
Local, sin Docker, sin internet y sin límite de tiempo de compilación.

</div>

![El organizador de Folio: carpetas y proyectos con la primera página de cada documento](docs/screenshots/organizador.png)

## Por qué

Overleaf es excelente hasta que tienes muchos proyectos pesados: las compilaciones largas se cortan, todo vive en la nube y organizar 70 proyectos en una lista plana es imposible. Folio hace lo mismo en tu máquina, con tu MiKTeX o TeX Live, y pone el foco en **organizar bien**: carpetas anidadas, estados, etiquetas, notas y la primera página de cada documento a la vista.

Tus proyectos son carpetas normales en el disco. No hay base de datos ni formato propio: si copias la carpeta, copias todo, organización incluida.

## Organizar

![Una carpeta abierta con el panel de detalle del proyecto](docs/screenshots/carpeta-y-detalle.png)

- **Carpetas de verdad**, anidadas sin límite. Cada carpeta muestra los documentos que tiene adentro.
- **Galería con la primera página de cada PDF.** Las miniaturas se generan solas en segundo plano y quedan guardadas.
- **Estados** (activo, revisión, terminado, archivado), **favoritos**, **etiquetas** y **notas** por proyecto.
- **Búsqueda** en nombres, títulos de los documentos, notas, etiquetas y carpetas.
- **Arrastrar y soltar**: mover proyectos entre carpetas, o soltar `.zip` y carpetas desde el Explorador para importarlos.
- Filtro **Todo · Carpetas · Proyectos**, vista de **galería o lista**, y tema **claro u oscuro**.

<table>
<tr>
<td><img src="docs/screenshots/vista-lista.png" alt="Vista de lista"></td>
<td><img src="docs/screenshots/tema-oscuro.png" alt="Tema oscuro"></td>
</tr>
</table>

## Escribir

![El editor con el PDF compilado al lado](docs/screenshots/editor.png)

- Editor con resaltado LaTeX, **barra de formato** (negrita, cursiva, secciones, listas, ecuaciones, tablas, figuras) y **menú de clic derecho**.
- **Autocompletado** de comandos y de lo tuyo: tus `\label` en `\ref{`, las claves de tus `.bib` en `\cite{` y tus imágenes en `\includegraphics{`.
- **Ctrl + clic** para ir a la definición: de `\ref` a su `\label`, de `\cite` a la entrada del `.bib`, de `\input` al archivo.
- **SyncTeX en las dos direcciones**: doble clic en el PDF te lleva a la línea; *Ver en el PDF* resalta la posición en el documento.
- **Compilación local** con pdfLaTeX, XeLaTeX o LuaLaTeX (elige solo según el documento), BibTeX o Biber y makeindex. Errores clicables que te llevan a la línea.
- **Instala solo los paquetes que faltan** (MiKTeX) y vuelve a compilar.
- Guardado automático, pestañas, búsqueda rápida de archivos (`Ctrl P`), subir archivos o carpetas enteras, y visor de imágenes, PDFs y conversaciones de Prism.

## Revisar y presentar

<table>
<tr>
<td width="50%"><img src="docs/screenshots/estadisticas.png" alt="Estadísticas del documento"></td>
<td width="50%"><img src="docs/screenshots/presentacion.png" alt="Modo presentación"></td>
</tr>
<tr>
<td><b>Estadísticas</b>: palabras (sin comandos ni matemática), páginas, ecuaciones, figuras, tablas, citas y palabras por sección.</td>
<td><b>Modo presentación</b> (<code>F5</code>): el PDF a pantalla completa, con flechas, enlaces de beamer y pantalla negra o blanca (<code>B</code> / <code>W</code>).</td>
</tr>
</table>

## Instalar

**Requisitos**

1. [Node.js](https://nodejs.org) 20 o más nuevo.
2. Una distribución de LaTeX: [MiKTeX](https://miktex.org/download) (recomendado en Windows) o TeX Live. No hace falta `latexmk` ni Perl.

**Desde el código**

```bash
git clone https://github.com/pablo-reyes8/folio.git
cd folio
npm install
npm start
```

**Como aplicación de Windows**

```bash
npm run dist     # crea release/Folio Setup x.y.z.exe (instalador) y una versión portable
```

Usa el instalador: abre en menos de un segundo. El `.exe` portable se descomprime cada vez que se abre y tarda varios segundos. Pesa unos 100 MB porque trae su propio Chromium y Node.js, como VS Code o Slack; tus proyectos y LaTeX no van dentro.

## Primeros pasos

La primera vez, Folio pregunta dónde viven tus proyectos:

- **Abrir una carpeta de proyectos**: una carpeta con tus proyectos ya descomprimidos.
- **Importar un backup**: una carpeta con un `.zip` por proyecto (el formato de descarga de Overleaf). Se descomprime respetando las subcarpetas.
- **Empezar con una carpeta vacía.**

¿Quieres probarlo sin tus proyectos? `npm run demo` crea una carpeta de ejemplo con nueve documentos; después ábrela desde *Ajustes → Carpeta de proyectos*.

**La app y los proyectos están separados.** Este repositorio solo tiene la app; tus proyectos viven en otra carpeta (por defecto `../proyectos-overleaf`, al lado del repo) y nunca se suben a GitHub.

## Cómo se guarda todo

```
proyectos-overleaf/
├── Papers/                              ← carpeta (se anidan sin límite)
│   ├── .folio-folder.json               ← descripción de la carpeta (opcional)
│   └── Monetary Shocks and Credit Supply/  ← proyecto
│       ├── .folio.json                  ← estado, etiquetas, notas, archivo principal, motor
│       ├── main.tex
│       └── figures/…
└── Memo - Resultados preliminares/      ← proyecto suelto
```

- Un directorio es **proyecto** si tiene `.folio.json` o algún `.tex` en su raíz; si no, es **carpeta**.
- Los archivos de compilación (`.aux`, `.log`, `.pdf`, `.synctex.gz`) **no** ensucian tus proyectos: van a `%APPDATA%\folio\builds`, como hace el servicio de compilación de Overleaf.
- Las miniaturas quedan en `%APPDATA%\folio\thumbs`. También se pueden generar a mano: clic derecho en una carpeta → *Generar miniaturas*.

## Backup

*Ajustes → Hacer backup* crea `proyectos-para-overleaf-AAAA-MM-DD/`: el mismo árbol de carpetas con un `.zip` por proyecto. Cada zip se puede subir tal cual a Overleaf, y la carpeta entera se vuelve a importar en Folio (desde la bienvenida, *Nuevo → Importar carpeta* o `npm run import -- "<carpeta>"`).

## Atajos

| Dónde | Atajo | Acción |
| --- | --- | --- |
| Organizador | `Ctrl N` / `Ctrl Shift N` | Nuevo proyecto / nueva carpeta |
| | `Ctrl F` o `/` | Buscar |
| | `Enter`, `F2`, `Supr` | Abrir, renombrar, enviar a la papelera |
| | Flechas, `Ctrl`/`Shift` + clic | Moverse y seleccionar varios |
| | `Retroceso` | Subir a la carpeta superior |
| Proyecto | `Ctrl S` o `Ctrl Enter` | Guardar y compilar |
| | `Ctrl P` | Buscar archivo |
| | `Ctrl B`, `Ctrl I`, `Ctrl /` | Negrita, cursiva, comentar |
| | `Ctrl` + clic | Ir a la definición (`\ref`, `\cite`, `\input`) |
| | `Ctrl Alt →` / doble clic en el PDF | Del código al PDF / del PDF al código |
| | `F5` | Modo presentación |
| | `Ctrl W`, `Ctrl Tab`, `Alt ←` | Cerrar pestaña, cambiar de pestaña, volver al organizador |
| Presentación | Flechas, espacio, clic | Avanzar o retroceder |
| | `B` / `W`, `Esc` | Pantalla negra o blanca, salir |

## Cómo está hecho

Electron, [CodeMirror 6](https://codemirror.net) y [pdf.js](https://mozilla.github.io/pdf.js/), sin framework de interfaz. La compilación reimplementa en Node el ciclo que Overleaf corre dentro de Docker (motor → BibTeX/Biber → makeindex → motor, hasta estabilizar).

```
electron/   main.js (ventana e IPC) · workspace.js (organizador) · compiler.js (compilación y SyncTeX)
            logparser.js · importer.js (zip y backup) · settings.js · preload.js
src/        app.js · organizer.js · project.js · editor.js · pdfview.js (visor y presentación)
            texstats.js (estadísticas) · lib/ (DOM, íconos, componentes) · styles.css
scripts/    build.mjs (esbuild) · import-cli.mjs · demo-workspace.mjs
```

`F12` abre las herramientas de desarrollo.

## Licencia

AGPL-3.0. La lógica de compilación está inspirada en el servicio CLSI de [Overleaf](https://github.com/overleaf/overleaf) (AGPL-3.0). Usa CodeMirror (MIT), pdf.js (Apache 2.0), Inter y JetBrains Mono (OFL) y Latin Modern (GUST Font License).
