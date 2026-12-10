"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Resultado } from "@/lib/riesgo/tipos";

const EJE = { fontSize: 11, fill: "var(--color-ink-faint)" };
const REJILLA = <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" vertical={false} />;
const AYUDA = {
  contentStyle: {
    background: "var(--color-surface)",
    border: "1px solid var(--color-border)",
    borderRadius: 6,
    fontSize: 12,
  },
};
const AGUA = "#3b7dd8";
const TENUE = "#a8a196";
const VERDE = "#4f7c4a";
const OCRE = "#c98a2e";

function Marco({ titulo, children, alto = 220 }: { titulo: string; children: React.ReactElement; alto?: number }) {
  return (
    <figure className="rounded-md border border-[var(--color-border)] p-3">
      <figcaption className="mb-2 text-[12.5px] font-medium">{titulo}</figcaption>
      <div style={{ height: alto }}>
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

export function GraficoAgua({ agua }: { agua: NonNullable<Resultado["agua"]> }) {
  return (
    <Marco titulo="Días con agua y máximo del lote anegado, por año">
      <ComposedChart data={agua.anual} margin={{ left: -10, right: 0, top: 5 }}>
        {REJILLA}
        <XAxis dataKey="anio" tick={EJE} />
        <YAxis yAxisId="d" tick={EJE} />
        <YAxis yAxisId="p" orientation="right" tick={EJE} unit="%" />
        <Tooltip {...AYUDA} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Bar yAxisId="d" dataKey="dias_anegado" name="Días con agua" fill={AGUA} radius={[2, 2, 0, 0]} />
        <Line yAxisId="p" dataKey="pct_max" name="Máximo del lote (%)" stroke={OCRE} strokeWidth={2} dot={{ r: 2 }} />
      </ComposedChart>
    </Marco>
  );
}

export function GraficoLluvia({ clima }: { clima: NonNullable<Resultado["clima"]> }) {
  return (
    <Marco titulo={`Lluvia anual (mm) · media ${clima.lluvia_media_anual_mm} mm`}>
      <BarChart data={clima.lluvia_anual} margin={{ left: -10, right: 0, top: 5 }}>
        {REJILLA}
        <XAxis dataKey="anio" tick={EJE} interval={4} />
        <YAxis tick={EJE} />
        <Tooltip {...AYUDA} />
        <Bar dataKey="mm" name="Lluvia (mm)" fill={AGUA} radius={[2, 2, 0, 0]} />
      </BarChart>
    </Marco>
  );
}

export function GraficoNdvi({ serie }: { serie: { mes: string; ndvi: number | null }[] }) {
  return (
    <Marco titulo="Índice verde (NDVI) mensual del lote">
      <LineChart data={serie} margin={{ left: -10, right: 0, top: 5 }}>
        {REJILLA}
        <XAxis dataKey="mes" tick={EJE} interval={11} />
        <YAxis tick={EJE} domain={[0, 1]} />
        <Tooltip {...AYUDA} />
        <Line dataKey="ndvi" name="NDVI" stroke={VERDE} strokeWidth={1.8} dot={false} connectNulls />
      </LineChart>
    </Marco>
  );
}

export function GraficoRindeHistorico({ filas }: { filas: NonNullable<NonNullable<Resultado["rinde"]>["historico"]> }) {
  const datos = filas.map((f) => ({ ...f, etiqueta: `${f.campania.slice(2, 4)}/${f.campania.slice(7)} ${f.cultivo}` }));
  return (
    <Marco titulo="Rinde estimado del lote frente al departamento (kg/ha)">
      <BarChart data={datos} margin={{ left: -5, right: 0, top: 5 }}>
        {REJILLA}
        <XAxis dataKey="etiqueta" tick={{ ...EJE, fontSize: 10 }} interval={0} angle={-20} textAnchor="end" height={50} />
        <YAxis tick={EJE} />
        <Tooltip {...AYUDA} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Bar dataKey="rinde_depto_kg" name="Departamento" fill={TENUE} radius={[2, 2, 0, 0]} />
        <Bar dataKey="rinde_lote_kg" name="Lote (estimado)" fill={VERDE} radius={[2, 2, 0, 0]} />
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
  return (
    <Marco titulo={`${cultivo}: rinde simulado por campaña frente al departamento (kg/ha)`} alto={200}>
      <LineChart data={serie} margin={{ left: -5, right: 0, top: 5 }}>
        {REJILLA}
        <XAxis dataKey="anio" tick={EJE} interval={4} />
        <YAxis tick={EJE} />
        <Tooltip {...AYUDA} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Line dataKey="simulado_kg" name="Simulado en el lote" stroke={VERDE} strokeWidth={1.8} dot={false} />
        <Line dataKey="depto_kg" name="Departamento (MAGyP)" stroke={TENUE} strokeWidth={1.5} dot={false} connectNulls />
      </LineChart>
    </Marco>
  );
}
