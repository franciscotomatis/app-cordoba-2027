"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Capas, LoteRiesgo, Nivel, Resultado } from "@/lib/riesgo/tipos";
import { MapaInforme, SimuladorAnegamiento } from "./cargarMapa";
import { Credito, TarjetaPuntaje } from "./Credito";
import { ClimaCampania } from "./ClimaCampania";
import type { PrecioCosecha } from "@/lib/riesgo/mercado";
import {
  GraficoAgua,
  GraficoCultivos,
  GraficoCurvaSuperficie,
  GraficoLluvia,
  GraficoRangoRinde,
  GraficoNdvi,
  GraficoRindeHistorico,
  GraficoRindeSimulado,
} from "./GraficosRiesgo";

type Informe = {
  id: string;
  estado: string;
  pedido: string;
  terminado: string | null;
  avance: string | null;
  error: string | null;
  resultado: Resultado | null;
};

const PESTANIAS = [
  ["resumen", "Resumen"],
  ["credito", "Crédito"],
  ["campania", "Campaña en curso"],
  ["cultivos", "Cultivos"],
  ["agua", "Agua"],
  ["relieve", "Relieve y simulador"],
  ["rinde", "Rinde"],
  ["suelo", "Suelo y clima"],
] as const;
type Pestania = (typeof PESTANIAS)[number][0];

const COLOR_NIVEL: Record<Nivel, string> = {
  verde: "var(--color-positive)",
  amarillo: "var(--color-warning)",
  rojo: "var(--color-danger)",
};

const num = (x: number | null | undefined, d = 0) =>
  x == null ? "—" : x.toLocaleString("es-AR", { maximumFractionDigits: d, minimumFractionDigits: d });
