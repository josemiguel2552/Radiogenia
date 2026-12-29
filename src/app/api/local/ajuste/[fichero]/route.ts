import { NextResponse } from "next/server";
import { checkLicense } from "@/lib/license";
import { isLocalMode } from "@/lib/local-mode";
import { urlTemporalDeRelease } from "@/lib/github-release";

/**
 * El modelo ajustado (cifrado) para las instalaciones con licencia.
 *
 * Con el repositorio privado, la app instalada no puede bajarlo de GitHub:
 * lo pide aquí con su licencia y se la redirige a una URL temporal. El
 * fichero sigue cifrado; la clave viaja en la licencia.
 */

export const dynamic = "force-dynamic";

const PERMITIDOS = new Set(["radiogenia-ajuste-2.enc", "radiogenia-ajuste-4.enc", "radiogenia-ajuste-27b.enc"]);

async function responder(req: Request, { params }: { params: Promise<{ fichero: string }> }) {
  if (isLocalMode()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { fichero } = await params;
  if (!PERMITIDOS.has(fichero)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!checkLicense(token).valid) return NextResponse.json({ error: "license" }, { status: 401 });
  const url = await urlTemporalDeRelease("modelo-ajustado", fichero);
  if (!url) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  return NextResponse.redirect(url, 302);
}

export const GET = responder;
export const HEAD = responder;
