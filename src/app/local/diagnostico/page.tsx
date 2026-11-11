"use client";

/**
 * Qué está pasando por debajo, en una pantalla.
 *
 * El motivo es concreto: la aplicación falló en el ordenador de su
 * primer usuario con un "Internal server error" y no había forma de
 * saber por qué. Dos diagnósticos a ciegas seguidos, los dos
 * equivocados. Esto convierte esa conversación en un botón de copiar.
 *
 * Deliberadamente fea y densa: no es una pantalla de producto, es un
 * parte de averías. Lo único que tiene que hacer bien es decir la
 * verdad y caber en un portapapeles.
 */

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Check, Copy, RefreshCw, Stethoscope } from "lucide-react";
import { LocalHeader, LocalScreen } from "@/components/local/local-screen";

interface Diagnostico {
  carpetas: { modelos: string; binarios: string; registro: string | null };
  binarios: {
    carpetaExiste: boolean; cuantos: number;
    motorTexto: string | null; motorVoz: string | null;
    enSubcarpetas: boolean; sueltos: number;
  };
  modelos: {
    fichero: string; etiqueta: string; presente: boolean;
    bytes: number; esperado: number; aMedias: boolean;
  }[];
  ajuste?: { presente: boolean; ruta: string; bytes: number };
  nivel?: "9b" | "27b";
  motores: Record<"texto" | "voz", { url: string; ok: boolean; detalle: string }>;
  registro: string[];
}

const mb = (b: number) => `${(b / 1_000_000).toFixed(0)} MB`;

export default function DiagnosticoPage() {
  const [d, setD] = useState<Diagnostico | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [cargando, setCargando] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const res = await fetch("/api/local/diagnostico");
      setD(await res.json());
    } catch { /* la pantalla se queda como estaba */ }
    setCargando(false);
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  async function copiar() {
    if (!d) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(d, null, 2));
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch { /* el texto de abajo se puede seleccionar a mano */ }
  }

  const fila = (ok: boolean, titulo: string, detalle: string) => (
    <div key={titulo} className="flex items-start gap-2.5 py-1.5">
      <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${ok ? "bg-emerald-400" : "bg-red-400"}`} />
      <div className="min-w-0">
        <p className="text-[0.8rem] text-white/80">{titulo}</p>
        <p className="break-all font-mono text-[0.68rem] leading-relaxed text-white/35">{detalle}</p>
      </div>
    </div>
  );

  return (
    <LocalScreen footer="Esta pantalla no envía nada a ningún sitio. Copia y pega tú lo que quieras compartir.">
      <LocalHeader icon={<Stethoscope className="h-6 w-6" />} title="Diagnóstico">
        Qué hay instalado, qué falta y qué dijo el programa al arrancar.
      </LocalHeader>

      <div className="px-7 pb-7 space-y-5">
        {!d ? (
          <p className="text-center text-[0.8rem] text-white/40">Comprobando…</p>
        ) : (
          <>
            <section>
              <h2 className="mb-1 text-[0.68rem] font-medium uppercase tracking-wider text-white/35">Motores</h2>
              {fila(d.motores.texto.ok, "Motor de redacción", `${d.motores.texto.url || "sin URL"} · ${d.motores.texto.detalle}`)}
              {fila(d.motores.voz.ok, "Motor de voz", `${d.motores.voz.url} · ${d.motores.voz.detalle}`)}
              {d.nivel && fila(true, "Modelo de redacción", d.nivel === "27b" ? "27B (gráfica de ≥14 GB)" : "9B")}
              {d.ajuste && fila(d.ajuste.presente, "Modelo ajustado con casos reales",
                d.ajuste.presente
                  ? `cargado · ${Math.round(d.ajuste.bytes / 1e6)} MB`
                  : `no instalado · se descarga con una licencia válida (${d.ajuste.ruta})`)}
            </section>

            <section>
              <h2 className="mb-1 text-[0.68rem] font-medium uppercase tracking-wider text-white/35">Programas</h2>
              {fila(Boolean(d.binarios.motorTexto), "llama-server",
                d.binarios.motorTexto || `no está en ${d.carpetas.binarios || "(ruta desconocida)"}`)}
              {fila(Boolean(d.binarios.motorVoz), "whisper-server",
                d.binarios.motorVoz || `no está en ${d.carpetas.binarios || "(ruta desconocida)"}`)}
              {d.binarios.sueltos > 0 && (
                <p className="mt-1 text-[0.72rem] leading-relaxed text-amber-300/80">
                  Hay {d.binarios.sueltos} ficheros fuera de sus carpetas. Los dos motores
                  traen librerías con el mismo nombre: juntas, una pisa a la otra y el motor
                  de redacción no arranca.
                </p>
              )}
              {!d.binarios.carpetaExiste && (
                <p className="mt-1 text-[0.72rem] leading-relaxed text-amber-300/80">
                  La carpeta de programas no existe: el instalador se construyó sin ellos.
                </p>
              )}
            </section>

            <section>
              <h2 className="mb-1 text-[0.68rem] font-medium uppercase tracking-wider text-white/35">Modelos</h2>
              {d.modelos.map((m) => fila(
                m.presente,
                m.etiqueta,
                m.presente
                  ? `${mb(m.bytes)} de ${mb(m.esperado)}`
                  : m.aMedias ? "descarga a medias" : "no descargado",
              ))}
            </section>

            {d.registro.length > 0 && (
              <section>
                <h2 className="mb-1.5 text-[0.68rem] font-medium uppercase tracking-wider text-white/35">
                  Registro
                </h2>
                <pre className="max-h-56 overflow-auto rounded-xl border border-white/[0.07] bg-black/40 p-3
                                font-mono text-[0.62rem] leading-relaxed text-white/55 whitespace-pre-wrap break-all">
{d.registro.join("\n")}
                </pre>
              </section>
            )}

            <div className="flex gap-2 pt-1">
              <Button onClick={copiar} className="h-10 flex-1 rounded-xl bg-white/10 text-[0.82rem] hover:bg-white/15">
                <span className="inline-flex items-center gap-2">
                  {copiado ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiado ? "Copiado" : "Copiar todo"}
                </span>
              </Button>
              <Button onClick={cargar} disabled={cargando}
                className="h-10 rounded-xl bg-white/[0.06] px-3 hover:bg-white/10">
                <RefreshCw className={`h-3.5 w-3.5 ${cargando ? "animate-spin" : ""}`} />
              </Button>
            </div>
          </>
        )}
      </div>
    </LocalScreen>
  );
}
