import { sesion } from "@/lib/riesgo/acceso";
import { dolares, pizarraRosario, prestamosPrendarios, variablesBcra } from "@/lib/riesgo/mercado";
import { Finanzas, type LoteProduccion } from "@/components/riesgo/Finanzas";

export default async function FinanzasPage() {
  const { supabase } = await sesion();
  const [vars, dol, pizarra, prendarios, lotes, informes] = await Promise.all([
    variablesBcra(),
    dolares(),
    pizarraRosario(),
    prestamosPrendarios(),
    supabase.from("rl_lote").select("id, nombre, hectareas"),
    supabase
      .from("rl_informe")
      .select("lote_id, pedido, simulado:resultado->rinde->simulado")
      .eq("estado", "listo")
      .order("pedido", { ascending: false }),
  ]);

  // Rinde esperable (P50) de cada lote según su último informe, para estimar toneladas.
  const vistos = new Set<string>();
  const produccion: LoteProduccion[] = [];
  for (const i of informes.data ?? []) {
    if (vistos.has(i.lote_id)) continue;
    vistos.add(i.lote_id);
    const l = lotes.data?.find((x) => x.id === i.lote_id);
    const sim = (i.simulado ?? {}) as Record<string, { p50_kg: number }>;
    if (l) produccion.push({ nombre: l.nombre, ha: Number(l.hectareas), p50: Object.fromEntries(Object.entries(sim).map(([c, s]) => [c, s.p50_kg])) });
  }

  return <Finanzas variables={vars} dolares={dol} pizarra={pizarra} prendarios={prendarios} lotes={produccion} />;
}
