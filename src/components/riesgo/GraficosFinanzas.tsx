"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceDot,
  ReferenceLine,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { AYUDA, EJE, Marco } from "./GraficosRiesgo";
import { SERIE } from "@/lib/riesgo/escalas";
import type { FilaChicago, FilaDolar, Posicion, Punto, TasaBanco } from "@/lib/riesgo/mercado";

const REJILLA = <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" vertical={false} />;
const LEYENDA = { wrapperStyle: { fontSize: 11 }, iconSize: 9 };
const TENUE = "var(--color-ink-muted)";
export const n = (x: number | null | undefined, d = 0) =>
  x == null || !Number.isFinite(x) ? "—" : x.toLocaleString("es-AR", { maximumFractionDigits: d, minimumFractionDigits: d });
const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const fechaCorta = (f: string) => `${MES[+f.slice(5, 7) - 1]} ${f.slice(2, 4)}`;
const diaCorto = (f: string) => `${+f.slice(8, 10)} ${MES[+f.slice(5, 7) - 1]}`;

/** Curva de futuros del grano frente al precio que empata con vender hoy y colocar la plata. */
export function CurvaFuturos({
  grano,
  curva,
  equilibrio,
  elegida,
}: {
  grano: string;
  curva: Posicion[];
  equilibrio: (meses: number) => number;
  elegida: string | null;
}) {
  const datos = curva.map((p) => ({ ...p, empate: Math.round(equilibrio(p.meses) * 10) / 10 }));
  return (
    <Marco
      titulo={`${grano}: curva de futuros en Rosario (USD/t)`}
      subtitulo="por encima de la línea punteada, guardar y vender a esa posición le gana a vender hoy"
      alto={230}
    >
      <LineChart data={datos} margin={{ left: -8, right: 10, top: 8 }}>
        {REJILLA}
        <XAxis dataKey="posicion" tick={EJE} />
        <YAxis tick={EJE} domain={["auto", "auto"]} />
        <Tooltip
          {...AYUDA}
          formatter={(v, k) => [`USD ${n(Number(v), 1)}`, String(k)]}
          labelFormatter={(l, p) => {
            const d = p?.[0]?.payload as (typeof datos)[number] | undefined;
            return d ? `${l} · ${n(d.meses, 1)} meses · interés abierto ${n(d.interesAbierto)}` : String(l);
          }}
        />
        <Legend {...LEYENDA} />
        <Line dataKey="precio" name="Futuro A3" stroke={SERIE[0]} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
        <Line dataKey="empate" name="Precio que empata con vender hoy" stroke={TENUE} strokeWidth={1.5} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
        {elegida && datos.find((d) => d.posicion === elegida) && (
          <ReferenceDot x={elegida} y={datos.find((d) => d.posicion === elegida)!.precio} r={6} fill={SERIE[0]} stroke="var(--color-surface)" strokeWidth={2} />
        )}
      </LineChart>
    </Marco>
  );
}

