import { NextResponse } from "next/server";
import { isLocalMode } from "@/lib/local-mode";
import { borrarInformesLocales, contarInformesLocales } from "@/lib/supabase/local-store";

/**
 * Los informes que la versión instalada guarda en este ordenador: cuántos
 * hay y cómo borrarlos. DELETE y no POST: una página ajena abierta en el
 * navegador no puede lanzarlo contra localhost sin permiso previo.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  if (!isLocalMode()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ informes: contarInformesLocales() });
}

export async function DELETE() {
  if (!isLocalMode()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    return NextResponse.json({ borrados: borrarInformesLocales() });
  } catch {
    return NextResponse.json({ error: "delete_failed" }, { status: 500 });
  }
}
