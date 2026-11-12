import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { createServiceClient } from "@/lib/supabase/service";
import { toErrorResponse } from "@/lib/api-error";
import { hashToken, nuevoToken } from "@/lib/evaluacion";
import { caducidadEnlace, DIAS_ENLACE } from "@/lib/descargas";

export const dynamic = "force-dynamic";

/** Enlaces de descarga de la versión local, con su uso. */
export async function GET() {
  try {
    await requireAdmin();
    const db = createServiceClient();
    const { data } = await db.from("descarga_enlaces").select("*").order("creado", { ascending: false });
    return NextResponse.json({
      enlaces: (data || []).map((e) => ({ ...e, caduca: caducidadEnlace(e)?.toISOString() ?? null })),
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** { accion: "crear", etiqueta } → enlace (solo se muestra ahora); { accion: "revocar", id }. */
export async function POST(req: NextRequest) {
  try {
    await requireAdmin();
    const db = createServiceClient();
    const body = (await req.json()) as { accion?: string; etiqueta?: string; id?: string };
    if (body.accion === "crear") {
      const etiqueta = (body.etiqueta || "").trim().slice(0, 120);
      if (!etiqueta) return NextResponse.json({ error: "etiqueta" }, { status: 400 });
      const token = nuevoToken();
      const { error } = await db.from("descarga_enlaces").insert({ token_hash: hashToken(token), etiqueta, dias: DIAS_ENLACE });
      if (error) throw error;
      return NextResponse.json({ enlace: `${req.nextUrl.origin}/descarga/${token}` });
    }
    if (body.accion === "revocar" && body.id) {
      const { error } = await db.from("descarga_enlaces").update({ revocado: true }).eq("id", body.id);
      if (error) throw error;
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "accion" }, { status: 400 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