/** Dólar futuro por posición y la devaluación mensual que descuenta el mercado en cada tramo. */
export function CurvaDolar({ spot, curva }: { spot: number; curva: Posicion[] }) {
  const datos = curva.map((p, i) => {
    const previo = i ? curva[i - 1] : { meses: 0, precio: spot };
    const tramo = p.meses - previo.meses > 0.1 ? ((p.precio / previo.precio) ** (1 / (p.meses - previo.meses)) - 1) * 100 : null;
    const acumulada = p.meses > 0.1 ? ((p.precio / spot) ** (1 / p.meses) - 1) * 100 : null;
    return { posicion: p.posicion, precio: p.precio, tramo: tramo && +tramo.toFixed(2), acumulada: acumulada && +acumulada.toFixed(2) };
  });
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Marco titulo="Dólar futuro en A3 ($/USD)" subtitulo={`línea punteada: mayorista hoy, $ ${n(spot)}`} alto={210}>
        <LineChart data={datos} margin={{ left: 0, right: 10, top: 8 }}>
          {REJILLA}
          <XAxis dataKey="posicion" tick={EJE} />
          <YAxis tick={EJE} domain={["auto", "auto"]} />
          <Tooltip {...AYUDA} formatter={(v) => [`$ ${n(Number(v), 1)}`, "Futuro"]} />
          <ReferenceLine y={spot} stroke={TENUE} strokeDasharray="4 3" />
          <Line dataKey="precio" stroke={SERIE[0]} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
        </LineChart>
      </Marco>
      <Marco titulo="Devaluación mensual que descuenta el mercado (%)" subtitulo="barras: mes a mes · línea: promedio desde hoy" alto={210}>
        <ComposedChart data={datos} margin={{ left: -14, right: 10, top: 8 }}>
          {REJILLA}
          <XAxis dataKey="posicion" tick={EJE} />
          <YAxis tick={EJE} unit="%" />
          <Tooltip {...AYUDA} formatter={(v, k) => [`${n(Number(v), 2)} %`, String(k)]} />
          <Legend {...LEYENDA} />
          <Bar dataKey="tramo" name="En ese mes" fill={SERIE[1]} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <Line dataKey="acumulada" name="Promedio desde hoy" stroke={SERIE[0]} strokeWidth={2} dot={false} isAnimationActive={false} />
        </ComposedChart>
      </Marco>
    </div>
  );
}

/**
 * Resultado de cada alternativa según la devaluación mensual. Donde dos líneas se cruzan cambia la
 * decisión: ese es el punto de inflexión.
 */
export function Sensibilidad({
  titulo,
  subtitulo,
  datos,
  series,
  actual,
  cruces,
}: {
  titulo: string;
  subtitulo: string;
  datos: Record<string, number>[];
  series: string[];
  actual: number;
  cruces: { x: number; etiqueta: string }[];
}) {
  return (
    <Marco titulo={titulo} subtitulo={subtitulo} alto={260}>
      <LineChart data={datos} margin={{ left: 4, right: 12, top: 14 }}>
        {REJILLA}
        <XAxis dataKey="dev" type="number" tick={EJE} unit="%" domain={["dataMin", "dataMax"]} />
        <YAxis tick={EJE} tickFormatter={(v) => `${n(v / 1000)} k`} domain={["auto", "auto"]} />
        <Tooltip
          {...AYUDA}
          labelFormatter={(d) => `Devaluación ${n(Number(d), 2)} % mensual`}
          formatter={(v, k) => [`USD ${n(Number(v))}`, String(k)]}
        />
        <Legend {...LEYENDA} />
        <ReferenceLine x={actual} stroke={TENUE} strokeDasharray="4 3" label={{ value: "supuesto", fontSize: 10, fill: "var(--color-ink-muted)", position: "top" }} />
        {cruces.map((c) => (
          <ReferenceLine key={c.etiqueta} x={c.x} stroke={SERIE[7]} strokeOpacity={0.6} label={{ value: c.etiqueta, fontSize: 10, fill: "var(--color-ink-muted)", position: "insideTopRight" }} />
        ))}
        {series.map((s, i) => (
          <Line key={s} dataKey={s} stroke={SERIE[i]} strokeWidth={2} dot={false} isAnimationActive={false} />
        ))}
      </LineChart>
    </Marco>
  );
}

