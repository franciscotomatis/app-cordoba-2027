"use client";

import { useEffect, useState } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ClimaCampania as Datos } from "@/lib/riesgo/clima";
import { AYUDA, EJE, Marco } from "./GraficosRiesgo";
import { SERIE } from "@/lib/riesgo/escalas";

const n = (x: number | null | undefined, d = 0) =>
  x == null || !Number.isFinite(x) ? "—" : x.toLocaleString("es-AR", { maximumFractionDigits: d, minimumFractionDigits: d });
const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const corta = (f: string) => `${+f.slice(8, 10)} ${MES[+f.slice(5, 7) - 1]}`;
const DIA_SEM = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const diaSemana = (f: string) => DIA_SEM[new Date(f + "T12:00:00Z").getUTCDay()];
const REJILLA = <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" vertical={false} />;
const LEYENDA = { wrapperStyle: { fontSize: 11 }, iconSize: 9 };

function Dato({ titulo, valor, nota, tono }: { titulo: string; valor: string; nota?: string; tono?: "bien" | "mal" }) {
  const color = tono === "bien" ? "var(--color-positive)" : tono === "mal" ? "var(--color-danger)" : undefined;
  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5">
      <p className="text-[11px] uppercase tracking-wide text-[var(--color-ink-faint)]">{titulo}</p>
      <p className="mono mt-1 text-[18px] font-semibold leading-tight" style={{ color }}>
        {valor}
      </p>
      {nota && <p className="text-[11px] text-[var(--color-ink-muted)]">{nota}</p>}
    </div>
  );
}

