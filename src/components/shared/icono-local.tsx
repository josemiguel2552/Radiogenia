import {
  Activity, Baby, Bone, Brain, Calculator, ClipboardList, FileText, Gauge, HeartPulse, Layers,
  MessageCircleQuestion, NotebookPen, Ribbon, Ruler, ScanLine, Siren, Wind, type LucideIcon,
} from "lucide-react";
import { isDesktopBuild } from "@/lib/desktop";

const ICONOS: Record<string, LucideIcon> = {
  "🫁": Wind, "🩻": ScanLine, "🎗️": Ribbon, "🎀": Ribbon, "🩺": Ribbon, "🧠": Brain, "🦴": Bone, "💪": Bone, "🦵": Bone,
  "❤️": HeartPulse, "❤️‍🔥": HeartPulse, "👶": Baby, "🧮": Calculator, "📋": ClipboardList, "🚨": Siren,
  "📐": Ruler, "📏": Ruler, "📝": NotebookPen, "📄": FileText, "💬": MessageCircleQuestion,
};

/**
 * Un emoji en la web; en la versión instalada, un icono del mismo trazo que
 * los demás. En las calculadoras manda el tipo de herramienta (estadio,
 * categoría, medida), que dice más que un dibujo del órgano.
 */
export function IconoLocal({ emoji, id, className = "text-sm" }: { emoji: string; id?: string; className?: string }) {
  if (!isDesktopBuild()) return <span className={className}>{emoji}</span>;
  const Icono = id?.endsWith("_tnm") ? Layers
    : id && /rads$|^bosniak$/.test(id) ? Gauge
    : ICONOS[emoji] ?? (id ? Calculator : Activity);
  return <Icono aria-hidden className={className.includes("text-3xl") ? "h-7 w-7 mb-2 text-brand" : "h-4 w-4 shrink-0 text-brand"} />;
}