export function HistoriaContrato({ simbolo, puntos }: { simbolo: string; puntos: Punto[] | null }) {
  if (!puntos) return <Marco titulo={`${simbolo}: último año (USD/t)`} alto={200}><div /></Marco>;
  const vals = puntos.map((p) => p.valor);
  const max = Math.max(...vals);
  const min = Math.min(...vals);
  const iMax = vals.indexOf(max);
  const iMin = vals.indexOf(min);
  return (
    <Marco titulo={`${simbolo}: cierres del último año`} subtitulo={puntos.length ? `máximo ${n(max, 1)} · mínimo ${n(min, 1)} · último ${n(vals.at(-1), 1)}` : "sin operaciones"} alto={200}>
      <AreaChart data={puntos} margin={{ left: -8, right: 10, top: 8 }}>
        {REJILLA}
        <XAxis dataKey="fecha" tick={EJE} tickFormatter={fechaCorta} minTickGap={30} />
        <YAxis tick={EJE} domain={["auto", "auto"]} />
        <Tooltip {...AYUDA} labelFormatter={(f) => diaCorto(String(f)) + " " + String(f).slice(0, 4)} formatter={(v) => [n(Number(v), 1), "Ajuste"]} />
        <Area dataKey="valor" stroke={SERIE[0]} strokeWidth={2} fill={SERIE[0]} fillOpacity={0.1} isAnimationActive={false} />
        {puntos[iMax] && <ReferenceDot x={puntos[iMax].fecha} y={max} r={4} fill={SERIE[2]} stroke="var(--color-surface)" />}
        {puntos[iMin] && <ReferenceDot x={puntos[iMin].fecha} y={min} r={4} fill={SERIE[7]} stroke="var(--color-surface)" />}
      </AreaChart>
    </Marco>
  );
}

export function Dolares({ filas }: { filas: FilaDolar[] }) {
  const brecha = filas
    .filter((f) => f.oficial && f.ccl)
    .map((f) => ({ fecha: f.fecha, brecha: +(((f.ccl! / f.oficial!) - 1) * 100).toFixed(1) }));
  return (
    <div className="grid gap-3 md:grid-cols-[1.4fr_1fr]">
      <Marco titulo="Dólar oficial, MEP y contado con liquidación ($/USD)" subtitulo="último año, cierre diario" alto={220}>
        <LineChart data={filas} margin={{ left: 0, right: 10, top: 8 }}>
          {REJILLA}
          <XAxis dataKey="fecha" tick={EJE} tickFormatter={fechaCorta} minTickGap={30} />
          <YAxis tick={EJE} domain={["auto", "auto"]} />
          <Tooltip {...AYUDA} labelFormatter={(f) => String(f)} formatter={(v, k) => [`$ ${n(Number(v), 1)}`, String(k)]} />
          <Legend {...LEYENDA} />
          <Line dataKey="oficial" name="Oficial" stroke={SERIE[0]} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
          <Line dataKey="mep" name="MEP" stroke={SERIE[1]} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
          <Line dataKey="ccl" name="Contado con liqui" stroke={SERIE[2]} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
        </LineChart>
      </Marco>
      <Marco titulo="Brecha del contado con liqui sobre el oficial (%)" alto={220}>
        <AreaChart data={brecha} margin={{ left: -14, right: 10, top: 8 }}>
          {REJILLA}
          <XAxis dataKey="fecha" tick={EJE} tickFormatter={fechaCorta} minTickGap={30} />
          <YAxis tick={EJE} unit="%" />
          <Tooltip {...AYUDA} labelFormatter={(f) => String(f)} formatter={(v) => [`${n(Number(v), 1)} %`, "Brecha"]} />
          <ReferenceLine y={0} stroke={TENUE} />
          <Area dataKey="brecha" stroke={SERIE[6]} strokeWidth={2} fill={SERIE[6]} fillOpacity={0.12} isAnimationActive={false} />
        </AreaChart>
      </Marco>
    </div>
  );
}