/** Cómo viene la campaña en curso frente a las 30 anteriores, y el pronóstico a 16 días. */
export function ClimaCampania({ loteId, activo }: { loteId: string; activo: boolean }) {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activo || datos) return;
    let vivo = true;
    fetch(`/api/riesgo/clima?lote=${loteId}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? `error ${r.status}`);
        return j as Datos;
      })
      .then((d) => vivo && setDatos(d))
      .catch((e) => vivo && setError((e as Error).message));
    return () => {
      vivo = false;
    };
  }, [activo, datos, loteId]);

  if (error) return <p className="text-[12.5px] text-[var(--color-danger)]">No se pudo traer el clima de la campaña: {error}</p>;
  if (!datos)
    return (
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[74px] animate-pulse rounded-lg bg-[var(--color-surface-muted)]" />
          ))}
        </div>
        <p className="text-[12px] text-[var(--color-ink-muted)]">Bajando 30 campañas de lluvia del lote…</p>
      </div>
    );

  const d = datos;
  const serie = d.serie.map((x) => ({ ...x, banda: x.p10 != null && x.p90 != null ? [x.p10, x.p90] : null }));
  const dif = d.lluvia - d.normal;
  const tercil = d.posicion / d.campaniasNormal;
  const lectura =
    tercil < 0.2 ? "muy por debajo de lo normal" : tercil < 0.4 ? "por debajo de lo normal" : tercil <= 0.6 ? "normal" : tercil <= 0.8 ? "por encima de lo normal" : "muy por encima de lo normal";
  const mesHoy = +d.hoy.slice(5, 7);
  const mensual = d.mensual.map((m) => ({ ...m, nombre: m.mes === mesHoy ? `${MES[m.mes - 1]} (al ${+d.hoy.slice(8, 10)})` : MES[m.mes - 1] }));
  const heladasPron = d.pronostico.filter((x) => (x.tmin ?? 99) < 0).length;
  const calorPron = d.pronostico.filter((x) => (x.tmax ?? 0) >= 35).length;

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3 text-[13px]">
        Campaña {d.campania}: desde el 1 de julio llovieron <b className="mono">{n(d.lluvia)} mm</b>,{" "}
        {dif >= 0 ? `${n(dif)} mm más` : `${n(-dif)} mm menos`} que lo normal a esta fecha ({n(d.normal)} mm). Es una campaña{" "}
        <b>{lectura}</b>: llovió más que en {d.posicion} de las últimas {d.campaniasNormal}.
        {d.pronostico16 > 0 && ` Para los próximos 16 días se pronostican ${n(d.pronostico16)} mm.`}
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Dato
          titulo="Lluvia de la campaña"
          valor={`${n(d.lluvia)} mm`}
          nota={`${d.anomaliaPct != null ? `${d.anomaliaPct > 0 ? "+" : ""}${d.anomaliaPct} %` : "—"} frente a lo normal`}
          tono={d.anomaliaPct == null ? undefined : d.anomaliaPct <= -25 ? "mal" : undefined}
        />
        <Dato titulo="Últimos 30 días" valor={`${n(d.lluvia30)} mm`} nota={`lo normal: ${n(d.normal30)} mm`} />
        <Dato
          titulo="Balance de agua"
          valor={`${d.balance > 0 ? "+" : ""}${n(d.balance)} mm`}
          nota={`lluvia − evapotranspiración; normal ${n(d.balanceNormal)} mm`}
          tono={d.balance < d.balanceNormal - 100 ? "mal" : undefined}
        />
        <Dato
          titulo="Días sin lluvia útil"
          valor={`${d.diasSinLluvia}`}
          nota="seguidos, sin días de 5 mm o más"
          tono={d.diasSinLluvia >= 20 ? "mal" : undefined}
        />
      </div>

      <Marco
        titulo="Lluvia acumulada desde el 1 de julio (mm)"
        subtitulo={`banda: 8 de cada 10 campañas anteriores (${d.campaniasNormal} campañas) · línea punteada gris: mediana · punteada azul: con el pronóstico`}
        alto={280}
      >
        <ComposedChart data={serie} margin={{ left: -6, right: 10, top: 8 }}>
          {REJILLA}
          <XAxis dataKey="fecha" tick={EJE} tickFormatter={corta} minTickGap={40} />
          <YAxis tick={EJE} />
          <Tooltip
            {...AYUDA}
            labelFormatter={(f) => corta(String(f))}
            formatter={(v, k) => {
              const nombre: Record<string, string> = { pp: "Esta campaña", ppPronostico: "Con pronóstico", normal: "Mediana", banda: "Rango habitual" };
              const val = Array.isArray(v) ? `${n(Number(v[0]))} – ${n(Number(v[1]))} mm` : `${n(Number(v))} mm`;
              return [val, nombre[String(k)] ?? String(k)];
            }}
          />
          <Legend {...LEYENDA} />
          <Area dataKey="banda" name="Rango habitual (P10–P90)" stroke="none" fill={SERIE[0]} fillOpacity={0.12} isAnimationActive={false} />
          <Line dataKey="normal" name="Mediana" stroke="var(--color-ink-faint)" strokeDasharray="5 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />
          <Line dataKey="pp" name="Esta campaña" stroke={SERIE[0]} strokeWidth={2.5} dot={false} isAnimationActive={false} />
          <Line dataKey="ppPronostico" name="Con pronóstico" stroke={SERIE[0]} strokeWidth={2} strokeDasharray="4 3" dot={false} isAnimationActive={false} />
          <ReferenceLine x={d.hoy} stroke="var(--color-ink-muted)" strokeDasharray="2 3" label={{ value: "hoy", fontSize: 10, fill: "var(--color-ink-muted)", position: "top" }} />
        </ComposedChart>
      </Marco>

      <div className="grid gap-4 lg:grid-cols-2">
        <Marco titulo="Lluvia por mes: esta campaña y lo normal (mm)" subtitulo="lo normal es la mediana de las 30 campañas anteriores; el mes en curso, a los mismos días" alto={220}>
          <BarChart data={mensual} margin={{ left: -14, right: 6, top: 8 }} barGap={2}>
            {REJILLA}
            <XAxis dataKey="nombre" tick={EJE} />
            <YAxis tick={EJE} />
            <Tooltip {...AYUDA} formatter={(v, k) => [`${n(Number(v))} mm`, String(k)]} />
            <Legend {...LEYENDA} />
            <Bar dataKey="normal" name="Normal" fill="#9fb3c2" radius={[4, 4, 0, 0]} isAnimationActive={false} />
            <Bar dataKey="actual" name="Esta campaña" fill={SERIE[0]} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </Marco>
        <Marco titulo="Balance de agua acumulado (mm)" subtitulo="lluvia menos evapotranspiración de referencia (FAO); más negativo = más seco" alto={220}>
          <LineChart data={serie} margin={{ left: -6, right: 10, top: 8 }}>
            {REJILLA}
            <XAxis dataKey="fecha" tick={EJE} tickFormatter={corta} minTickGap={40} />
            <YAxis tick={EJE} />
            <Tooltip {...AYUDA} labelFormatter={(f) => corta(String(f))} formatter={(v, k) => [`${n(Number(v))} mm`, String(k)]} />
            <Legend {...LEYENDA} />
            <ReferenceLine y={0} stroke="var(--color-ink-faint)" />
            <Line dataKey="balanceNormal" name="Normal" stroke="var(--color-ink-faint)" strokeDasharray="5 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />
            <Line dataKey="balance" name="Esta campaña" stroke={SERIE[1]} strokeWidth={2.5} dot={false} isAnimationActive={false} />
          </LineChart>
        </Marco>
      </div>

      <h3 className="pt-1 text-[13px] font-semibold">Pronóstico a 16 días</h3>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Dato titulo="Lluvia pronosticada" valor={`${n(d.pronostico16)} mm`} nota="suma de los 16 días" />
        <Dato titulo="Días con lluvia" valor={`${d.pronostico.filter((x) => x.pp >= 1).length}`} nota="de 1 mm o más" />
        <Dato titulo="Heladas" valor={`${heladasPron}`} nota={`en la campaña van ${d.heladas} (normal ${d.heladasNormal})`} tono={heladasPron ? "mal" : undefined} />
        <Dato titulo="Días de 35 °C o más" valor={`${calorPron}`} nota="estrés por calor" tono={calorPron >= 3 ? "mal" : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Marco titulo="Lluvia diaria pronosticada (mm)" alto={200}>
          <BarChart data={d.pronostico} margin={{ left: -18, right: 6, top: 8 }}>
            {REJILLA}
            <XAxis dataKey="fecha" tick={EJE} tickFormatter={(f) => `${diaSemana(f)} ${+f.slice(8, 10)}`} interval={1} />
            <YAxis tick={EJE} />
            <Tooltip {...AYUDA} labelFormatter={(f) => `${diaSemana(String(f))} ${corta(String(f))}`} formatter={(v) => [`${n(Number(v), 1)} mm`, "Lluvia"]} />
            <Bar dataKey="pp" fill={SERIE[0]} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </Marco>
        <Marco titulo="Temperatura mínima y máxima pronosticada (°C)" subtitulo="línea roja: 0 °C" alto={200}>
          <LineChart data={d.pronostico} margin={{ left: -18, right: 6, top: 8 }}>
            {REJILLA}
            <XAxis dataKey="fecha" tick={EJE} tickFormatter={(f) => `${diaSemana(f)} ${+f.slice(8, 10)}`} interval={1} />
            <YAxis tick={EJE} />
            <Tooltip {...AYUDA} labelFormatter={(f) => `${diaSemana(String(f))} ${corta(String(f))}`} formatter={(v, k) => [`${n(Number(v), 1)} °C`, String(k)]} />
            <Legend {...LEYENDA} />
            <ReferenceLine y={0} stroke="var(--color-danger)" strokeDasharray="4 3" />
            <Line dataKey="tmax" name="Máxima" stroke={SERIE[1]} strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
            <Line dataKey="tmin" name="Mínima" stroke={SERIE[0]} strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
          </LineChart>
        </Marco>
      </div>
      <p className="text-[11.5px] leading-relaxed text-[var(--color-ink-faint)]">
        Fuente: Open-Meteo. Lo observado es el reanálisis ERA5-Land (celda de ~9 km en el centro del lote, {n(d.lat, 2)}, {n(d.lon, 2)}),
        con datos hasta el {corta(d.ultimoArchivo)}; los días siguientes y el pronóstico salen del modelo de pronóstico. Lo normal se
        calcula con la misma fuente sobre las {d.campaniasNormal} campañas anteriores, para que la comparación no arrastre diferencias
        entre productos.
      </p>
    </div>
  );
}
