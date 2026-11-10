import { redirect } from "next/navigation";

/** Sin alta pública: las cuentas las crea el centro. */
export default function RegisterPage() {
  redirect("/#contacto");
}
