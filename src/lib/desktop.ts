/**
 * Whether this bundle is the downloadable build, as the BROWSER sees it.
 *
 * Deliberately a separate, public flag from the server-side local-mode
 * switch in local-mode.ts. That one turns authentication off and must
 * never be something a browser can claim; this one only changes what the
 * interface offers, and the page genuinely needs to know.
 *
 * It is baked in at build time by scripts/desktop-build.mjs, so the
 * hosted product cannot have it on: it is not a runtime setting there,
 * it is absent from the bundle entirely.
 */
export function isDesktopBuild(): boolean {
  return process.env.NEXT_PUBLIC_RADIOGENAI_DESKTOP === "1";
}
