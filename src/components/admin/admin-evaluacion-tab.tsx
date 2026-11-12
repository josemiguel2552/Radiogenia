"use client";

/** Panel de la evaluación ciega: subir el estudio, enlaces, progreso y exportación. */
import "@/lib/i18n-evaluacion";
import { useCallback, useEffect, useState } from "react";
import { useT } from "@/lib/i18n";
import { Button } from "@/components/ui/button";

interface Evaluador { id: string; nombre: string; casos: number; empezado: string | null; terminado: string | null; respondidas: number; total: number }
interface Estudio { id: string; nombre: string; creado: string; evaluadores: Evaluador[] }

export function AdminEvaluacionTab() {
  const t = useT();
  const [estudios, setEstudios] = useState<Estudio[]>([]);
  const [enlaces, setEnlaces] = useState<{ nombre: string; enlace: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [copiado, setCopiado] = useState<string | null>(null);
  const cargar = useCallback(() => {
    fetch("/api/admin/evaluacion").then((r) => r.json()).then((d) => setEstudios(d.estudios || [])).catch(() => {});
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  async function subir(f: File) {
    setError(null);
    try {
      const estudio = JSON.parse(await f.text());
      const r = await fetch("/api/admin/evaluacion", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ estudio }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || t("evaladm.error"));
      setEnlaces(d.enlaces);
      cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("evaladm.error"));
    }
  }
  async function nuevoEnlace(ev: Evaluador) {
    if (!confirm(t("evaladm.new_link_confirm"))) return;
    const r = await fetch("/api/admin/evaluacion", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "nuevo_enlace", evaluador_id: ev.id }) });
    const d = await r.json();
    if (d.enlace) setEnlaces([{ nombre: ev.nombre, enlace: d.enlace }]);
  }
  async function exportar(e: Estudio) {
    const d = await fetch(`/api/admin/evaluacion?exportar=${e.id}`).then((r) => r.json());
    const blob = new Blob([JSON.stringify({ conclusiones: d.filas, hallazgos: d.hallazgos || [] }, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `evaluacion-${e.nombre.replace(/\W+/g, "_")}.json`;
    a.click();
  }
  async function nuevoEvaluador(e: Estudio, nombre: string, casos: number) {
    setError(null);
    const r = await fetch("/api/admin/evaluacion", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "nuevo_evaluador", estudio_id: e.id, nombre, casos }) });
    const d = await r.json();
    if (!r.ok) { setError(d.error || t("evaladm.error")); return; }
    setEnlaces([{ nombre: d.nombre, enlace: d.enlace }]);
    cargar();
  }
  const copiar = (s: string) => { navigator.clipboard?.writeText(s); setCopiado(s); setTimeout(() => setCopiado(null), 1500); };

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">{t("evaladm.intro")}</p>
      <p className="text-sm text-muted-foreground">{t("evaladm.intro_add")}</p>
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted">
        {t("evaladm.upload")}
        <input type="file" accept="application/json,.json" className="hidden" onChange={(e) => e.target.files?.[0] && subir(e.target.files[0])} />
      </label>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {enlaces.length > 0 && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 dark:bg-amber-950/30">
          <p className="mb-2 text-sm font-medium">{t("evaladm.links")}</p>
          {enlaces.map((l) => (
            <div key={l.enlace} className="flex items-center gap-2 py-1 text-xs">
              <span className="w-32 shrink-0 font-medium">{l.nombre}</span>
              <code className="flex-1 truncate">{l.enlace}</code>
              <Button size="sm" variant="outline" onClick={() => copiar(l.enlace)}>{copiado === l.enlace ? t("evaladm.copied") : t("evaladm.copy")}</Button>
            </div>
          ))}
        </div>
      )}
      <h3 className="text-sm font-semibold">{t("evaladm.studies")}</h3>
      {estudios.map((e) => (
        <div key={e.id} className="rounded-md border p-3">
          <div className="mb-2 flex items-center gap-2">
            <span className="font-medium">{e.nombre}</span>
            <span className="text-xs text-muted-foreground">{new Date(e.creado).toLocaleString()}</span>
            <Button size="sm" variant="outline" className="ml-auto" onClick={() => exportar(e)}>{t("evaladm.export")}</Button>
          </div>
          <NuevoEvaluador onCrear={(nombre, casos) => nuevoEvaluador(e, nombre, casos)} />
          {e.evaluadores.map((v) => (
            <div key={v.id} className="flex items-center gap-3 py-1 text-sm">
              <span className="w-32 shrink-0">{v.nombre}</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded bg-muted"><div className="h-full bg-emerald-500" style={{ width: `${v.total ? (v.respondidas / v.total) * 100 : 0}%` }} /></div>
              <span className="w-48 text-xs text-muted-foreground">{t("evaladm.progress").replace("{0}", String(v.respondidas)).replace("{1}", String(v.total))}</span>
              <span className="w-24 text-xs">{v.terminado ? t("evaladm.finished") : v.empezado ? t("evaladm.started") : t("evaladm.not_started")}</span>
              <Button size="sm" variant="ghost" onClick={() => nuevoEnlace(v)}>{t("evaladm.new_link")}</Button>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function NuevoEvaluador({ onCrear }: { onCrear: (nombre: string, casos: number) => void }) {
  const t = useT();
  const [nombre, setNombre] = useState("");
  const [casos, setCasos] = useState(50);
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md bg-muted/50 p-2 text-sm">
      <span className="font-medium">{t("evaladm.add")}</span>
      <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder={t("evaladm.add_name")} className="h-8 flex-1 rounded border bg-background px-2" />
      <label className="flex items-center gap-1 text-xs">{t("evaladm.add_cases")}
        <input type="number" min={1} max={500} value={casos} onChange={(e) => setCasos(Number(e.target.value) || 50)} className="h-8 w-16 rounded border bg-background px-2" />
      </label>
      <Button size="sm" disabled={!nombre.trim()} onClick={() => { onCrear(nombre.trim(), casos); setNombre(""); }}>{t("evaladm.add_button")}</Button>
    </div>
  );
}
