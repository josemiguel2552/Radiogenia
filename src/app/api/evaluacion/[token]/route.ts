import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { ESCALAS, GRAVEDADES, hashToken, normalizarErrores } from "@/lib/evaluacion";

export const dynamic = "force-dynamic";

/**
 * API del evaluador. Se identifica con el token de su enlace (no hay
 * cuenta). Nunca devuelve qué versión es cada conclusión.
 */
async function evaluador(token: string) {
  const db = createServiceClient();
  const { data } = await db.from("evaluacion_evaluadores").select("*").eq("token_hash", hashToken(token)).maybeSingle();
  return { db, ev: data as null | { id: string; estudio_id: string; nombre: string; casos: string[]; empezado: string | null; terminado: string | null } };
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { db, ev } = await evaluador(token);
  if (!ev) return NextResponse.json({ error: "enlace" }, { status: 404 });
  const [{ data: casos }, { data: respuestas }, { data: hallazgos }] = await Promise.all([
    db.from("evaluacion_casos").select("caso_id, hallazgos, conclusiones").eq("estudio_id", ev.estudio_id).in("caso_id", ev.casos),
    db.from("evaluacion_respuestas").select("*").eq("evaluador_id", ev.id),
    db.from("evaluacion_hallazgos").select("caso_id, idx, gravedad, en_conclusion").eq("evaluador_id", ev.id),
  ]);
  if (!ev.empezado) await db.from("evaluacion_evaluadores").update({ empezado: new Date().toISOString() }).eq("id", ev.id);
  const porId = new Map((casos || []).map((c: { caso_id: string }) => [c.caso_id, c]));
  return NextResponse.json({
    nombre: ev.nombre,
    terminado: Boolean(ev.terminado),
    casos: ev.casos.map((id) => porId.get(id)).filter(Boolean)
      .map((c) => {
        const x = c as { caso_id: string; hallazgos: string[]; conclusiones: { codigo: string; texto: string }[] };
        return { id: x.caso_id, hallazgos: x.hallazgos, conclusiones: x.conclusiones.map(({ codigo, texto }) => ({ codigo, texto })) };
      }),
    respuestas: (respuestas || []).map((r: Record<string, unknown>) => {
      const { evaluador_id: _e, actualizado: _a, ...resto } = r;
      void _e; void _a;
      return resto;
    }),
    hallazgos: hallazgos || [],
  });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { db, ev } = await evaluador(token);
  if (!ev) return NextResponse.json({ error: "enlace" }, { status: 404 });
  const body = await req.json().catch(() => ({}));

  if (body.accion === "terminar") {
    await db.from("evaluacion_evaluadores").update({ terminado: new Date().toISOString() }).eq("id", ev.id);
    return NextResponse.json({ ok: true });
  }

  const caso = String(body.caso_id || ""), codigo = String(body.codigo || "");
  if (!ev.casos.includes(caso)) return NextResponse.json({ error: "caso" }, { status: 400 });

  // Clasificación de un hallazgo por el radiólogo.
  if (body.accion === "hallazgo") {
    const idx = Number(body.idx);
    const { data: hc } = await db.from("evaluacion_casos").select("hallazgos").eq("estudio_id", ev.estudio_id).eq("caso_id", caso).maybeSingle();
    if (!hc || !Number.isInteger(idx) || idx < 0 || idx >= (hc.hallazgos as string[]).length) return NextResponse.json({ error: "idx" }, { status: 400 });
    const fh: Record<string, unknown> = { evaluador_id: ev.id, caso_id: caso, idx, actualizado: new Date().toISOString() };
    if (body.gravedad !== undefined) {
      if (body.gravedad !== null && !(GRAVEDADES as readonly string[]).includes(body.gravedad)) return NextResponse.json({ error: "gravedad" }, { status: 400 });
      fh.gravedad = body.gravedad;
    }
    if (body.en_conclusion !== undefined) fh.en_conclusion = body.en_conclusion === null ? null : Boolean(body.en_conclusion);
    const { error } = await db.from("evaluacion_hallazgos").upsert(fh, { onConflict: "evaluador_id,caso_id,idx" });
    if (error) return NextResponse.json({ error: "guardar" }, { status: 500 });
    return NextResponse.json({ ok: true });
  }
  const { data: c } = await db.from("evaluacion_casos").select("conclusiones").eq("estudio_id", ev.estudio_id).eq("caso_id", caso).maybeSingle();
  if (!c || !(c.conclusiones as { codigo: string }[]).some((x) => x.codigo === codigo)) return NextResponse.json({ error: "codigo" }, { status: 400 });

  const fila: Record<string, unknown> = { evaluador_id: ev.id, caso_id: caso, codigo, actualizado: new Date().toISOString() };
  for (const e of ESCALAS) {
    if (body[e] === null) fila[e] = null;
    else if (body[e] !== undefined) {
      const n = Number(body[e]);
      if (!Number.isInteger(n) || n < 1 || n > 5) return NextResponse.json({ error: e }, { status: 400 });
      fila[e] = n;
    }
  }
  if (body.firmaria !== undefined) fila.firmaria = body.firmaria === null ? null : Boolean(body.firmaria);
  if (body.errores !== undefined) {
    if (body.errores === null) fila.errores = null;
    else {
      const e = normalizarErrores(body.errores);
      if (!e) return NextResponse.json({ error: "errores" }, { status: 400 });
      fila.errores = e;
    }
  }
  if (body.comentario !== undefined) fila.comentario = String(body.comentario || "").slice(0, 2000) || null;
  const { error } = await db.from("evaluacion_respuestas").upsert(fila, { onConflict: "evaluador_id,caso_id,codigo" });
  if (error) return NextResponse.json({ error: "guardar" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
