import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { createServiceClient } from "@/lib/supabase/service";
import { toErrorResponse } from "@/lib/api-error";
import { asignarCasos, hashToken, nuevoToken, validarEstudio, type EstudioSubido } from "@/lib/evaluacion";

export const dynamic = "force-dynamic";

const enlace = (req: NextRequest, token: string) => `${req.nextUrl.origin}/evaluacion/${token}`;

/** Estudios, evaluadores y progreso; con ?exportar=<estudio> devuelve las respuestas con la clave. */
export async function GET(req: NextRequest) {
  try {
    await requireAdmin();
    const db = createServiceClient();
    const exportar = req.nextUrl.searchParams.get("exportar");
    if (exportar) {
      const [{ data: evs }, { data: clave }] = await Promise.all([
        db.from("evaluacion_evaluadores").select("id, nombre").eq("estudio_id", exportar),
        db.from("evaluacion_clave").select("caso_id, codigo, version").eq("estudio_id", exportar),
      ]);
      const ids = (evs || []).map((e: { id: string }) => e.id);
      const { data: resp } = ids.length ? await db.from("evaluacion_respuestas").select("*").in("evaluador_id", ids) : { data: [] };
      const nombre = new Map((evs || []).map((e: { id: string; nombre: string }) => [e.id, e.nombre]));
      // Una fila por versión: una conclusión compartida por varias versiones
      // (mismo texto) aporta su valoración a cada una.
      const versiones = new Map<string, string[]>();
      for (const k of (clave || []) as { caso_id: string; codigo: string; version: string }[]) {
        const id = `${k.caso_id}|${k.codigo}`;
        versiones.set(id, [...(versiones.get(id) || []), k.version]);
      }
      const filas = (resp || []).flatMap((r: Record<string, unknown>) => {
        const vs = versiones.get(`${r.caso_id}|${r.codigo}`) || [];
        return vs.map((version) => ({ evaluador: nombre.get(r.evaluador_id as string), ...r, version, compartida: vs.length > 1 }));
      });
      // Clasificación de los hallazgos por cada evaluador (validación de la gravedad y de la referencia).
      const { data: hall } = ids.length ? await db.from("evaluacion_hallazgos").select("*").in("evaluador_id", ids) : { data: [] };
      const hallazgos = (hall || []).map((h: Record<string, unknown>) => ({ evaluador: nombre.get(h.evaluador_id as string), ...h }));
      return NextResponse.json({ filas, hallazgos });
    }
    const [{ data: estudios }, { data: evs }, { data: casos }] = await Promise.all([
      db.from("evaluacion_estudios").select("*").order("creado", { ascending: false }),
      db.from("evaluacion_evaluadores").select("id, estudio_id, nombre, casos, empezado, terminado"),
      db.from("evaluacion_casos").select("estudio_id, caso_id, conclusiones"),
    ]);
    const nConc = new Map((casos || []).map((c: { estudio_id: string; caso_id: string; conclusiones: unknown[] }) => [`${c.estudio_id}|${c.caso_id}`, c.conclusiones.length]));
    const ids = (evs || []).map((e: { id: string }) => e.id);
    const { data: resp } = ids.length ? await db.from("evaluacion_respuestas").select("evaluador_id, correccion, exhaustividad, priorizacion, agrupacion, global, firmaria").in("evaluador_id", ids) : { data: [] };
    const completas = new Map<string, number>();
    for (const r of (resp || []) as Record<string, unknown>[]) {
      if (["correccion", "exhaustividad", "priorizacion", "agrupacion", "global", "firmaria"].every((k) => r[k] !== null && r[k] !== undefined))
        completas.set(r.evaluador_id as string, (completas.get(r.evaluador_id as string) || 0) + 1);
    }
    return NextResponse.json({
      estudios: (estudios || []).map((e: { id: string; nombre: string; creado: string }) => ({
        ...e,
        evaluadores: (evs || []).filter((v: { estudio_id: string }) => v.estudio_id === e.id).map((v: { id: string; nombre: string; casos: string[]; empezado: string | null; terminado: string | null }) => ({
          id: v.id, nombre: v.nombre, casos: v.casos.length, empezado: v.empezado, terminado: v.terminado,
          respondidas: completas.get(v.id) || 0,
          total: v.casos.reduce((s, c) => s + (nConc.get(`${e.id}|${c}`) || 0), 0),
        })),
      })),
    });
  } catch (e) {
    return toErrorResponse(e);
  }
}

