"use client";
/**
 * Repartir la versión local: enlaces de descarga de 30 días, la licencia
 * que va dentro del instalador y los códigos de reactivación de 1 año.
 */
import "@/lib/i18n-descarga";
import { useCallback, useEffect, useState } from "react";
import { useT } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Check, Copy, KeyRound, Link2, Loader2 } from "lucide-react";

interface Enlace {
  id: string; etiqueta: string; creado: string; primera_descarga: string | null;
  descargas: number; revocado: boolean; caduca: string | null;
}

function Copiable({ texto }: { texto: string }) {
  const t = useT();
  const [ok, setOk] = useState(false);
  return (
    <div className="space-y-1.5">
      <div className="flex justify-end">
        <button
          onClick={() => navigator.clipboard.writeText(texto).then(() => { setOk(true); setTimeout(() => setOk(false), 2000); }).catch(() => {})}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-brand hover:bg-brand-soft"
        >
          {ok ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}{ok ? t("descadm.copied") : t("descadm.copy")}
        </button>
      </div>
      <textarea readOnly value={texto} rows={texto.length > 120 ? 3 : 1} onFocus={(e) => e.currentTarget.select()}
        className="w-full resize-none break-all rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 font-mono text-[0.7rem] text-gray-700 dark:border-white/10 dark:bg-black/30 dark:text-gray-300" />
    </div>
  );
}

const fecha = (s: string | null) => (s ? new Date(s).toLocaleDateString() : "–");

export function AdminDescargas() {
  const t = useT();
  const [enlaces, setEnlaces] = useState<Enlace[]>([]);
  const [etiqueta, setEtiqueta] = useState("");
  const [nuevo, setNuevo] = useState("");
  const [paraQuien, setParaQuien] = useState("");
  const [licInst, setLicInst] = useState("");
  const [codigo, setCodigo] = useState("");
  const [ocupado, setOcupado] = useState("");
  const [error, setError] = useState(false);

  const cargar = useCallback(() => {
    fetch("/api/admin/descargas").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setEnlaces(d.enlaces)).catch(() => setError(true));
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  async function accion(cuerpo: object) {
    const r = await fetch("/api/admin/descargas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    if (!r.ok) throw new Error();
    return r.json();
  }
  async function crear() {
    setOcupado("crear"); setError(false);
    try { const d = await accion({ accion: "crear", etiqueta }); setNuevo(d.enlace); setEtiqueta(""); cargar(); } catch { setError(true); } finally { setOcupado(""); }
  }
  async function revocar(id: string) {
    if (!confirm(t("descadm.revoke_confirm"))) return;
    try { await accion({ accion: "revocar", id }); cargar(); } catch { setError(true); }
  }
  async function emitir(tipo: "instalador" | "reactivacion") {
    setOcupado(tipo); setError(false);
    try {
      const q = new URLSearchParams({ tipo, ...(tipo === "reactivacion" && paraQuien ? { etiqueta: paraQuien } : {}) });
      const r = await fetch(`/api/local/license?${q}`);
      if (!r.ok) throw new Error();
      const d = await r.json();
      if (tipo === "instalador") setLicInst(d.token); else setCodigo(d.token);
    } catch { setError(true); } finally { setOcupado(""); }
  }

  const estadoDe = (e: Enlace) =>
    e.revocado ? t("descadm.revoked") : !e.primera_descarga ? t("descadm.unused") : e.caduca && new Date(e.caduca) < new Date() ? t("descadm.expired") : t("descadm.active");

  return (
    <Card>
      <CardContent className="space-y-5 p-5">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white"><Link2 className="h-4 w-4 text-brand" />{t("descadm.title")}</p>
          <p className="mt-1 text-xs leading-relaxed text-gray-500 dark:text-gray-400">{t("descadm.intro")}</p>
        </div>
        {error && <p className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">{t("descadm.error")}</p>}

        <section className="space-y-2">
          <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">{t("descadm.links")}</p>
          <div className="flex gap-2">
            <input value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)} placeholder={t("descadm.label")}
              className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm dark:border-white/10 dark:bg-black/30" />
            <Button size="sm" onClick={crear} disabled={!etiqueta.trim() || ocupado === "crear"}>
              {ocupado === "crear" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t("descadm.create")}
            </Button>
          </div>
          {nuevo && (<><p className="text-xs text-amber-700 dark:text-amber-400">{t("descadm.copy_now")}</p><Copiable texto={nuevo} /></>)}
          {enlaces.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left text-gray-500">
                  <tr>
                    <th className="py-1 pr-2">{t("descadm.col_label")}</th><th className="pr-2">{t("descadm.col_downloads")}</th>
                    <th className="pr-2">{t("descadm.col_first")}</th><th className="pr-2">{t("descadm.col_expires")}</th><th className="pr-2">{t("descadm.col_state")}</th><th />
                  </tr>
                </thead>
                <tbody className="text-gray-700 dark:text-gray-200">
                  {enlaces.map((e) => (
                    <tr key={e.id} className="border-t border-gray-100 dark:border-white/5">
                      <td className="py-1.5 pr-2">{e.etiqueta}</td><td className="pr-2">{e.descargas}</td>
                      <td className="pr-2">{fecha(e.primera_descarga)}</td><td className="pr-2">{fecha(e.caduca)}</td><td className="pr-2">{estadoDe(e)}</td>
                      <td>{!e.revocado && <button onClick={() => revocar(e.id)} className="text-red-600 hover:underline">{t("descadm.revoke")}</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="space-y-2">
          <p className="flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-gray-200"><KeyRound className="h-3.5 w-3.5 text-brand" />{t("descadm.installer_license")}</p>
          <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">{t("descadm.installer_help")}</p>
          <Button size="sm" variant="outline" onClick={() => emitir("instalador")} disabled={ocupado === "instalador"}>
            {ocupado === "instalador" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t("descadm.issue")}
          </Button>
          {licInst && <Copiable texto={licInst} />}
        </section>

        <section className="space-y-2">
          <p className="flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-gray-200"><KeyRound className="h-3.5 w-3.5 text-brand" />{t("descadm.reactivation")}</p>
          <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">{t("descadm.reactivation_help")}</p>
          <div className="flex gap-2">
            <input value={paraQuien} onChange={(e) => setParaQuien(e.target.value)} placeholder={t("descadm.reactivation_label")}
              className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm dark:border-white/10 dark:bg-black/30" />
            <Button size="sm" variant="outline" onClick={() => emitir("reactivacion")} disabled={ocupado === "reactivacion"}>
              {ocupado === "reactivacion" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t("descadm.issue")}
            </Button>
          </div>
          {codigo && <Copiable texto={codigo} />}
        </section>
      </CardContent>
    </Card>
  );
}
