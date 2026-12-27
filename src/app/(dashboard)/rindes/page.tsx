import { redirect } from "next/navigation";
import { sesion } from "@/lib/riesgo/acceso";
import { puede } from "@/lib/permisos";
import { Rindes } from "@/components/rindes/Rindes";

export default async function RindesPage() {
  const { permisos } = await sesion();
  if (!puede(permisos, "seccion:rindes")) redirect("/");
  const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Cordoba" });
  return <Rindes hoy={hoy} />;
}