/** Sube un estudio (crea enlaces) o genera un enlace nuevo para un evaluador. Los enlaces solo se ven aquí, una vez. */
export async function POST(req: NextRequest) {
  try {
    await requireAdmin();
    const db = createServiceClient();
    const body = await req.json();

    if (body.accion === "nuevo_enlace") {
      const token = nuevoToken();
      const { error } = await db.from("evaluacion_evaluadores").update({ token_hash: hashToken(token) }).eq("id", String(body.evaluador_id));
      if (error) throw error;
      return NextResponse.json({ enlace: enlace(req, token) });
    }

    if (body.accion === "nuevo_evaluador") {
      const estudio = String(body.estudio_id || ""), nombre = String(body.nombre || "").trim();
      const n = Math.max(1, Math.min(500, Number(body.casos) || 50));
      if (!estudio || !nombre) return NextResponse.json({ error: "Falta el nombre del evaluador." }, { status: 400 });
      const [{ data: casos }, { data: evs }] = await Promise.all([
        db.from("evaluacion_casos").select("caso_id").eq("estudio_id", estudio),
        db.from("evaluacion_evaluadores").select("casos").eq("estudio_id", estudio),
      ]);
      if (!casos?.length) return NextResponse.json({ error: "Estudio sin casos." }, { status: 400 });
      const lista = asignarCasos((casos as { caso_id: string }[]).map((c) => c.caso_id), ((evs || []) as { casos: string[] }[]).map((e) => e.casos), n);
      const token = nuevoToken();
      const { error } = await db.from("evaluacion_evaluadores").insert({ estudio_id: estudio, nombre, token_hash: hashToken(token), casos: lista });
      if (error) throw error;
      return NextResponse.json({ enlace: enlace(req, token), nombre, casos: lista.length });
    }

    const est = body.estudio as EstudioSubido;
    const problema = validarEstudio(est);
    if (problema) return NextResponse.json({ error: problema }, { status: 400 });
    const { data: nuevo, error: e1 } = await db.from("evaluacion_estudios").insert({ nombre: est.nombre.trim() }).select("id").single();
    if (e1 || !nuevo) throw e1 || new Error("estudio");
    const id = (nuevo as { id: string }).id;
    const { error: e2 } = await db.from("evaluacion_casos").insert(est.casos.map((c) => ({
      estudio_id: id, caso_id: c.id, hallazgos: c.hallazgos, conclusiones: c.conclusiones.map(({ codigo, texto }) => ({ codigo, texto })),
    })));
    if (e2) throw e2;
    const { error: e3 } = await db.from("evaluacion_clave").insert(est.casos.flatMap((c) => c.conclusiones.flatMap((x) => x.versiones.map((version) => ({ estudio_id: id, caso_id: c.id, codigo: x.codigo, version })))));
    if (e3) throw e3;
    const enlaces: { nombre: string; enlace: string }[] = [];
    for (const ev of est.evaluadores || []) {
      const token = nuevoToken();
      const { error } = await db.from("evaluacion_evaluadores").insert({ estudio_id: id, nombre: ev.nombre.trim(), token_hash: hashToken(token), casos: ev.casos });
      if (error) throw error;
      enlaces.push({ nombre: ev.nombre, enlace: enlace(req, token) });
    }
    return NextResponse.json({ estudio_id: id, enlaces });
  } catch (e) {
    return toErrorResponse(e);
  }
}
