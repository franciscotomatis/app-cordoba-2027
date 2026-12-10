import { redirect } from "next/navigation";
import { Shell } from "@/components/dashboard/Shell";
import { MarcaRiesgo } from "@/components/riesgo/MarcaRiesgo";
import { ETIQUETA_ROL, SECCIONES_RIESGO } from "@/lib/permisos";
import { sesion } from "@/lib/riesgo/acceso";

export default async function RiesgoLayout({ children }: { children: React.ReactNode }) {
  const { entraRiesgo, entraMultirriesgo, nombre, rol } = await sesion();
  if (!entraRiesgo) redirect("/");

  return (
    <Shell
      items={SECCIONES_RIESGO.map((s) => ({ ...s }))}
      nombre={nombre}
      etiquetaRol={ETIQUETA_ROL[rol] ?? rol}
      marca={<MarcaRiesgo />}
      cambiarApp={entraMultirriesgo}
    >
      {children}
    </Shell>
  );
}
