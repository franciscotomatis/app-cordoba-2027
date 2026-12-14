import Link from "next/link";
import { sesion } from "@/lib/riesgo/acceso";
import { MapaLotesRiesgo } from "@/components/riesgo/cargarMapa";
import { KpiCard } from "@/components/dashboard/KpiCard";
import {
  nivelGeneral,
  type LoteRiesgo,
  type Nivel,
} from "@/lib/riesgo/tipos";
import {
  COLOR_DICTAMEN,
  datosDeResultado,
  puntaje,
  type Dictamen,
} from "@/lib/riesgo/puntaje";
import { ExportarCartera } from "@/components/riesgo/ExportarCartera";

const ESTADO: Record<string, string> = {
  pendiente: "En cola",
  procesando: "Procesando",
  listo: "Listo",
  error: "Con error",
};

export default async function LotesRiesgo() {
  const { supabase } = await sesion();
  const [{ data }, { data: informes }] = await Promise.all([
    supabase
      .from("rl_lote_vista")
      .select("*")
      .order("creado", { ascending: false }),
    supabase
      .from("rl_informe")
      .select(
        "lote_id, terminado, semaforos:resultado->semaforos, agua:resultado->agua->anios_con_evento, obs:resultado->agua->anios_observados, bajos:resultado->relieve->bajos_pct, historico:resultado->rinde->historico, simulado:resultado->rinde->simulado, cv_lluvia:resultado->clima->lluvia_cv_pct, depto:resultado->lote->departamento, prov:resultado->lote->provincia",
      )
      .eq("estado", "listo")
      .order("terminado", { ascending: false }),
  ]);
  type Fila = {
    lote_id: string;
    semaforos: { nivel: Nivel }[] | null;
    agua: number | null;
    obs: number | null;
    bajos: number | null;
    historico: { indice_relativo: number }[] | null;
    simulado: Record<
      string,
      { cv_pct: number; correlacion_depto: number | null }
    > | null;
    cv_lluvia: number | null;
    depto: string | null;
    prov: string | null;
  };
  const porLote = new Map<
    string,
    {
      nivel: Nivel | null;
      puntaje: number | null;
      dictamen: string | null;
      zona: string | null;
    }
  >();
  for (const i of (informes ?? []) as Fila[]) {
    if (porLote.has(i.lote_id)) continue;
    const p = puntaje(
      datosDeResultado({
        agua:
          i.obs != null
            ? { anios_con_evento: i.agua ?? 0, anios_observados: i.obs }
            : null,
        relieve: i.bajos != null ? { bajos_pct: i.bajos } : null,
        rinde: { historico: i.historico, simulado: i.simulado },
        clima: i.cv_lluvia != null ? { lluvia_cv_pct: i.cv_lluvia } : null,
      }),
    );
    porLote.set(i.lote_id, {
      nivel: nivelGeneral(i.semaforos),
      puntaje: p.total,
      dictamen: p.dictamen,
      zona: [i.depto, i.prov].filter(Boolean).join(", ") || null,
    });
  }
  const lotes = ((data ?? []) as LoteRiesgo[]).map((l) => ({
    ...l,
    nivel: porLote.get(l.id)?.nivel ?? null,
    puntaje: porLote.get(l.id)?.puntaje ?? null,
    dictamen: porLote.get(l.id)?.dictamen ?? null,
    zona: porLote.get(l.id)?.zona ?? null,
  }));
  const conPuntaje = lotes.filter((l) => l.puntaje != null);
  const puntajeMedio = conPuntaje.length
    ? Math.round(
        conPuntaje.reduce((a, l) => a + l.puntaje! * Number(l.hectareas), 0) /
          conPuntaje.reduce((a, l) => a + Number(l.hectareas), 0),
      )
    : null;

  const ha = lotes.reduce((a, l) => a + Number(l.hectareas), 0);
  const listos = lotes.filter((l) => l.informe_estado === "listo").length;
  const enCola = lotes.filter(
    (l) =>
      l.informe_estado === "pendiente" || l.informe_estado === "procesando",
  ).length;
  const altos = lotes.filter((l) => l.dictamen === "Revisar").length;

  return (
    <div className="flex h-full flex-col lg:flex-row">
      <section className="min-h-0 space-y-4 overflow-auto p-4 lg:w-[540px] lg:shrink-0">
        <div className="flex items-center justify-between">
          <h1 className="text-[16px] font-semibold">Cartera de lotes</h1>
          <div className="flex gap-2">
            <ExportarCartera
              filas={lotes.map((l) => ({
                lote: l.nombre,
                titular: l.titular ?? "",
                cuit: l.cuit ?? "",
                zona: l.zona ?? "",
                hectareas: Number(l.hectareas),
                puntaje: l.puntaje,
                dictamen: l.dictamen ?? "",
                informe: l.informe_estado ?? "",
              }))}
            />
            <Link
              href="/riesgo/nuevo"
              className="rounded-md bg-[var(--color-accent)] px-3 py-1.5 text-[12.5px] font-medium text-white hover:bg-[var(--color-accent-hover)]"
            >
              Nuevo lote
            </Link>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <KpiCard
            label="Lotes"
            value={lotes.length}
            hint={`${listos} con informe${enCola ? ` · ${enCola} en cola` : ""}`}
          />
          <KpiCard
            label="Superficie"
            value={ha.toLocaleString("es-AR", { maximumFractionDigits: 0 })}
            unit="ha"
          />
          <KpiCard
            label="A revisar"
            value={altos}
            hint="puntaje menor a 50"
          />
          <KpiCard
            label="Puntaje medio"
            value={puntajeMedio ?? "—"}
            unit={puntajeMedio != null ? "/ 100" : undefined}
            hint="ponderado por superficie"
          />
        </div>
        {lotes.length === 0 ? (
          <p className="text-[13px] text-[var(--color-ink-muted)]">
            Todavía no hay lotes. Dibujá uno o subí un KML, KMZ o GeoJSON desde{" "}
            <b>Nuevo lote</b>.
          </p>
        ) : (
          <div className="overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
            <table className="w-full text-[12.5px]">
              <thead className="bg-[var(--color-surface-muted)] text-left text-[11px] uppercase tracking-wide text-[var(--color-ink-faint)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Lote</th>
                  <th className="py-2 font-medium">Titular</th>
                  <th className="py-2 text-right font-medium">ha</th>
                  <th className="py-2 pl-3 text-right font-medium">Puntaje</th>
                  <th className="px-3 py-2 font-medium">Dictamen</th>
                </tr>
              </thead>
              <tbody>
                {lotes.map((l) => (
                  <tr
                    key={l.id}
                    className="border-t border-[var(--color-border)] hover:bg-[var(--color-surface-muted)]"
                  >
                    <td className="px-3 py-2">
                      <Link
                        href={`/riesgo/lote/${l.id}`}
                        className="font-medium hover:text-[var(--color-accent)]"
                      >
                        {l.nombre}
                      </Link>
                      {l.zona && <span className="block text-[10.5px] text-[var(--color-ink-faint)]">{l.zona}</span>}
                    </td>
                    <td className="py-2 text-[var(--color-ink-muted)]">
                      {l.titular ?? "—"}
                      {l.zona && (
                        <span className="block text-[10.5px] text-[var(--color-ink-faint)]">
                          {l.zona}
                        </span>
                      )}
                    </td>
                    <td className="mono py-2 text-right">
                      {Number(l.hectareas).toLocaleString("es-AR")}
                    </td>
                    <td className="mono py-2 pl-3 text-right font-semibold">
                      {l.puntaje ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-[var(--color-ink-muted)]">
                      {l.dictamen ? (
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{
                              background:
                                COLOR_DICTAMEN[l.dictamen as Dictamen],
                            }}
                          />
                          {l.dictamen}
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
