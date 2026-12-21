import { sesion } from "@/lib/riesgo/acceso";
import {
  chicago,
  dolares,
  futurosA3,
  gasoilMensual,
  glifosato,
  historiaDolares,
  historiaInflacion,
  ofertasComparables,
  pizarraRosario,
  plazoFijoBancos,
  prestamosPrendarios,
  serieBcra,
  variablesBcra,
} from "@/lib/riesgo/mercado";
import { Finanzas, type LoteProduccion } from "@/components/riesgo/Finanzas";

export default async function FinanzasPage() {
  const { supabase } = await sesion();
  const [vars, dol, pizarra, prendarios, futuros, histDolar, inflacion, pfHist, pfBancos, cbot, lotes, informes, gasoil, glifo] = await Promise.all([
    variablesBcra(),
    dolares(),
    pizarraRosario(),
    prestamosPrendarios(),
    futurosA3(),
    historiaDolares(),
    historiaInflacion(),
    serieBcra(1189, 1100),
    plazoFijoBancos(),
    chicago(),
    supabase.from("rl_lote").select("id, nombre, hectareas"),
    supabase
      .from("rl_informe")
      .select("lote_id, pedido, simulado:resultado->rinde->simulado")
      .eq("estado", "listo")
      .order("pedido", { ascending: false }),
    gasoilMensual(),
    glifosato(),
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

  // Tasa de plazo fijo promedio de cada mes, para compararla con la inflación del mes.
  const pfMes = new Map<string, { suma: number; n: number }>();
  for (const p of pfHist) {
    const m = p.fecha.slice(0, 7);
    const a = pfMes.get(m) ?? { suma: 0, n: 0 };
    a.suma += p.valor;
    a.n++;
    pfMes.set(m, a);
  }
  const inflacionVsTasa = inflacion
    .map((x) => {
      const pf = pfMes.get(x.fecha.slice(0, 7));
      return { mes: x.fecha.slice(0, 7), inflacion: x.valor, plazoFijo: pf ? +(pf.suma / pf.n / 12).toFixed(2) : null };
    })
    .filter((x) => x.plazoFijo != null);

  return (
    <Finanzas
      variables={vars}
      dolares={dol}
      pizarra={pizarra}
      prendarios={ofertasComparables(prendarios).comparables}
      subsidiadas={ofertasComparables(prendarios).subsidiadas.length}
      futuros={futuros}
      historiaDolar={histDolar}
      inflacionVsTasa={inflacionVsTasa}
      plazoFijoBancos={pfBancos}
      chicago={cbot}
      lotes={produccion}
      gasoil={gasoil}
      glifosato={glifo}
      hoy={new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Cordoba" })}
      actualizado={new Date().toLocaleString("es-AR", { timeZone: "America/Argentina/Cordoba", dateStyle: "short", timeStyle: "short" })}
    />
  );
}
