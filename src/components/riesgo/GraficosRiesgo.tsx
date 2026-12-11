"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Resultado } from "@/lib/riesgo/tipos";
import { COLOR_CULTIVO, SERIE } from "@/lib/riesgo/escalas";

export const EJE = { fontSize: 11, fill: "var(--color-ink-faint)" };
export const AYUDA = {
  contentStyle: {
    background: "var(--color-surface)",
    border: "1px solid var(--color-border)",
    borderRadius: 6,
    fontSize: 12,
  },
  cursor: { fill: "var(--color-surface-muted)", opacity: 0.5 },
};
const REJILLA = <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" vertical={false} />;
const TENUE = "#a8a196";
const LEYENDA = { wrapperStyle: { fontSize: 11 }, iconSize: 9 };
const n = (x: number | null | undefined, d = 0) =>
  x == null ? "—" : Number(x).toLocaleString("es-AR", { maximumFractionDigits: d });

export function Marco({
  titulo,
  subtitulo,
  children,
  alto = 220,
}: {
  titulo: string;
  subtitulo?: string;
  children: React.ReactElement;
  alto?: number;
}) {
  return (
    <figure className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
      <figcaption className="mb-2">
        <span className="text-[12.5px] font-medium">{titulo}</span>
        {subtitulo && <span className="block text-[11px] text-[var(--color-ink-faint)]">{subtitulo}</span>}
      </figcaption>
      <div style={{ height: alto }}>
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

/** Dos gráficos con el mismo eje de años: duración y extensión del agua (nunca en doble eje). */
export function GraficoAgua({ agua }: { agua: NonNullable<Resultado["agua"]> }) {
  const datos = agua.anual.map((a) => ({ ...a, pct_max: a.pct_max ?? 0 }));
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Marco titulo="Días con agua en el lote, por año" subtitulo="interpolados entre pasadas del satélite" alto={190}>
        <BarChart data={datos} margin={{ left: -18, right: 4, top: 5 }}>
          {REJILLA}
          <XAxis dataKey="anio" tick={EJE} />
          <YAxis tick={EJE} allowDecimals={false} />
          <Tooltip {...AYUDA} formatter={(v) => [`${n(Number(v))} días`, "Con agua"]} />
          <Bar dataKey="dias_anegado" fill={SERIE[0]} radius={[4, 4, 0, 0]} />
        </BarChart>
      </Marco>
      <Marco titulo="Máximo del lote con agua, por año (%)" subtitulo={`la línea marca el umbral de evento (${agua.umbral_anegado_pct} %)`} alto={190}>
        <BarChart data={datos} margin={{ left: -18, right: 4, top: 5 }}>
          {REJILLA}
          <XAxis dataKey="anio" tick={EJE} />
          <YAxis tick={EJE} unit="%" />
          <Tooltip {...AYUDA} formatter={(v) => [`${n(Number(v), 1)} %`, "Máximo con agua"]} />
          <ReferenceLine y={agua.umbral_anegado_pct} stroke="var(--color-ink-muted)" strokeDasharray="4 3" />
          <Bar dataKey="pct_max" fill={SERIE[1]} radius={[4, 4, 0, 0]} />
        </BarChart>
      </Marco>
    </div>
  );
}

export function GraficoLluvia({ clima }: { clima: NonNullable<Resultado["clima"]> }) {
  const media = clima.lluvia_media_anual_mm;
  return (
    <Marco titulo="Lluvia anual (mm)" subtitulo={`línea: media ${n(media)} mm · CHIRPS`}>
      <BarChart data={clima.lluvia_anual} margin={{ left: -10, right: 0, top: 5 }}>
        {REJILLA}
        <XAxis dataKey="anio" tick={EJE} interval={4} />
        <YAxis tick={EJE} />
        <Tooltip {...AYUDA} formatter={(v) => [`${n(Number(v))} mm (${n(((Number(v) - media) / media) * 100)} % vs media)`, "Lluvia"]} />
        <ReferenceLine y={media} stroke="var(--color-ink-muted)" strokeDasharray="4 3" />
        <Bar dataKey="mm" fill={SERIE[0]} radius={[3, 3, 0, 0]} />
      </BarChart>
    </Marco>
  );
}

export function GraficoNdvi({ serie }: { serie: { mes: string; ndvi: number | null }[] }) {
  return (
    <Marco titulo="Índice verde (NDVI) mensual del lote" subtitulo="Sentinel-2; cada pico es un cultivo en su máximo">
      <AreaChart data={serie} margin={{ left: -10, right: 0, top: 5 }}>
        {REJILLA}
        <XAxis dataKey="mes" tick={EJE} interval={11} />
        <YAxis tick={EJE} domain={[0, 1]} />
        <Tooltip {...AYUDA} formatter={(v) => [n(Number(v), 2), "NDVI"]} />
        <Area dataKey="ndvi" stroke={SERIE[2]} strokeWidth={2} fill={SERIE[2]} fillOpacity={0.12} dot={false} connectNulls />
      </AreaChart>
    </Marco>
  );
}

/** Porcentaje del lote en cada cultivo por campaña (verano), barras apiladas al 100 %. */
export function GraficoCultivos({ cultivos }: { cultivos: NonNullable<Resultado["cultivos"]> }) {
  const claves = Array.from(new Set(cultivos.flatMap((c) => Object.keys(c.verano))));
  const datos = cultivos.map((c) => ({ campania: c.campania.replace(/^20(\d\d)-20(\d\d)$/, "$1/$2"), ...c.verano }));
  const color = (k: string, i: number) => COLOR_CULTIVO[k] ?? SERIE[(i + 3) % SERIE.length];
  return (
    <Marco titulo="Cultivo de verano por campaña (% del lote)" subtitulo="Mapa Nacional de Cultivos" alto={240}>
      <BarChart data={datos} margin={{ left: -18, right: 4, top: 5 }}>
        {REJILLA}
        <XAxis dataKey="campania" tick={EJE} />
        <YAxis tick={EJE} unit="%" domain={[0, 100]} />
        <Tooltip {...AYUDA} formatter={(v, k) => [`${n(Number(v))} %`, String(k)]} />
        <Legend {...LEYENDA} />
        {claves.map((k, i) => (
          <Bar key={k} dataKey={k} stackId="a" fill={color(k, i)} stroke="var(--color-surface)" strokeWidth={1} />
        ))}
      </BarChart>
    </Marco>
  );
}

/** Cuánto del lote queda bajo cada altura sobre el punto más bajo. */
export function GraficoCurvaSuperficie({ relieve }: { relieve: NonNullable<Resultado["relieve"]> }) {
  const datos = [{ sobre_minimo_m: 0, pct: 0, ha: 0 }, ...relieve.curva_superficie];
  return (
    <Marco titulo="Superficie del lote bajo cada altura (%)" subtitulo="metros sobre la cota mínima; una subida brusca marca un plano anegable">
      <AreaChart data={datos} margin={{ left: -10, right: 8, top: 5 }}>
        {REJILLA}
        <XAxis dataKey="sobre_minimo_m" type="number" tick={EJE} unit=" m" domain={[0, "dataMax"]} />
        <YAxis tick={EJE} unit="%" domain={[0, 100]} />
        <Tooltip
          {...AYUDA}
          labelFormatter={(m) => `Hasta +${n(Number(m), 2)} m`}
          formatter={(v, _k, p) => [`${n(Number(v), 1)} % (${n((p.payload as { ha: number }).ha, 1)} ha)`, "Del lote"]}
        />
        <Area dataKey="pct" type="monotone" stroke={SERIE[6]} strokeWidth={2} fill={SERIE[6]} fillOpacity={0.12} />
      </AreaChart>
    </Marco>
  );
}

/** Rango de rinde esperable por cultivo: barra flotante P10–P90 con el P50 marcado. */
export function GraficoRangoRinde({ simulado }: { simulado: NonNullable<NonNullable<Resultado["rinde"]>["simulado"]> }) {
  const datos = Object.entries(simulado).map(([c, s]) => ({
    cultivo: c,
    base: s.p10_kg,
    rango: s.p90_kg - s.p10_kg,
    p10: s.p10_kg,
    p50: s.p50_kg,
    p90: s.p90_kg,
  }));
  return (
    <Marco titulo="Rinde esperable en el lote (kg/ha)" subtitulo="barra: de un año malo (P10) a uno bueno (P90) · punto: año medio (P50)" alto={60 + datos.length * 44}>
      <ComposedChart data={datos} layout="vertical" margin={{ left: 10, right: 16, top: 5 }}>
        <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" horizontal={false} />
        <XAxis type="number" tick={EJE} />
        <YAxis type="category" dataKey="cultivo" tick={{ ...EJE, fill: "var(--color-ink)" }} width={70} />
        <Tooltip
          {...AYUDA}
          content={({ active, payload }) => {
            const d = payload?.[0]?.payload as (typeof datos)[number] | undefined;
            if (!active || !d) return null;
            return (
              <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5 text-[12px]">
                <p className="font-medium">{d.cultivo}</p>
                <p className="mono">P10 {n(d.p10)} · P50 {n(d.p50)} · P90 {n(d.p90)}</p>
              </div>
            );
          }}
        />
        <Bar dataKey="base" stackId="r" fill="transparent" />
        <Bar dataKey="rango" stackId="r" fill={SERIE[0]} fillOpacity={0.35} radius={4} barSize={18} />
        <Line dataKey="p50" stroke="none" dot={{ r: 5, fill: SERIE[0], stroke: "var(--color-surface)", strokeWidth: 2 }} isAnimationActive={false} />
      </ComposedChart>
    </Marco>
  );
}

export function GraficoRindeHistorico({ filas }: { filas: NonNullable<NonNullable<Resultado["rinde"]>["historico"]> }) {
  const datos = filas.map((f) => ({ ...f, etiqueta: `${f.campania.slice(2, 4)}/${f.campania.slice(7)} ${f.cultivo}` }));
  return (
    <Marco titulo="Rinde estimado del lote frente al departamento (kg/ha)">
      <BarChart data={datos} margin={{ left: -5, right: 0, top: 5 }} barGap={2}>
        {REJILLA}
        <XAxis dataKey="etiqueta" tick={{ ...EJE, fontSize: 10 }} interval={0} angle={-20} textAnchor="end" height={50} />
        <YAxis tick={EJE} />
        <Tooltip {...AYUDA} formatter={(v, k) => [`${n(Number(v))} kg/ha`, String(k)]} />
        <Legend {...LEYENDA} />
        <Bar dataKey="rinde_depto_kg" name="Departamento" fill={TENUE} radius={[4, 4, 0, 0]} />
        <Bar dataKey="rinde_lote_kg" name="Lote (estimado)" fill={SERIE[0]} radius={[4, 4, 0, 0]} />
      </BarChart>
    </Marco>
  );
}

export function GraficoRindeSimulado({
  cultivo,
  serie,
}: {
  cultivo: string;
  serie: { anio: number; simulado_kg: number; depto_kg: number | null }[];
}) {
  const vals = serie.map((s) => s.simulado_kg).sort((a, b) => a - b);
  const p50 = vals[Math.floor(vals.length / 2)];
  return (
    <Marco titulo={`${cultivo}: rinde simulado por campaña frente al departamento (kg/ha)`} subtitulo="línea punteada: mediana simulada" alto={200}>
      <LineChart data={serie} margin={{ left: -5, right: 0, top: 5 }}>
        {REJILLA}
        <XAxis dataKey="anio" tick={EJE} interval={4} />
        <YAxis tick={EJE} />
        <Tooltip {...AYUDA} formatter={(v, k) => [`${n(Number(v))} kg/ha`, String(k)]} />
        <Legend {...LEYENDA} />
        {p50 && <ReferenceLine y={p50} stroke={SERIE[0]} strokeDasharray="4 3" strokeOpacity={0.6} />}
        <Line dataKey="simulado_kg" name="Simulado en el lote" stroke={SERIE[0]} strokeWidth={2} dot={false} />
        <Line dataKey="depto_kg" name="Departamento (MAGyP)" stroke={TENUE} strokeWidth={1.5} dot={false} connectNulls />
      </LineChart>
    </Marco>
  );
}
