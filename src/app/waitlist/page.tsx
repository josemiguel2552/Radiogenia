import { redirect } from "next/navigation";

/**
 * Era el alta de particulares (cuenta + pago). Radiogen.AI ya no vende
 * suscripciones individuales: quien llegue con un enlace antiguo va al
 * formulario de contacto para centros.
 */
export default function WaitlistPage() {
  redirect("/#contacto");
}
