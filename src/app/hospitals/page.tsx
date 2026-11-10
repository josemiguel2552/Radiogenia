import { redirect } from "next/navigation";

/**
 * Toda la información para centros está ahora en la landing (sección de
 * hospitales y formulario de contacto). Una sola versión: con dos, una
 * acababa desactualizada.
 */
export default function HospitalsPage() {
  redirect("/#hospitales");
}
