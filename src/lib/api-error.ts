import { NextResponse } from "next/server";

const KNOWN_CLIENT_MESSAGES = new Set([
  "Unauthorized",
  "Forbidden",
  "User is not a member of any organization",
  "Missing name or slug",
  "Missing organization id",
  "userId required",
  "email and password required",
  "Password must be at least 6 characters",
  "No valid fields to update",
  "Missing id",
]);

function isClientSafe(message: string): boolean {
  if (KNOWN_CLIENT_MESSAGES.has(message)) return true;
  if (message.startsWith("duplicate key") || message.includes("already exists")) return true;
  if (message.includes("violates unique constraint")) return true;
  return false;
}

export function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}

export function getErrorStatus(message: string): number {
  if (message === "Unauthorized") return 401;
  if (message === "Forbidden" || message === "User is not a member of any organization") return 403;
  return 500;
}

/**
 * En la versión descargable, "Internal server error" es una respuesta
 * inútil: no hay administrador, no hay registro que mirar y el usuario
 * está solo delante de su ordenador. Casi siempre significa una cosa
 * concreta —el motor de este equipo no está escuchando— y decirlo
 * ahorra una tarde de adivinanzas. Pasó exactamente eso.
 */
function mensajeLocal(message: string): string | null {
  if (process.env.RADIOGENAI_LOCAL !== "1") return null;
  // El texto exacto de llama-server cuando la petición no cabe en su
  // contexto: "request (N tokens) exceeds the available context size".
  if (/exceeds the available context size|exceed_context_size/i.test(message)) {
    return "Este informe es demasiado largo para el motor de este ordenador. Prueba con el modo «Solo dictado» o con una plantilla más corta.";
  }
  if (/ECONNREFUSED|fetch failed|ENOTFOUND|socket hang up|ECONNRESET/i.test(message)) {
    return "El motor de este ordenador no está respondiendo. Abre Cuenta → Ver diagnóstico para ver qué falta.";
  }
  return null;
}

export function toErrorResponse(error: unknown, fallbackStatus = 500) {
  const message = getErrorMessage(error);
  const local = mensajeLocal(message);
  if (local) {
    console.error("[api-error] (local)", message);
    return NextResponse.json({ error: local }, { status: 503 });
  }
  const status = fallbackStatus !== 500 ? fallbackStatus : getErrorStatus(message);
  const safe = isClientSafe(message) ? message : "Internal server error";
  // The client gets a sanitized message, but the REAL cause must reach the
  // server logs — otherwise failures are undiagnosable.
  if (safe !== message) {
    console.error("[api-error]", message, error instanceof Error ? error.stack : "");
  }
  return NextResponse.json({ error: safe }, { status });
}

export function dbErrorResponse(error: { message: string }, status = 500) {
  const safe = isClientSafe(error.message) ? error.message : "Database operation failed";
  if (safe !== error.message) console.error("[db-error]", error.message);
  return NextResponse.json({ error: safe }, { status });
}
