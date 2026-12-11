import Link from "next/link";
import { sesion } from "@/lib/riesgo/acceso";
import { MapaLotesRiesgo } from "@/components/riesgo/cargarMapa";
import { KpiCard } from "@/components/dashboard/KpiCard";
import { COLOR_NIVEL_MAPA, nivelGeneral, type LoteRiesgo, type Nivel } from "@/lib/riesgo/tipos";

const ESTADO: Record<string, string> = {
  pendiente: "En cola",
  procesando: "Procesando",
  listo: "Listo",
  error: "Con error",
};
const NOMBRE_NIVEL: Record<Nivel, string> = { verde: "Bajo", amarillo: "Medio", rojo: "Alto" };

export default async function LotesRiesgo() {
  const { supabase } = await sesion();
  const [{ data }, { data: informes }] = await Promise.all([
    supabase.from("rl_lote_vista").select("*").order("creado", { ascending: false }),
    supabase
      .from("rl_informe")
      .select("lote_id, terminado, semaforos:resultado->semaforos")
      .eq("estado", "listo")
      .order("terminado", { ascending: false }),
  ]);
  const nivelPorLote = new Map<string, Nivel | null>();
  for (const i of (informes ?? []) as { lote_id: string; semaforos: { nivel: Nivel }[] | null }[])
    if (!nivelPorLote.has(i.lote_id)) nivelPorLote.set(i.lote_id, nivelGeneral(i.semaforos));
  const lotes = ((data ?? []) as LoteRiesgo[]).map((l) => ({ ...l, nivel: nivelPorLote.get(l.id) ?? null }));

  const ha = lotes.reduce((a, l) => a + Number(l.hectareas), 0);
  const listos = lotes.filter((l) => l.informe_estado === "listo").length;
  const enCola = lotes.filter((l) => l.informe_estado === "pendiente" || l.informe_estado === "procesando").length;
  const altos = lotes.filter((l) => l.nivel === "rojo").length;

  return (
    <div className="flex h-full flex-col lg:flex-row">
      <section className="min-h-0 space-y-4 overflow-auto p-4 lg:w-[480px] lg:shrink-0">
        <div className="flex items-center justify-between">
          <h1 className="text-[16px] font-semibold">Cartera de lotes</h1>
          <Link
            href="/riesgo/nuevo"
            className="rounded-md bg-[var(--color-accent)] px-3 py-1.5 text-[12.5px] font-medium text-white hover:bg-[var(--color-accent-hover)]"
          >
            Nuevo lote
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <KpiCard label="Lotes" value={lotes.length} hint={`${listos} con informe${enCola ? ` · ${enCola} en cola` : ""}`} />
          <KpiCard label="Superficie" value={ha.toLocaleString("es-AR", { maximumFractionDigits: 0 })} unit="ha" />
          <KpiCard label="Riesgo alto" value={altos} hint="algún indicador en rojo" />
          <KpiCard
            label="Superficie media"
            value={lotes.length ? (ha / lotes.length).toLocaleString("es-AR", { maximumFractionDigits: 0 }) : "—"}
            unit="ha"
          />
        </div>
        {lotes.length === 0 ? (
          <p className="text-[13px] text-[var(--color-ink-muted)]">
            Todavía no hay lotes. Dibujá uno o subí un KML, KMZ o GeoJSON desde <b>Nuevo lote</b>.
          </p>
        ) : (
          <div className="overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
            <table className="w-full text-[12.5px]">
              <thead className="bg-[var(--color-surface-muted)] text-left text-[11px] uppercase tracking-wide text-[var(--color-ink-faint)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Lote</th>
                  <th className="py-2 font-medium">Titular</th>
                  <th className="py-2 text-right font-medium">ha</th>
                  <th className="px-3 py-2 font-medium">Riesgo</th>
                </tr>
              </thead>
              <tbody>
                {lotes.map((l) => (
                  <tr key={l.id} className="border-t border-[var(--color-border)] hover:bg-[var(--color-surface-muted)]">
                    <td className="px-3 py-2">
                      <Link href={`/riesgo/lote/${l.id}`} className="font-medium hover:text-[var(--color-accent)]">
                        {l.nombre}
                      </Link>
                    </td>
                    <td className="py-2 text-[var(--color-ink-muted)]">{l.titular ?? "—"}</td>
                    <td className="mono py-2 text-right">{Number(l.hectareas).toLocaleString("es-AR")}</td>
                    <td className="px-3 py-2 text-[var(--color-ink-muted)]">
                      {l.nivel ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ background: COLOR_NIVEL_MAPA[l.nivel] }} />
                          {NOMBRE_NIVEL[l.nivel]}
                        </span>
                      ) : l.informe_estado ? (
                        ESTADO[l.informe_estado]
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <div className="min-h-[360px] flex-1">
        <MapaLotesRiesgo lotes={lotes} />
      </div>
    </div>
  );
}