const dd = (x: number) => String(x).padStart(2, "0");
// Formato fijo en hora argentina (UTC−3): igual en el servidor y en el navegador, sin desajustes al hidratar.
const fecha = (iso: string) => {
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${+d}/${+m}/${a}`;
};
const fechaHora = (iso: string) => {
  const t = new Date(new Date(iso).getTime() - 3 * 3600e3);
  return `${t.getUTCDate()}/${t.getUTCMonth() + 1}/${t.getUTCFullYear()}, ${dd(t.getUTCHours())}:${dd(t.getUTCMinutes())}`;
};

function Dato({ titulo, valor, nota }: { titulo: string; valor: string; nota?: string }) {
  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5">
      <p className="text-[11px] uppercase tracking-wide text-[var(--color-ink-faint)]">{titulo}</p>
      <p className="mono mt-1 text-[18px] font-semibold leading-tight">{valor}</p>
      {nota && <p className="text-[11.5px] text-[var(--color-ink-muted)]">{nota}</p>}
    </div>
  );
}

function Nota({ children }: { children: React.ReactNode }) {
  return <p className="text-[11.5px] leading-relaxed text-[var(--color-ink-faint)]">{children}</p>;
}

function Tabla({ cabeza, filas }: { cabeza: string[]; filas: (string | number)[][] }) {
  return (
    <div className="overflow-auto">
      <table className="w-full text-[12px]">
        <thead className="text-left text-[10.5px] uppercase tracking-wide text-[var(--color-ink-faint)]">
          <tr>
            {cabeza.map((c, i) => (
              <th key={c} className={`py-1 pr-3 font-medium ${i ? "text-right" : ""}`}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((f, i) => (
            <tr key={i} className="border-t border-[var(--color-border)]">
              {f.map((c, j) => (
                <td key={j} className={`py-1 pr-3 ${j ? "mono text-right" : ""}`}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function confianza(c: number | null | undefined) {
  if (c == null) return "—";
  return `${c >= 0.7 ? "Alta" : c >= 0.4 ? "Media" : "Baja"} (${num(c, 2)})`;
}

function Resumen({ r }: { r: Resultado }) {
  const sim = r.rinde?.simulado ?? {};
  return (
    <div className="space-y-4">
      <TarjetaPuntaje r={r} />
      <div className="grid gap-2 sm:grid-cols-2">
        {r.semaforos.map((s) => (
          <div key={s.clave} className="flex gap-3 rounded-md border border-[var(--color-border)] p-3">
            <span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ background: COLOR_NIVEL[s.nivel] }} />
            <div>
              <p className="text-[13px] font-medium">{s.titulo}</p>
              <p className="text-[12px] text-[var(--color-ink-muted)]">{s.texto}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Dato titulo="Superficie" valor={`${num(r.lote.ha, 1)} ha`} nota={[r.lote.departamento, r.lote.provincia].filter(Boolean).join(", ")} />
        {r.agua && (
          <Dato
            titulo="Años con agua"
            valor={`${r.agua.anios_con_evento} de ${r.agua.anios_observados}`}
            nota={`desde ${r.agua.desde.slice(0, 4)}`}
          />
        )}
        {r.relieve && <Dato titulo="Bajos sin salida" valor={`${num(r.relieve.bajos_pct, 1)} %`} nota={`${num(r.relieve.bajos_ha, 1)} ha`} />}
        {r.clima && <Dato titulo="Lluvia media" valor={`${num(r.clima.lluvia_media_anual_mm)} mm`} nota={`variación ${num(r.clima.lluvia_cv_pct)} %`} />}
      </div>
      {Object.keys(sim).length > 0 && (
        <div>
          <GraficoRangoRinde simulado={sim} />
          <div className="mt-2" />
          <Tabla
            cabeza={["Cultivo", "Año malo (P10)", "Año medio (P50)", "Año bueno (P90)", "Variación", "Confianza"]}
            filas={Object.entries(sim).map(([c, s]) => [c, num(s.p10_kg), num(s.p50_kg), num(s.p90_kg), `${num(s.cv_pct)} %`, confianza(s.correlacion_depto)])}
          />
          <Nota>
            Confianza: cuánto sigue la simulación a los rindes reales del departamento campaña a campaña (alta si la
            correlación supera 0,7; baja si no llega a 0,4). Simulación de AquaCrop con el clima de cada campaña desde {Object.values(sim)[0]?.desde}, ajustada al
            promedio del departamento y a la productividad relativa del lote.
          </Nota>
        </div>
      )}
      {r.avisos.length > 0 && (
        <Nota>Partes que no se pudieron calcular: {r.avisos.join(" · ")}</Nota>
      )}
    </div>
  );
}

function Cultivos({ r }: { r: Resultado }) {
  if (!r.cultivos?.length) return <Nota>Sin datos del Mapa Nacional de Cultivos para este lote.</Nota>;
  const pct = (o: Record<string, number>) =>
    Object.entries(o)
      .slice(0, 3)
      .map(([k, v]) => `${k} ${num(v)} %`)
      .join(", ");
  return (
    <div className="space-y-3">
      <GraficoCultivos cultivos={r.cultivos} />
      <Tabla
        cabeza={["Campaña", "Rotación", "Verano", "Invierno"]}
        filas={r.cultivos.map((c) => [c.campania, c.secuencia, pct(c.verano), pct(c.invierno)])}
      />
      <Nota>
        Fuente: Mapa Nacional de Cultivos (INTA – MAGyP), 30 m, clasificación de Landsat y Sentinel-2. Muestra
        el porcentaje del lote clasificado en cada cultivo.
      </Nota>
    </div>
  );
}

function Agua({ r, capas, activo, contorno }: { r: Resultado; capas: Capas | null; activo: boolean; contorno: GeoJSON.MultiPolygon }) {
  const a = r.agua;
  if (!a) return <Nota>No se pudo calcular la historia de agua.</Nota>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Dato titulo="Observaciones" valor={num(a.observaciones)} nota={`${a.desde.slice(0, 4)}–${a.hasta.slice(0, 4)}, píxel ${a.pixel_m} m`} />
        <Dato titulo="Eventos" valor={num(a.eventos.length)} nota={`agua en más del ${a.umbral_anegado_pct} % del lote`} />
        <Dato titulo="Agua permanente" valor={`${num(a.agua_permanente_ha, 1)} ha`} nota="lagunas, no cuenta" />
        <Dato titulo="Pago paramétrico medio" valor={`${num(a.pago_promedio_pct, 1)} %`} nota="del límite, por año" />
      </div>
      {(a.eventos_por_napa ?? 0) > 0 && (
        <Nota>
          {a.eventos_por_napa} de {a.eventos.length} eventos empezaron con menos de 30 mm de lluvia en el mes previo: es
          agua de napa alta, que el simulador de lluvia no representa.
        </Nota>
      )}
      <GraficoAgua agua={a} />
      {activo && (
        <div className="h-[380px] overflow-hidden rounded-md border border-[var(--color-border)] print:hidden">
          <MapaInforme contorno={contorno} capas={capas} grupo="agua" />
        </div>
      )}
      {a.eventos.length > 0 && (
        <Tabla
          cabeza={["Inicio", "Fin", "Días", "Máx. % lote", "Máx. ha", "Lluvia 30 d previa (mm)"]}
          filas={a.eventos.map((e) => [fecha(e.inicio), fecha(e.fin), e.dias, num(e.pct_max), num(e.ha_max, 1), num(e.lluvia_30d_previa_mm)])}
        />
      )}
      <Tabla
        cabeza={["Año", "Días evaluados", "Días con agua", "Máx. % lote", "Índice paramétrico %", "Pago % límite", "Lluvia mm"]}
        filas={a.anual.map((x) => [x.anio, x.dias_evaluados, x.dias_anegado, num(x.pct_max), num(x.indice_pct, 1), num(x.pago_pct, 1), num(x.lluvia_mm)])}
      />
      <Nota>
        Radar Sentinel-1 (cada 6 a 12 días, ve a través de las nubes), confirmado con Sentinel-2 y con la lluvia
        previa (CHIRPS); el agua permanente del JRC se descuenta. Los días con agua se interpolan entre pasadas, así
        que la duración tiene un margen de esos días. No detecta agua bajo un cultivo alto y cerrado. El índice
        paramétrico es la regla de la presentación: anomalía de más de 30 puntos frente a lo normal para la fecha,
        3 días seguidos, pago lineal entre 5 % y 35 % del lote.
      </Nota>
    </div>
  );
}

function Relieve({ r, capas, activo, contorno }: { r: Resultado; capas: Capas | null; activo: boolean; contorno: GeoJSON.MultiPolygon }) {
  const x = r.relieve;
  if (!x) return <Nota>No se pudo calcular el relieve.</Nota>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Dato titulo="Desnivel" valor={`${num(x.desnivel_m, 2)} m`} nota={`cotas ${num(x.cota_min, 1)} a ${num(x.cota_max, 1)} m`} />
        <Dato titulo="Pendiente media" valor={`${num(x.pendiente_media_pct, 2)} %`} />
        <Dato titulo="Bajos sin salida" valor={`${num(x.bajos_ha, 1)} ha`} nota={`${num(x.bajos_pct, 1)} % del lote, hasta ${num(x.bajos_prof_max_m, 2)} m`} />
        {x.agua_observada_en_bajos_pct != null && (
          <Dato titulo="Agua observada en bajos" valor={`${num(x.agua_observada_en_bajos_pct)} %`} nota="coincidencia relieve / satélite" />
        )}
      </div>
      <GraficoCurvaSuperficie relieve={x} />
      <Tabla
        cabeza={["Hasta (m sobre la cota mínima)", "ha", "% del lote"]}
        filas={x.curva_superficie.map((c) => [`+${num(c.sobre_minimo_m, 2)} m`, num(c.ha, 1), num(c.pct, 1)])}
      />
      {activo && (
        <div className="h-[380px] overflow-hidden rounded-md border border-[var(--color-border)] print:hidden">
          <MapaInforme contorno={contorno} capas={capas} grupo="relieve" />
        </div>
      )}
      {activo && <div className="print:hidden">
        <p className="mb-1.5 text-[13px] font-medium">Simulador de anegamiento</p>
        {capas?.simulador ? <SimuladorAnegamiento datos={capas.simulador} contorno={contorno} /> : <Nota>Cargando datos del relieve...</Nota>}
      </div>}
      <Nota>
        Modelo digital de terreno GEM-15 v1.1 (Google, 15 m). En llanura, un error de decímetros cambia por dónde
        corre el agua: los bajos y la simulación son orientativos y conviene contrastarlos con el agua observada.
        Canales, alcantarillas y terraplenes no figuran en el modelo.
      </Nota>
    </div>
  );
}

function Rinde({ r }: { r: Resultado }) {
  const ri = r.rinde;
  if (!ri) return null;
  return (
    <div className="space-y-4">
      {ri.historico && ri.historico.length > 0 && (
        <>
          <GraficoRindeHistorico filas={ri.historico} />
          <Tabla
            cabeza={["Campaña", "Cultivo", "NDVI lote", "NDVI vecinos", "Índice", "Depto kg/ha", "Lote kg/ha"]}
            filas={ri.historico.map((h) => [h.campania, h.cultivo, num(h.ndvi_lote, 2), num(h.ndvi_vecinos, 2), num(h.indice_relativo, 2), num(h.rinde_depto_kg), num(h.rinde_lote_kg)])}
          />
          <Nota>
            Rinde del departamento (MAGyP) multiplicado por el índice del lote: su NDVI máximo de la campaña frente
            al de los lotes del mismo cultivo en 4 km a la redonda. No está calibrado con rindes de cosecha reales.
          </Nota>
        </>
      )}
      {Object.entries(ri.simulado ?? {}).map(([c, s]) => (
        <GraficoRindeSimulado key={c} cultivo={c} serie={s.serie} />
      ))}
      {Object.keys(ri.departamento).length > 0 && (
        <Tabla
          cabeza={["Departamento, últimos 20 años", "Media kg/ha", "Variación", "Peor campaña"]}
          filas={Object.entries(ri.departamento).map(([c, d]) => [c, num(d.media_kg), `${num(d.cv_pct)} %`, `${d.peor.anio}: ${num(d.peor.kg)}`])}
        />
      )}
      <Nota>
        La simulación usa AquaCrop (FAO) con parámetros genéricos por cultivo, fechas de siembra típicas y la
        textura del suelo; su nivel se ajusta al promedio del departamento y aporta sobre todo la variación entre
        años según el clima.
      </Nota>
    </div>
  );
}

function SueloClima({ r, capas, activo, contorno }: { r: Resultado; capas: Capas | null; activo: boolean; contorno: GeoJSON.MultiPolygon }) {
  const s = r.suelo;
  const c = r.clima;
  return (
    <div className="space-y-4">
      {s && (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Dato titulo="Textura" valor={s.textura ?? "—"} />
            <Dato titulo="Arcilla / limo / arena" valor={`${num(s.arcilla_pct)} / ${num(s.limo_pct)} / ${num(s.arena_pct)} %`} />
            <Dato titulo="Carbono orgánico" valor={`${num(s.carbono_organico_g_kg, 1)} g/kg`} />
            <Dato titulo="pH" valor={num(s.ph, 1)} />
          </div>
          <Nota>{s.fuente}. Es un mapa global: para tasar, conviene la carta de suelos de INTA o un análisis.</Nota>
        </>
      )}
      {c && (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Dato titulo="Año más seco" valor={`${c.anio_mas_seco.anio}`} nota={`${num(c.anio_mas_seco.mm)} mm`} />
            <Dato titulo="Año más lluvioso" valor={`${c.anio_mas_lluvioso.anio}`} nota={`${num(c.anio_mas_lluvioso.mm)} mm`} />
            <Dato titulo="Días con helada" valor={num(c.dias_helada_medio)} nota="por año, mínima bajo 0 °C" />
            <Dato titulo="Variación de la lluvia" valor={`${num(c.lluvia_cv_pct)} %`} />
          </div>
          <GraficoLluvia clima={c} />
          <Nota>{c.fuente}.</Nota>
        </>
      )}
      {r.vegetacion?.serie_mensual?.length ? <GraficoNdvi serie={r.vegetacion.serie_mensual} /> : null}
      {r.vegetacion?.ambientes && (
        <>
          <Dato
            titulo="Ambientes de productividad"
            valor={`${num(r.vegetacion.ambientes.bajo)} / ${num(r.vegetacion.ambientes.medio)} / ${num(r.vegetacion.ambientes.alto)} %`}
            nota={`bajo / medio / alto, con ${r.vegetacion.ambientes.campanias} campañas de verano`}
          />
          {activo && (
            <div className="h-[340px] overflow-hidden rounded-md border border-[var(--color-border)] print:hidden">
              <MapaInforme contorno={contorno} capas={capas} grupo="ambientes" />
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function FichaLote({
  lote,
  informe,
  precios,
}: {
  lote: LoteRiesgo;
  informe: Informe | null;
  precios: Record<string, PrecioCosecha>;
}) {
  const router = useRouter();
  const [pestania, setPestania] = useState<Pestania>("resumen");
  const [capas, setCapas] = useState<Capas | null>(null);
  const [pidiendo, setPidiendo] = useState(false);
  const r = informe?.resultado ?? null;
  const enCurso = informe?.estado === "pendiente" || informe?.estado === "procesando";

  // Mientras se procesa, se vuelve a consultar cada 20 segundos.
  useEffect(() => {
    if (!enCurso) return;
    const t = setInterval(() => router.refresh(), 20000);
    return () => clearInterval(t);
  }, [enCurso, router]);

  // Las capas (imágenes y grilla del simulador) pesan: se bajan aparte.
  useEffect(() => {
    if (!informe?.id || informe.estado !== "listo") return;
    createClient()
      .from("rl_informe")
      .select("capas")
      .eq("id", informe.id)
      .single()
      .then(({ data }) => setCapas((data?.capas as Capas) ?? null));
  }, [informe?.id, informe?.estado]);

  async function pedir() {
    setPidiendo(true);
    await createClient().from("rl_informe").insert({ lote_id: lote.id });
    setPidiendo(false);
    router.refresh();
  }

  const boton =
    "rounded-md border border-[var(--color-border)] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--color-surface-muted)] disabled:opacity-50";

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-[18px] font-semibold">{lote.nombre}</h1>
          <p className="text-[12.5px] text-[var(--color-ink-muted)]">
            {[lote.titular, lote.cuit && `CUIT ${lote.cuit}`, `${num(Number(lote.hectareas), 1)} ha`,
              r?.lote.departamento && `${r.lote.departamento}, ${r.lote.provincia}`]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {r && <p className="text-[11.5px] text-[var(--color-ink-faint)]">Informe del {fechaHora(r.generado)}</p>}
        </div>
        <div className="flex gap-2 print:hidden">
          {r && (
            <button className={boton} onClick={() => window.print()}>
              Imprimir / PDF
            </button>
          )}
          <button className={boton} onClick={pedir} disabled={pidiendo || enCurso}>
            {informe ? "Actualizar informe" : "Pedir informe"}
          </button>
        </div>
      </header>

      {enCurso && (
        <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-3 text-[12.5px]">
          {informe?.estado === "pendiente" ? "Informe en cola. " : "Procesando: "}
          {informe?.avance ?? ""}
          <span className="text-[var(--color-ink-faint)]"> · se actualiza solo</span>
        </div>
      )}
      {informe?.estado === "error" && (
        <div className="rounded-md border border-[var(--color-danger)] p-3 text-[12.5px] text-[var(--color-danger)]">
          El informe falló: {informe.error}
        </div>
      )}

      {r && (
        <>
          <nav className="flex flex-wrap gap-1 border-b border-[var(--color-border)] print:hidden">
            {PESTANIAS.map(([clave, etiqueta]) => (
              <button
                key={clave}
                onClick={() => setPestania(clave)}
                className={`-mb-px border-b-2 px-3 py-1.5 text-[12.5px] ${
                  pestania === clave
                    ? "border-[var(--color-accent)] font-medium text-[var(--color-accent)]"
                    : "border-transparent text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                }`}
              >
                {etiqueta}
              </button>
            ))}
          </nav>
          {PESTANIAS.map(([clave, etiqueta]) => (
            <section key={clave} className={pestania === clave ? "" : "hidden print:block"}>
              <h2 className="mb-2 hidden text-[15px] font-semibold print:block">{etiqueta}</h2>
              {clave === "resumen" && <Resumen r={r} />}
              {clave === "credito" && <Credito r={r} ha={Number(lote.hectareas)} precios={precios} />}
              {clave === "campania" && <ClimaCampania loteId={lote.id} activo={pestania === clave} />}
              {clave === "cultivos" && <Cultivos r={r} />}
              {clave === "agua" && <Agua r={r} capas={capas} activo={pestania === clave} contorno={lote.geojson} />}
              {clave === "relieve" && <Relieve r={r} capas={capas} activo={pestania === clave} contorno={lote.geojson} />}
              {clave === "rinde" && <Rinde r={r} />}
              {clave === "suelo" && <SueloClima r={r} capas={capas} activo={pestania === clave} contorno={lote.geojson} />}
            </section>
          ))}
        </>
      )}
    </div>
  );
}
