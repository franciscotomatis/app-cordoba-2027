import Link from "next/link";
import { sesion } from "@/lib/riesgo/acceso";
import { MapaLotesRiesgo } from "@/components/riesgo/cargarMapa";
import type { LoteRiesgo } from "@/lib/riesgo/tipos";

const ESTADO: Record<string, string> = {
  pendiente: "En cola",
  procesando: "Procesando",
  listo: "Listo",
  error: "Con error",
};

export default async function LotesRiesgo() {
  const { supabase } = await sesion();
  const { data } = await supabase.from("rl_lote_vista").select("*").order("creado", { ascending: false });
  const lotes = (data ?? []) as LoteRiesgo[];

  return (
    <div className="flex h-full flex-col lg:flex-row">
      <section className="min-h-0 overflow-auto p-4 lg:w-[460px] lg:shrink-0">
        <div className="mb-3 flex items-center justify-between">
          <h1 className="text-[16px] font-semibold">Lotes</h1>
          <Link
            href="/riesgo/nuevo"
            className="rounded-md bg-[var(--color-accent)] px-3 py-1.5 text-[12.5px] font-medium text-white hover:bg-[var(--color-accent-hover)]"
          >
            Nuevo lote
          </Link>
        </div>
        {lotes.length === 0 ? (
          <p className="text-[13px] text-[var(--color-ink-muted)]">
            Todavía no hay lotes. Dibujá uno o subí un KML, KMZ o GeoJSON desde <b>Nuevo lote</b>.
          </p>
        ) : (
          <table className="w-full text-[12.5px]">
            <thead className="text-left text-[11px] uppercase tracking-wide text-[var(--color-ink-faint)]">
              <tr>
                <th className="py-1.5 font-medium">Lote</th>
                <th className="py-1.5 font-medium">Titular</th>
                <th className="py-1.5 text-right font-medium">ha</th>
                <th className="py-1.5 pl-3 font-medium">Informe</th>
              </tr>
            </thead>
            <tbody>
              {lotes.map((l) => (
                <tr key={l.id} className="border-t border-[var(--color-border)]">
                  <td className="py-1.5">
                    <Link href={`/riesgo/lote/${l.id}`} className="font-medium hover:text-[var(--color-accent)]">
                      {l.nombre}
                    </Link>
                  </td>
                  <td className="py-1.5 text-[var(--color-ink-muted)]">{l.titular ?? "—"}</td>
                  <td className="mono py-1.5 text-right">{Number(l.hectareas).toLocaleString("es-AR")}</td>
                  <td className="py-1.5 pl-3 text-[var(--color-ink-muted)]">
                    {l.informe_estado ? ESTADO[l.informe_estado] : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <div className="min-h-[360px] flex-1">
        <MapaLotesRiesgo lotes={lotes} />
      </div>
    </div>
  );
}
