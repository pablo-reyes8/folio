// Crea una carpeta de proyectos de ejemplo para probar Folio (y para las capturas del README).
//
//   npm run demo -- "<carpeta destino>"     (por defecto ../folio-demo)
//
// Los documentos usan TikZ/pgfplots para que las páginas tengan gráficas sin necesitar imágenes.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dest = path.resolve(process.argv[2] || path.join(here, '..', '..', 'folio-demo'));

const PRE = String.raw`\documentclass[11pt]{article}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\usepackage{microtype}
\usepackage{amsmath,amssymb}
\usepackage{booktabs}
\usepackage{graphicx}
\usepackage{xcolor}
\usepackage{tikz}
\usepackage{pgfplots}
\pgfplotsset{compat=1.17}
\usepgfplotslibrary{fillbetween}
\usepackage[margin=1in]{geometry}
\usepackage[colorlinks=true,linkcolor=black,citecolor=black,urlcolor=black]{hyperref}
`;

const plot = (fn, color, label, domain = '0:20') => String.raw`\addplot[thick,${color},domain=${domain},samples=60] {${fn}}; \addlegendentry{${label}}`;

const projects = [
  {
    folder: 'Tesis', name: 'Tesis doctoral - Redes de crédito', status: 'activo', tags: ['tesis', 'redes'], fav: true,
    desc: 'Capítulo 2 listo. Falta la sección de robustez y revisar la bibliografía.',
    main: PRE + String.raw`
\title{\textbf{Credit Networks and the Propagation of Shocks}\\[4pt]\large Doctoral Dissertation, Chapter 2}
\author{M. Rivera}
\date{\today}
\begin{document}
\maketitle
\begin{abstract}
We study how liquidity shocks propagate through a network of bilateral credit exposures. Using a stochastic propagation operator, we show that dense networks can diffuse shocks sparsely, and that a small set of intermediaries accounts for most of the systemic amplification. The framework nests the classical cascade models as a limiting case.
\end{abstract}
\section{Introduction}
Financial networks have become the standard lens to study systemic risk \cite{allen2000}. In this chapter we characterize the propagation operator
\begin{equation}
  \mathbf{x}_{t+1} = \alpha\, W \mathbf{x}_t + (1-\alpha)\,\boldsymbol{\varepsilon}_t, \qquad \rho(W) < 1,
  \label{eq:prop}
\end{equation}
and show in Figure~\ref{fig:ir} that the response to a unit shock decays geometrically.
\subsection{Related literature}
Cascade models treat default as a threshold event; we instead let exposures adjust continuously.
\subsection{Contribution}
We provide a closed-form decomposition of systemic amplification into direct and indirect channels.
\begin{figure}[h]
\centering
\begin{tikzpicture}
\begin{axis}[width=0.85\linewidth,height=6cm,xlabel={Periods after the shock},ylabel={Response},legend pos=north east,grid=major,grid style={gray!25}]
${plot('exp(-0.25*x)', 'black', 'Core banks')}
${plot('0.7*exp(-0.15*x)*cos(deg(0.4*x))', 'gray', 'Periphery')}
${plot('0.4*exp(-0.08*x)', 'black,dashed', 'Non-banks')}
\end{axis}
\end{tikzpicture}
\caption{Impulse response of exposures to a unit liquidity shock.}\label{fig:ir}
\end{figure}
\section{Data}
\subsection{Sources}
The sample covers 1{,}240 institutions and 38{,}000 bilateral exposures (Table~\ref{tab:desc}).
\subsection{Network construction}
\begin{table}[h]\centering
\caption{Descriptive statistics}\label{tab:desc}
\begin{tabular}{lrrr}\toprule
 & Mean & Std.\ dev. & N\\\midrule
Exposure (USD m) & 12.4 & 31.8 & 38{,}012\\
Degree & 30.6 & 18.2 & 1{,}240\\
Leverage & 9.1 & 3.4 & 1{,}240\\\bottomrule
\end{tabular}
\end{table}
\section{Model}
\subsection{Propagation operator}
The spectral radius of $W$ governs persistence; its leading eigenvector identifies systemic nodes.
\subsection{Identification}
\subsubsection{Instrumenting exposures}
We instrument exposures with pre-sample relationship lending.
\section{Conclusion}
Sparse diffusion in dense networks calls for targeted, link-level regulation.
\begin{thebibliography}{9}
\bibitem{allen2000} F. Allen and D. Gale. Financial contagion. \emph{Journal of Political Economy}, 2000.
\end{thebibliography}
\end{document}
`,
  },
  {
    folder: 'Papers', name: 'Monetary Shocks and Credit Supply', status: 'revision', tags: ['paper', 'macro'],
    desc: 'Enviado a revisión el 2 de noviembre. Responder al referee 2 sobre identificación.',
    main: PRE + String.raw`
\title{\textbf{Monetary Policy Surprises and the Supply of Credit}}
\author{M. Rivera \and J. Ortega}
\date{Working paper}
\begin{document}
\maketitle
\begin{abstract}
We identify monetary policy surprises from high-frequency movements in interest-rate futures and trace their effect on bank lending using local projections. A 25 basis point surprise reduces credit growth by 0.8 percentage points after four quarters, with larger effects for banks that rely on wholesale funding.
\end{abstract}
\section{Local projections}
For each horizon $h = 0, \dots, 12$ we estimate
\[ y_{i,t+h} - y_{i,t-1} = \alpha_i^h + \beta^h\, s_t + \gamma^h X_{i,t-1} + \varepsilon_{i,t+h}. \]
\begin{figure}[h]\centering
\begin{tikzpicture}
\begin{axis}[width=0.85\linewidth,height=6cm,xlabel={Quarters},ylabel={pp},grid=major,grid style={gray!25},legend pos=south east]
\addplot[name path=up,draw=none,domain=0:12,samples=40] {-0.8*(1-exp(-0.45*x))+0.25};
\addplot[name path=lo,draw=none,domain=0:12,samples=40] {-0.8*(1-exp(-0.45*x))-0.25};
\addplot[gray!25] fill between[of=up and lo];
${plot('-0.8*(1-exp(-0.45*x))', 'black', 'Credit growth', '0:12')}
\end{axis}
\end{tikzpicture}
\caption{Response of credit growth to a 25 bp surprise, 90\% bands.}
\end{figure}
\section{Results}
The effect is concentrated in banks with low deposit ratios, consistent with a funding channel.
\end{document}
`,
  },
  {
    folder: 'Papers', name: 'Contagion in Interbank Networks', status: 'activo', tags: ['paper', 'redes'],
    desc: 'Versión para Physica A. Reescribir la introducción.',
    main: PRE + String.raw`
\title{\textbf{When Dense Networks Diffuse Sparsely}}
\author{M. Rivera}
\date{\today}
\begin{document}
\maketitle
\begin{abstract}
We show that the effective propagation graph of a dense interbank network is sparse: a handful of links carries most of the stress. We provide exact expressions for the mean and variance of the propagated shock and test them on a cross-country panel.
\end{abstract}
\section{A small example}
\begin{figure}[h]\centering
\begin{tikzpicture}[every node/.style={circle,draw,thick,minimum size=9mm,font=\small},>=stealth]
\node[fill=black,text=white] (a) at (0,0) {A};
\node (b) at (2.4,1.2) {B}; \node (c) at (2.4,-1.2) {C};
\node (d) at (4.8,1.6) {D}; \node (e) at (4.8,0) {E}; \node (f) at (4.8,-1.6) {F};
\node (g) at (7.2,0.8) {G}; \node (hh) at (7.2,-0.8) {H};
\draw[->,very thick] (a) -- (b); \draw[->,very thick] (a) -- (c);
\draw[->,very thick] (b) -- (d); \draw[->,gray] (b) -- (e); \draw[->,very thick] (c) -- (f); \draw[->,gray] (c) -- (e);
\draw[->,gray] (d) -- (g); \draw[->,very thick] (e) -- (g); \draw[->,gray] (f) -- (hh); \draw[->,gray] (e) -- (hh);
\end{tikzpicture}
\caption{Effective propagation paths (thick) inside a dense exposure network.}
\end{figure}
The variance of the propagated shock satisfies $\operatorname{Var}(x) = \sum_k \lambda_k^{2t} \langle v_k, \varepsilon\rangle^2$.
\end{document}
`,
  },
  {
    folder: 'Papers', name: 'Draft - Auction Design', status: 'activo', tags: ['paper', 'subastas'],
    desc: 'Idea inicial. Hablar con el equipo de mercados.',
    main: PRE + String.raw`
\title{\textbf{Real-Time Feedback in Multi-Unit Auctions}}
\author{J. Ortega \and M. Rivera}
\date{Draft}
\begin{document}
\maketitle
\section{Motivation}
Central banks increasingly publish information while an auction is open. We ask whether this feedback changes bidding behaviour and revenue.
\begin{figure}[h]\centering
\begin{tikzpicture}
\begin{axis}[width=0.8\linewidth,height=5.5cm,ybar,bar width=12pt,xlabel={Bid shading (bp)},ylabel={Share of bids},grid=major,grid style={gray!25},xtick={0,5,10,15,20,25}]
\addplot[fill=black!70,draw=none] coordinates {(0,0.08) (5,0.22) (10,0.31) (15,0.21) (20,0.12) (25,0.06)};
\addplot[fill=black!25,draw=none] coordinates {(0,0.15) (5,0.30) (10,0.27) (15,0.16) (20,0.08) (25,0.04)};
\legend{Before, After}
\end{axis}
\end{tikzpicture}
\caption{Distribution of bid shading before and after real-time feedback.}
\end{figure}
\end{document}
`,
  },
  {
    folder: 'Clases', name: 'Econometría - Notas de clase', status: 'terminado', tags: ['docencia'],
    desc: 'Semestre 2026-1. Revisar los ejercicios del capítulo 4.',
    main: PRE + String.raw`
\title{\textbf{Econometría II}\\[4pt]\large Notas de clase}
\author{M. Rivera}
\date{2026}
\begin{document}
\maketitle
\section{Mínimos cuadrados}
El estimador de mínimos cuadrados ordinarios es
\begin{equation}\hat\beta = (X^\top X)^{-1} X^\top y, \qquad \operatorname{Var}(\hat\beta\mid X) = \sigma^2 (X^\top X)^{-1}.\end{equation}
\section{Series de tiempo}
Un proceso AR(1) $y_t = \phi y_{t-1} + \varepsilon_t$ es estacionario si $|\phi|<1$, y su función de autocorrelación es $\rho_k = \phi^k$.
\begin{figure}[h]\centering
\begin{tikzpicture}
\begin{axis}[width=0.8\linewidth,height=5.5cm,ybar,bar width=7pt,xlabel={Rezago $k$},ylabel={$\rho_k$},grid=major,grid style={gray!25},ymin=0]
\addplot[fill=black!70,draw=none,domain=1:15,samples=15] {0.8^x};
\end{axis}
\end{tikzpicture}
\caption{Autocorrelación de un AR(1) con $\phi=0.8$.}
\end{figure}
\end{document}
`,
  },
  {
    folder: 'Clases', name: 'Series de tiempo - Taller 2', status: 'archivado', tags: ['docencia'],
    desc: '',
    main: PRE + String.raw`
\title{\textbf{Taller 2: modelos ARIMA}}
\author{Series de tiempo}
\date{Entrega: 14 de marzo}
\begin{document}
\maketitle
\begin{enumerate}
\item Estime un ARIMA$(p,d,q)$ para la inflación mensual y justifique $d$ con una prueba de Dickey--Fuller.
\item Compare los criterios AIC y BIC para $p,q \in \{0,1,2,3\}$.
\item Pronostique 12 meses y grafique los intervalos de confianza.
\end{enumerate}
\end{document}
`,
  },
  {
    folder: 'Presentaciones', name: 'Seminario - Redes y riesgo sistémico', status: 'activo', tags: ['charla', 'redes'], fav: true,
    desc: 'Seminario del jueves. 20 minutos + preguntas.',
    main: String.raw`\documentclass{beamer}
\usetheme{Madrid}
\usecolortheme{beaver}
\usepackage{tikz}
\usepackage{pgfplots}
\pgfplotsset{compat=1.17}
\title{Credit Networks and Systemic Risk}
\subtitle{Research seminar}
\author{M. Rivera}
\date{\today}
\begin{document}
\frame{\titlepage}
\begin{frame}{Outline}\tableofcontents\end{frame}
\section{Motivation}
\begin{frame}{Why networks?}
\begin{itemize}
\item<1-> Exposures are bilateral and concentrated
\item<2-> A few intermediaries carry most of the stress
\item<3-> Policy should target links, not only institutions
\end{itemize}
\end{frame}
\section{Results}
\begin{frame}{Impulse responses}
\centering
\begin{tikzpicture}
\begin{axis}[width=0.85\linewidth,height=5.5cm,xlabel={Periods},grid=major,grid style={gray!25}]
\addplot[thick,red!60!black,domain=0:20,samples=60] {exp(-0.25*x)};
\addplot[thick,gray,domain=0:20,samples=60] {0.7*exp(-0.15*x)*cos(deg(0.4*x))};
\end{axis}
\end{tikzpicture}
\end{frame}
\begin{frame}{Takeaways}
\begin{enumerate}
\item Dense networks diffuse shocks sparsely
\item Targeting 5\% of the links removes 60\% of amplification
\end{enumerate}
\end{frame}
\end{document}
`,
  },
  {
    folder: 'Presentaciones', name: 'Avances - Reunión de equipo', status: 'terminado', tags: ['charla'],
    desc: 'Presentada el lunes.',
    main: String.raw`\documentclass{beamer}
\usetheme{Boadilla}
\usecolortheme{dove}
\title{Avances del proyecto}
\author{Equipo de investigación}
\date{\today}
\begin{document}
\frame{\titlepage}
\begin{frame}{Qué hicimos esta semana}
\begin{itemize}
\item Limpieza de la base de exposiciones
\item Primeras proyecciones locales
\item Borrador de la sección de datos
\end{itemize}
\end{frame}
\end{document}
`,
  },
  {
    folder: '', name: 'Memo - Resultados preliminares', status: 'activo', tags: ['memo'],
    desc: 'Para enviar al comité el viernes.',
    main: PRE + String.raw`
\begin{document}
\begin{center}{\Large\bfseries Memo: resultados preliminares}\\[4pt]\today\end{center}
\section*{Resumen}
Los resultados confirman que el canal de fondeo explica cerca de dos tercios del efecto de la política monetaria sobre el crédito.
\begin{table}[h]\centering
\begin{tabular}{lcc}\toprule
 & Efecto (pp) & Error estándar\\\midrule
Todos los bancos & $-0.82$ & $(0.21)$\\
Fondeo mayorista alto & $-1.31$ & $(0.34)$\\
Fondeo mayorista bajo & $-0.44$ & $(0.19)$\\\bottomrule
\end{tabular}
\end{table}
\end{document}
`,
  },
];