export function InflacionVsTasa({ filas }: { filas: { mes: string; inflacion: number; plazoFijo: number | null }[] }) {
  const datos = filas.map((f) => ({ ...f, real: f.plazoFijo != null ? +(f.plazoFijo - f.inflacion).toFixed(2) : null }));
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Marco titulo="Inflación mensual frente al plazo fijo en pesos (% mensual)" subtitulo="INDEC y tasa de plazo fijo del BCRA (TNA / 12)" alto={220}>
        <ComposedChart data={datos} margin={{ left: -14, right: 10, top: 8 }}>
          {REJILLA}
          <XAxis dataKey="mes" tick={EJE} tickFormatter={(m) => fechaCorta(m + "-01")} minTickGap={20} />
          <YAxis tick={EJE} unit="%" />
          <Tooltip {...AYUDA} labelFormatter={(m) => fechaCorta(String(m) + "-01")} formatter={(v, k) => [`${n(Number(v), 2)} %`, String(k)]} />
          <Legend {...LEYENDA} />
          <Bar dataKey="inflacion" name="Inflación" fill={SERIE[1]} radius={[3, 3, 0, 0]} isAnimationActive={false} />
          <Line dataKey="plazoFijo" name="Plazo fijo" stroke={SERIE[0]} strokeWidth={2} dot={false} isAnimationActive={false} />
        </ComposedChart>
      </Marco>
      <Marco titulo="Tasa real del plazo fijo (puntos por mes)" subtitulo="positiva: el plazo fijo le ganó a la inflación ese mes" alto={220}>
        <BarChart data={datos} margin={{ left: -14, right: 10, top: 8 }}>
          {REJILLA}
          <XAxis dataKey="mes" tick={EJE} tickFormatter={(m) => fechaCorta(m + "-01")} minTickGap={20} />
          <YAxis tick={EJE} />
          <Tooltip {...AYUDA} labelFormatter={(m) => fechaCorta(String(m) + "-01")} formatter={(v) => [`${n(Number(v), 2)} puntos`, "Tasa real"]} />
          <ReferenceLine y={0} stroke={TENUE} />
          <Bar dataKey="real" radius={[3, 3, 0, 0]} isAnimationActive={false}>
            {datos.map((d) => (
              <Cell key={d.mes} fill={(d.real ?? 0) >= 0 ? SERIE[0] : SERIE[1]} />
            ))}
          </Bar>
        </BarChart>
      </Marco>
    </div>
  );
}

export function Chicago({ filas }: { filas: FilaChicago[] }) {
  return (
    <Marco titulo="Chicago (CBOT), primera posición (USD/t)" subtitulo="referencia internacional, último año" alto={220}>
      <LineChart data={filas} margin={{ left: -8, right: 10, top: 8 }}>
        {REJILLA}
        <XAxis dataKey="fecha" tick={EJE} tickFormatter={fechaCorta} minTickGap={30} />
        <YAxis tick={EJE} domain={["auto", "auto"]} />
        <Tooltip {...AYUDA} labelFormatter={(f) => String(f)} formatter={(v, k) => [`USD ${n(Number(v), 1)}`, String(k)]} />
        <Legend {...LEYENDA} />
        <Line dataKey="Soja" stroke={SERIE[0]} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
        <Line dataKey="Maíz" stroke={SERIE[1]} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
        <Line dataKey="Trigo" stroke={SERIE[2]} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
      </LineChart>
    </Marco>
  );
}

/** Barras horizontales ordenadas (tasas por banco). */
export function BarrasBancos({
  titulo,
  subtitulo,
  filas,
  unidad = "%",
  color = SERIE[0],
}: {
  titulo: string;
  subtitulo?: string;
  filas: TasaBanco[];
  unidad?: string;
  color?: string;
}) {
  return (
    <Marco titulo={titulo} subtitulo={subtitulo} alto={Math.max(160, filas.length * 26 + 30)}>
      <BarChart data={filas} layout="vertical" margin={{ left: 4, right: 30, top: 4 }}>
        <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" horizontal={false} />
        <XAxis type="number" tick={EJE} unit={unidad} />
        <YAxis type="category" dataKey="banco" tick={{ ...EJE, fill: "var(--color-ink)" }} width={150} interval={0} />
        <Tooltip {...AYUDA} formatter={(v) => [`${n(Number(v), 2)} ${unidad}`, "TNA"]} />
        <Bar dataKey="tna" fill={color} radius={[0, 4, 4, 0]} barSize={12} isAnimationActive={false} label={{ position: "right", fontSize: 10, fill: "var(--color-ink-muted)", formatter: (v: unknown) => n(Number(v), 1) }} />
      </BarChart>
    </Marco>
  );
}
