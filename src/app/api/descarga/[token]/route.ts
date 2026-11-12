import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { hashToken } from "@/lib/evaluacion";
import { caducidadEnlace, enlaceValido, FICHERO, type Plataforma } from "@/lib/descargas";
import { urlTemporalDeRelease } from "@/lib/github-release";

/**
 * Enlace de descarga de la versión local.
 *
 * GET sin parámetros: si el enlace vale y hasta cuándo (para la página).
 * GET ?f=windows|mac-arm64|mac-x64: cuenta la descarga (la primera fija
 * el comienzo de los 30 días) y redirige a una URL temporal del instalador.
 */

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = createServiceClient();
  const { data: e } = await db.from("descarga_enlaces").select("*").eq("token_hash", hashToken(token)).maybeSingle();
  if (!e || !enlaceValido(e)) return NextResponse.json({ valido: false }, { status: 404 });

  const f = req.nextUrl.searchParams.get("f") as Plataforma | null;
  if (!f) {
    return NextResponse.json({ valido: true, caduca: caducidadEnlace(e)?.toISOString() ?? null, dias: e.dias });
  }
  if (!(f in FICHERO)) return NextResponse.json({ error: "plataforma" }, { status: 400 });

  const url = await urlTemporalDeRelease("app", FICHERO[f]);
  if (!url) return NextResponse.json({ error: "no_disponible" }, { status: 503 });
  const ahora = new Date().toISOString();
  await db.from("descarga_enlaces").update({
    primera_descarga: e.primera_descarga ?? ahora,
    ultima_descarga: ahora,
    descargas: (e.descargas || 0) + 1,
  }).eq("id", e.id);
  return NextResponse.redirect(url, 302);
}