fs.mkdirSync(dest, { recursive: true });
const folderDesc = {
  Tesis: 'Doctorado en economía, 2024–2027.',
  Papers: 'Artículos en preparación y en revisión.',
  Clases: 'Material de los cursos que dicto.',
  Presentaciones: 'Charlas, seminarios y reuniones.',
};
for (const [f, d] of Object.entries(folderDesc)) {
  fs.mkdirSync(path.join(dest, f), { recursive: true });
  fs.writeFileSync(path.join(dest, f, '.folio-folder.json'), JSON.stringify({ description: d }, null, 2));
}
let i = 0;
for (const p of projects) {
  const dir = path.join(dest, p.folder, p.name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'main.tex'), p.main);
  const created = new Date(Date.now() - (projects.length - i++) * 86400000 * 6).toISOString();
  fs.writeFileSync(path.join(dir, '.folio.json'), JSON.stringify({
    id: crypto.randomUUID(), description: p.desc, tags: p.tags, status: p.status, favorite: !!p.fav, color: null,
    mainFile: 'main.tex', compiler: null, created, lastOpened: null, lastCompiled: null,
  }, null, 2));
}
console.log(`Proyectos de ejemplo creados en ${dest}`);
console.log('Ábrelos en Folio con Ajustes → Carpeta de proyectos → Cambiar…');
