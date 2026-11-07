/**
 * The fonts a radiologist can choose for a report, self-hosted.
 *
 * They used to be an `@import url(...)` to Google Fonts in globals.css,
 * which did not work: Tailwind v4 drops a remote import, so the built
 * stylesheet contained none of them and every "Poppins" or "Garamond" a
 * user picked silently rendered in a system fallback. Nobody would notice
 * from the code — only by looking at what the browser actually loaded.
 *
 * `next/font/google` downloads the files at BUILD time and serves them
 * from the application itself. That fixes the hosted product, and it is
 * the only form that can work at all in the downloadable version, which
 * runs on a machine with no internet: a webfont request to Google would
 * hang and the report would render in the wrong typeface — on the one
 * screen where the typeface is the point.
 *
 * Weights are kept to the ones the interface uses. Each extra weight is a
 * file in the installer and a file the browser may fetch.
 */

import {
  EB_Garamond,
  Inter,
  Lato,
  Open_Sans,
  Poppins,
  Roboto,
  Source_Sans_3,
} from "next/font/google";

// next/font requires literal values at every call site: it reads these
// at build time to fetch and subset the files, so a shared constant or a
// spread is a build error, however much repetition it costs.
//
// "latin-ext" as well as "latin" because Spanish and Portuguese need
// accented characters that "latin" alone does not cover in every family.
// "swap" so text is readable immediately and never invisible while a font
// loads, including from a slow disk on first launch.

export const inter = Inter({
  subsets: ["latin", "latin-ext"], display: "swap", variable: "--font-inter",
  weight: ["300", "400", "500", "600", "700"],
});
export const roboto = Roboto({
  subsets: ["latin", "latin-ext"], display: "swap", variable: "--font-roboto",
  weight: ["300", "400", "500", "700"],
});
export const poppins = Poppins({
  subsets: ["latin", "latin-ext"], display: "swap", variable: "--font-poppins",
  weight: ["300", "400", "500", "600", "700"],
});
export const lato = Lato({
  subsets: ["latin", "latin-ext"], display: "swap", variable: "--font-lato",
  weight: ["300", "400", "700"],
});
export const openSans = Open_Sans({
  subsets: ["latin", "latin-ext"], display: "swap", variable: "--font-opensans",
  weight: ["300", "400", "500", "600", "700"],
});
export const ebGaramond = EB_Garamond({
  subsets: ["latin", "latin-ext"], display: "swap", variable: "--font-garamond",
  weight: ["400", "500", "600", "700"],
});
export const sourceSans = Source_Sans_3({
  subsets: ["latin", "latin-ext"], display: "swap", variable: "--font-source",
  weight: ["300", "400", "500", "600", "700"],
});

/** Every font variable, for the single element that declares them. */
export const fontVariables = [
  inter.variable,
  roboto.variable,
  poppins.variable,
  lato.variable,
  openSans.variable,
  ebGaramond.variable,
  sourceSans.variable,
].join(" ");
