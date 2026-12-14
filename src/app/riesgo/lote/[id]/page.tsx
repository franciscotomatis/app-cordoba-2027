import { notFound } from "next/navigation";
import { sesion } from "@/lib/riesgo/acceso";
import { FichaLote } from "@/components/riesgo/FichaLote";
import type { LoteRiesgo, Resultado } from "@/lib/riesgo/tipos";
import { preciosCosecha } from "@/lib/riesgo/mercado";

export default async function LotePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase } = await sesion();
  const { data: lote } = await supabase
    .from("rl_lote_vista")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (!lote) notFound();
  const [{ data: informe }, precios] = await Promise.all([
    supabase
      .from("rl_informe")
      .select("id, estado, pedido, terminado, avance, error, resultado")
      .eq("lote_id", id)
      .order("pedido", { ascending: false })
      .limit(1)
      .maybeSingle(),
    preciosCosecha(),
  ]);

  return (
    <FichaLote
      precios={precios}
      lote={lote as LoteRiesgo}
      informe={
        informe as {
          id: string;
          estado: string;
          pedido: string;
          terminado: string | null;
          avance: string | null;
          error: string | null;
          resultado: Resultado | null;
        } | null
      }
    />
  );
}
