import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { sendEnterpriseInquiryNotification, sendEnterpriseInquiryAck } from "@/lib/email";
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { dbErrorResponse } from "@/lib/api-error";

/**
 * El formulario de contacto para clínicas y hospitales, la única entrada al
 * producto. Anonymous, unauthenticated: captures the contact and the centre's details, stores it for the
 * admin panel (Waitlist → Enterprise), pings the team by email immediately,
 * and sends the visitor a short acknowledgement.
 */
export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const rl = rateLimit(`enterprise-inquiry:${ip}`, RATE_LIMITS.public);
    if (!rl.allowed) return rl.errorResponse!;

    const body = await req.json();
    const { name, email, message, lang } = body;
    const campo = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
    const role = campo(body.role);
    const phone = campo(body.phone, 60);
    const institution = campo(body.institution, 300);
    const country = campo(body.country, 100);
    const radiologists = campo(body.radiologists, 40);
    const localInterest = body.localInterest === true;

    if (!name?.trim() || !email?.trim() || !message?.trim()) {
      return NextResponse.json({ error: "All fields are required" }, { status: 400 });
    }
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      return NextResponse.json({ error: "Invalid email" }, { status: 400 });
    }
    if (message.trim().length > 4000) {
      return NextResponse.json({ error: "Message too long" }, { status: 400 });
    }

    const cleanName = name.trim().slice(0, 200);
    const cleanEmail = email.trim().toLowerCase().slice(0, 300);
    const cleanMessage = message.trim().slice(0, 4000);
    const emailLang = lang === "en" || lang === "pt" ? lang : "es";

    // Lo que el equipo ve en el correo: los datos del centro encima del
    // mensaje, para poder responder sin abrir el panel.
    const ficha = [
      institution && `Centro: ${institution}`,
      role && `Cargo: ${role}`,
      country && `País: ${country}`,
      radiologists && `Radiólogos: ${radiologists}`,
      phone && `Teléfono: ${phone}`,
      localInterest && "Interesado en la versión instalable sin conexión",
    ].filter(Boolean).join("\n");
    const mensajeCompleto = ficha ? `${ficha}\n\n${cleanMessage}` : cleanMessage;

    const supabase = createServiceClient();
    let { error } = await supabase.from("enterprise_inquiries").insert({
      name: cleanName,
      email: cleanEmail,
      message: cleanMessage,
      role: role || null,
      phone: phone || null,
      institution: institution || null,
      country: country || null,
      radiologists: radiologists || null,
      local_interest: localInterest,
    });
    // Si la migración de las columnas nuevas aún no está aplicada, no se
    // pierde el contacto: se guarda con los datos dentro del mensaje.
    if (error && /column/i.test(error.message || "")) {
      ({ error } = await supabase.from("enterprise_inquiries").insert({
        name: cleanName,
        email: cleanEmail,
        message: mensajeCompleto,
      }));
    }

    if (error) {
      if (error.message?.includes("enterprise_inquiries")) {
        return NextResponse.json({ error: "Not available yet, please email us directly" }, { status: 503 });
      }
      return dbErrorResponse(error);
    }

    sendEnterpriseInquiryNotification(cleanName, cleanEmail, mensajeCompleto).catch(() => {});
    sendEnterpriseInquiryAck(cleanEmail, cleanName, emailLang).catch(() => {});

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
}
