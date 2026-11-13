"use client";

/**
 * Evaluación ciega de conclusiones: una pantalla por caso, con los
 * hallazgos arriba y las conclusiones (en orden aleatorio, sin saber de
 * quién es cada una) debajo. Cada respuesta se guarda al momento.
 */
import "@/lib/i18n-evaluacion";
import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { UIPrefsProvider } from "@/lib/ui-prefs";
import { useT } from "@/lib/i18n";
import { Check, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";

const ESCALAS = ["correccion", "exhaustividad", "priorizacion", "agrupacion", "global"] as const;
type Escala = (typeof ESCALAS)[number];
type Resp = Partial<Record<Escala, number | null>> & { firmaria?: boolean | null; comentario?: string | null; errores?: string[] | null };
type Hall = { gravedad?: string | null; en_conclusion?: boolean | null };
const ERRORES = ["ninguno", "no_dictado", "lateralidad", "sentido", "omision_grave", "otro"] as const;
const GRAVEDADES = ["grave", "relevante", "incidental"] as const;
const hallLista = (h?: Hall) => !!h && !!h.gravedad && typeof h.en_conclusion === "boolean";
interface Caso { id: string; hallazgos: string[]; conclusiones: { codigo: string; texto: string }[] }

const completa = (r?: Resp) => !!r && ESCALAS.every((e) => typeof r[e] === "number") && typeof r.firmaria === "boolean" && Array.isArray(r.errores) && r.errores.length > 0;
const fmt = (s: string, ...a: (string | number)[]) => a.reduce<string>((x, v, i) => x.replace(`{${i}}`, String(v)), s);

function Pagina({ token }: { token: string }) {
  const t = useT();
  const [datos, setDatos] = useState<{ nombre: string; terminado: boolean; casos: Caso[] } | null>(null);
  const [error, setError] = useState(false);
  const [resp, setResp] = useState<Record<string, Resp>>({});
  const [hall, setHall] = useState<Record<string, Hall>>({});
  const [i, setI] = useState(-1); // -1 = instrucciones
  const [estado, setEstado] = useState<"" | "guardando" | "ok" | "error">("");
  const [terminado, setTerminado] = useState(false);
  const temporizadores = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    fetch(`/api/evaluacion/${token}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => {
      setDatos(d);
      setTerminado(d.terminado);
      const m: Record<string, Resp> = {};
      for (const r of d.respuestas as (Resp & { caso_id: string; codigo: string })[]) m[`${r.caso_id}|${r.codigo}`] = r;
      setResp(m);
      const hm: Record<string, Hall> = {};
      for (const h of (d.hallazgos || []) as (Hall & { caso_id: string; idx: number })[]) hm[`${h.caso_id}|${h.idx}`] = h;
      setHall(hm);
    }).catch(() => setError(true));
  }, [token]);

  const guardar = useCallback((caso: string, codigo: string, cambios: Resp, retraso = 0) => {
    const k = `${caso}|${codigo}`;
    setResp((p) => ({ ...p, [k]: { ...p[k], ...cambios } }));
    clearTimeout(temporizadores.current[k]);
    const enviar = async (intento = 0) => {
      setEstado("guardando");
      try {
        const r = await fetch(`/api/evaluacion/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ caso_id: caso, codigo, ...cambios }) });
        if (!r.ok) throw new Error();
        setEstado("ok");
      } catch {
        setEstado("error");
        if (intento < 5) setTimeout(() => enviar(intento + 1), 2000 * (intento + 1));
      }
    };
    temporizadores.current[k] = setTimeout(() => enviar(), retraso);
  }, [token]);

  const guardarHallazgo = useCallback((caso: string, idx: number, cambios: Hall) => {
    const k = `${caso}|${idx}`;
    setHall((p) => ({ ...p, [k]: { ...p[k], ...cambios } }));
    const enviar = async (intento = 0) => {
      setEstado("guardando");
      try {
        const r = await fetch(`/api/evaluacion/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "hallazgo", caso_id: caso, idx, ...cambios }) });
        if (!r.ok) throw new Error();
        setEstado("ok");
      } catch {
        setEstado("error");
        if (intento < 5) setTimeout(() => enviar(intento + 1), 2000 * (intento + 1));
      }
    };
    enviar();
  }, [token]);

  const casos = useMemo(() => datos?.casos || [], [datos]);
  const casoCompleto = useCallback((c: Caso) => c.conclusiones.every((x) => completa(resp[`${c.id}|${x.codigo}`])) && c.hallazgos.every((_, k) => hallLista(hall[`${c.id}|${k}`])), [resp, hall]);
  const hechos = useMemo(() => casos.filter(casoCompleto).length, [casos, casoCompleto]);
  const primeroPendiente = casos.findIndex((c) => !casoCompleto(c));

  if (error) return <Marco><p className="text-base">{t("eval.bad_link")}</p></Marco>;
  if (!datos) return <Marco><p className="flex items-center gap-2 text-base"><Loader2 className="h-4 w-4 animate-spin" />{t("eval.loading")}</p></Marco>;
  if (terminado) return <Marco><h1 className="mb-3 text-2xl font-semibold">{t("eval.done_title")}</h1><p className="text-base">{t("eval.done")}</p></Marco>;

  if (i < 0) {
    return (
      <Marco>
        <h1 className="mb-1 text-2xl font-semibold">{t("eval.title")}</h1>
        <p className="mb-5 text-slate-500">{fmt(t("eval.hello"), datos.nombre)} · {fmt(t("eval.progress"), hechos, casos.length)}</p>
        <div className="space-y-3 text-[15px] leading-relaxed">
          <p>{t("eval.intro")}</p>
          <p>{t("eval.note_text")}</p>
          <p>{t("eval.note_valid")}</p>
          <p>{t("eval.note_context")}</p>
          <p className="text-slate-600">{t("eval.rules")}</p>
        </div>
        <h2 className="mb-2 mt-6 text-lg font-semibold">{t("eval.tasks_title")}</h2>
        <div className="space-y-2 text-[15px] leading-relaxed">
          <p>{t("eval.task1")}</p>
          <p className="text-sm text-slate-600">{t("eval.grav_help")}</p>
          <p>{t("eval.task2")}</p>
          <p className="text-sm text-slate-600">{t("eval.errors_help")}</p>
        </div>
        <h2 className="mb-2 mt-6 text-lg font-semibold">{t("eval.scales_title")}</h2>
        <div className="space-y-3">
          {ESCALAS.map((e) => (
            <div key={e} className="rounded-lg border border-slate-200 p-3">
              <p className="font-medium">{t(`eval.scale.${e}`)} <span className="font-normal text-slate-500">— {t(`eval.scale.${e}.q`)}</span></p>
              <ol className="mt-1 grid gap-0.5 text-sm text-slate-600">
                {[5, 4, 3, 2, 1].map((n) => <li key={n}><b className="inline-block w-5">{n}</b>{t(`eval.scale.${e}.${n}`)}</li>)}
              </ol>
            </div>
          ))}
          <div className="rounded-lg border border-slate-200 p-3 font-medium">{t("eval.sign")}</div>
        </div>
        <button onClick={() => setI(Math.max(0, primeroPendiente))} className="mt-6 w-full rounded-lg bg-slate-900 py-3 text-base font-medium text-white hover:bg-slate-800">
          {hechos > 0 ? t("eval.continue") : t("eval.start")}
        </button>
      </Marco>
    );
  }

  const caso = casos[i];
  const faltan = caso.conclusiones.reduce((s, x) => {
    const r = resp[`${caso.id}|${x.codigo}`];
    return s + ESCALAS.filter((e) => typeof r?.[e] !== "number").length + (typeof r?.firmaria === "boolean" ? 0 : 1) + (r?.errores?.length ? 0 : 1);
  }, 0) + caso.hallazgos.filter((_, k) => !hallLista(hall[`${caso.id}|${k}`])).length;
  const ultimo = i === casos.length - 1;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-2.5">
          <span className="text-sm font-semibold">{fmt(t("eval.case"), i + 1, casos.length)}</span>
          <div className="h-1.5 flex-1 overflow-hidden rounded bg-slate-200"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${(hechos / casos.length) * 100}%` }} /></div>
          <span className="w-24 text-right text-xs text-slate-500">
            {estado === "guardando" ? t("eval.saving") : estado === "error" ? <span className="text-red-600">{t("eval.save_error")}</span> : estado === "ok" ? <span className="inline-flex items-center gap-1 text-emerald-600"><Check className="h-3 w-3" />{t("eval.saved")}</span> : ""}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-5">
        <section className="mb-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">{t("eval.findings")}</h2>
          <p className="mb-3 text-sm text-slate-600">{t("eval.findings_task")} {t("eval.note_context")}</p>
          <ol className="space-y-3">
            {caso.hallazgos.map((h, k) => {
              const hv = hall[`${caso.id}|${k}`] || {};
              return (
                <li key={k} className={`rounded-lg border p-2.5 ${hallLista(hv) ? "border-emerald-200 bg-emerald-50/40" : "border-slate-200"}`}>
                  <p className="text-[15px] leading-relaxed"><b className="mr-1.5 text-slate-500">{k + 1}.</b>{h}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {GRAVEDADES.map((g) => (
                      <button key={g} onClick={() => guardarHallazgo(caso.id, k, { gravedad: g })}
                        className={`rounded-md border px-3 py-1.5 text-xs font-medium ${hv.gravedad === g ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white hover:border-slate-500"}`}>{t(`eval.grav.${g}`)}</button>
                    ))}
                    <span className="ml-2 text-xs text-slate-600">{t("eval.in_concl")}</span>
                    {[true, false].map((v) => (
                      <button key={String(v)} onClick={() => guardarHallazgo(caso.id, k, { en_conclusion: v })}
                        className={`rounded-md border px-3 py-1.5 text-xs font-medium ${hv.en_conclusion === v ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white hover:border-slate-500"}`}>{t(v ? "eval.yes" : "eval.no")}</button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        <div className="space-y-4">
          {caso.conclusiones.map((c) => (
            <Conclusion key={c.codigo} codigo={c.codigo} texto={c.texto} r={resp[`${caso.id}|${c.codigo}`] || {}}
              cambiar={(x, retraso) => guardar(caso.id, c.codigo, x, retraso)} />
          ))}
        </div>

        <nav className="mt-6 flex items-center gap-3">
          <button disabled={i === 0} onClick={() => { setI(i - 1); window.scrollTo(0, 0); }} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm disabled:opacity-40">
            <ChevronLeft className="h-4 w-4" />{t("eval.prev")}
          </button>
          <span className="flex-1 text-center text-sm text-amber-700">{faltan > 0 ? fmt(t("eval.pending"), faltan) : ""}</span>
          {ultimo ? (
            <button onClick={async () => {
              if (!confirm(t("eval.finish_confirm"))) return;
              await fetch(`/api/evaluacion/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "terminar" }) });
              setTerminado(true);
            }} className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-700">{t("eval.finish")}</button>
          ) : (
            <button onClick={() => { setI(i + 1); window.scrollTo(0, 0); }} className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800">
              {t("eval.next")}<ChevronRight className="h-4 w-4" />
            </button>
          )}
        </nav>
      </main>
    </div>
  );
}

function Conclusion({ codigo, texto, r, cambiar }: { codigo: string; texto: string; r: Resp; cambiar: (x: Resp, retraso?: number) => void }) {
  const t = useT();
  const [ayuda, setAyuda] = useState(false);
  const lista = completa(r);
  return (
    <section className={`rounded-xl border bg-white p-4 shadow-sm ${lista ? "border-emerald-300" : "border-slate-200"}`}>
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500">{fmt(t("eval.conclusion"), codigo)}</h3>
        {lista && <Check className="h-4 w-4 text-emerald-600" />}
      </div>
      <p className="mb-4 whitespace-pre-line rounded-lg bg-slate-50 p-3 text-[15px] leading-relaxed">{texto}</p>

      <div className="grid gap-3 md:grid-cols-2">
        {ESCALAS.map((e) => (
          <div key={e}>
            <p className="text-sm font-medium">{t(`eval.scale.${e}`)} <span className="font-normal text-slate-500">· {t(`eval.scale.${e}.q`)}</span></p>
            <div className="mt-1 flex gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} title={t(`eval.scale.${e}.${n}`)} onClick={() => cambiar({ [e]: n })}
                  className={`h-9 flex-1 rounded-md border text-sm font-medium transition ${r[e] === n ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white hover:border-slate-500"}`}>{n}</button>
              ))}
            </div>
            <p className="mt-0.5 min-h-[1.1rem] text-xs text-slate-500">{typeof r[e] === "number" ? t(`eval.scale.${e}.${r[e]}`) : ""}</p>
          </div>
        ))}
        <div>
          <p className="text-sm font-medium">{t("eval.sign")}</p>
          <div className="mt-1 flex gap-1.5">
            {[true, false].map((v) => (
              <button key={String(v)} onClick={() => cambiar({ firmaria: v })}
                className={`h-9 flex-1 rounded-md border text-sm font-medium ${r.firmaria === v ? (v ? "border-emerald-600 bg-emerald-600 text-white" : "border-red-600 bg-red-600 text-white") : "border-slate-300 bg-white hover:border-slate-500"}`}>
                {t(v ? "eval.yes" : "eval.no")}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-3">
        <p className="text-sm font-medium">{t("eval.errors")}</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {ERRORES.map((e) => {
            const on = !!r.errores?.includes(e);
            return (
              <button key={e} onClick={() => {
                const actual = r.errores || [];
                const nuevo = e === "ninguno" ? (on ? [] : ["ninguno"]) : (on ? actual.filter((x) => x !== e) : [...actual.filter((x) => x !== "ninguno"), e]);
                cambiar({ errores: nuevo.length ? nuevo : null });
              }} className={`rounded-md border px-3 py-1.5 text-xs font-medium ${on ? (e === "ninguno" ? "border-emerald-600 bg-emerald-600 text-white" : "border-red-600 bg-red-600 text-white") : "border-slate-300 bg-white hover:border-slate-500"}`}>{t(`eval.err.${e}`)}</button>
            );
          })}
        </div>
      </div>
      <textarea defaultValue={r.comentario || ""} onChange={(ev) => cambiar({ comentario: ev.target.value }, 800)} placeholder={t("eval.comment")} rows={2}
        className="mt-3 w-full rounded-md border border-slate-300 p-2 text-sm" />
      <button onClick={() => setAyuda(!ayuda)} className="mt-1 text-xs text-slate-500 underline">{t("eval.help")}</button>
      {ayuda && (
        <div className="mt-2 grid gap-2 text-xs text-slate-600 md:grid-cols-2">
          {ESCALAS.map((e) => (
            <div key={e}><b>{t(`eval.scale.${e}`)}</b>{[5, 4, 3, 2, 1].map((n) => <div key={n}>{n} · {t(`eval.scale.${e}.${n}`)}</div>)}</div>
          ))}
        </div>
      )}
    </section>
  );
}

function Marco({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900"><div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-sm">{children}</div></div>;
}

export default function EvaluacionPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  return <UIPrefsProvider><Pagina token={token} /></UIPrefsProvider>;
}
