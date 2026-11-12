"use client";

/**
 * The downloadable version, from the inside.
 *
 * It is not on sale and is not offered anywhere in the product, so this
 * is the only place a licence can be obtained: `/api/local/license`
 * refuses anyone who is not an administrator. When it does go on sale
 * that route's `requireAdmin` becomes the subscription check already
 * written beneath it, and this panel stays as it is — a way to issue a
 * licence by hand for a trial, a hospital or a refund.
 *
 * The licence is re-issued on every click rather than stored. A
 * cancelled subscription then simply stops producing new ones and the
 * copy on the customer's machine runs out by itself, which is why there
 * is no revocation list for an offline machine to go and consult.
 */

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AdminDescargas } from "./admin-descargas";
import { Card, CardContent } from "@/components/ui/card";
import {
  AlertTriangle, Check, Copy, Download, KeyRound, Loader2, Monitor,
} from "lucide-react";

interface Issued {
  token: string;
  plan: string;
  expiresInDays: number;
}

const REPO = "https://github.com/josemiguel2552/Radiogenia/releases/latest";

export function AdminLocalTab() {
  const [issued, setIssued] = useState<Issued | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  async function issue() {
    setLoading(true);
    setError("");
    setCopied(false);
    try {
      const res = await fetch("/api/local/license");
      const body = await res.json();
      if (!res.ok) {
        setError(
          body.error === "licensing_unavailable"
            ? "Falta LICENSE_PRIVATE_KEY en el servidor: sin ella no se pueden firmar licencias."
            : body.error === "not_available"
              ? "Solo un administrador puede emitir licencias."
              : "No se pudo emitir la licencia.",
        );
        return;
      }
      setIssued(body);
    } catch {
      setError("No se pudo contactar con el servidor.");
    } finally {
      setLoading(false);
    }
  }

  async function copy() {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.token);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* the field is selectable by hand */ }
  }

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-base font-semibold text-gray-900 dark:text-white flex items-center gap-2">
          <Monitor className="h-4 w-4 text-brand" />
          Versión local
        </h3>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
          La aplicación de escritorio. No está a la venta ni se ofrece en ningún
          sitio de la plataforma: las licencias se emiten desde aquí.
        </p>
      </div>

      <AdminDescargas />

      {/* Issuing */}
      <Card>
        <CardContent className="p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="h-9 w-9 shrink-0 rounded-xl bg-brand-soft flex items-center justify-center">
              <KeyRound className="h-4 w-4 text-brand" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-gray-900 dark:text-white">Emitir una licencia</p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 leading-relaxed">
                Firmada para tu cuenta y válida 45 días. Se pega en la pantalla de
                activación de la aplicación instalada, que la comprueba sin red.
              </p>
            </div>
          </div>

          {error && (
            <p className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs leading-relaxed text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              {error}
            </p>
          )}

          {issued && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-gray-500 dark:text-gray-400">
                  Plan <span className="font-medium capitalize text-gray-700 dark:text-gray-200">{issued.plan}</span>
                  {" · "}{issued.expiresInDays} días
                </span>
                <button
                  onClick={copy}
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-medium text-brand hover:bg-brand-soft transition"
                >
                  {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copied ? "Copiada" : "Copiar"}
                </button>
              </div>
              <textarea
                readOnly
                value={issued.token}
                rows={3}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full resize-none break-all rounded-lg border border-gray-200 dark:border-white/10
                           bg-gray-50 dark:bg-black/30 px-3 py-2 font-mono text-[0.68rem] leading-relaxed
                           text-gray-700 dark:text-gray-300"
              />
            </div>
          )}

          <Button onClick={issue} disabled={loading} size="sm">
            {loading ? (
              <span className="inline-flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" />Emitiendo…</span>
            ) : issued ? "Emitir otra" : "Emitir licencia"}
          </Button>
        </CardContent>
      </Card>

      {/* Installers */}
      <Card>
        <CardContent className="p-5 space-y-3">
          <div className="flex items-start gap-3">
            <div className="h-9 w-9 shrink-0 rounded-xl bg-brand-soft flex items-center justify-center">
              <Download className="h-4 w-4 text-brand" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-gray-900 dark:text-white">Instaladores</p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 leading-relaxed">
                Los construye el workflow de publicación al subir una etiqueta
                <code className="mx-1 rounded bg-gray-100 dark:bg-white/10 px-1 py-0.5 font-mono text-[0.68rem]">v*</code>
                — un .exe solo se puede construir en Windows y un .dmg solo en macOS,
                por eso no salen de aquí.
              </p>
            </div>
          </div>
          <a
            href={REPO}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline"
          >
            Ver la última publicación
          </a>
        </CardContent>
      </Card>

      {/* What the installed copy still needs from us */}
      <Card>
        <CardContent className="p-5">
          <p className="text-sm font-semibold text-gray-900 dark:text-white mb-2">Los modelos</p>
          <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">
            No caben en el instalador, así que la aplicación los descarga una vez
            tras instalarse, desde{" "}
            <code className="rounded bg-gray-100 dark:bg-white/10 px-1 py-0.5 font-mono text-[0.68rem]">radiogen.ai/models</code>.
            Tienen que estar ahí con estos nombres exactos, servidos con soporte
            de <span className="font-medium">Range</span> para que una descarga
            cortada se pueda reanudar:
          </p>
          <ul className="mt-2.5 space-y-1 text-xs text-gray-600 dark:text-gray-300">
            <li className="font-mono text-[0.7rem]">radiogenia-report-9b.gguf</li>
            <li className="font-mono text-[0.7rem]">radiogenia-voice-q5.bin</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
