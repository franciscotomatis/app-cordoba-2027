"use client";

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import type { Resultado } from "@/lib/riesgo/tipos";
import type { PrecioCosecha } from "@/lib/riesgo/mercado";
import { COLOR_DICTAMEN, datosDeResultado, puntaje } from "@/lib/riesgo/puntaje";
import { AYUDA, EJE, Marco } from "./GraficosRiesgo";
import { SERIE } from "@/lib/riesgo/escalas";

const n = (x: number | null | undefined, d = 0) =>
  x == null || !Number.isFinite(x) ? "—" : x.toLocaleString("es-AR", { maximumFractionDigits: d, minimumFractionDigits: d });
const campo =
  "w-full rounded-md border border-[var(--color-border)] bg-[var(--color-canvas)] px-2 py-1 text-[12.5px] mono outline-none focus:border-[var(--color-accent)]";
const REJILLA = <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" vertical={false} />;

/** Costos directos orientativos por hectárea (insumos, labores, cosecha y comercialización), USD. */
const COSTO_HA: Record<string, number> = { Soja: 430, Maíz: 760, Trigo: 460, Girasol: 440 };
const granoBase = (c: string) => ["Soja", "Maíz", "Trigo", "Girasol"].find((g) => c.startsWith(g)) ?? c;

function Numero({ etiqueta, valor, onChange, paso = 1, nota }: { etiqueta: string; valor: number; onChange: (v: number) => void; paso?: number; nota?: string }) {
  return (
    <label className="block text-[12px]">
      {etiqueta}
      <input type="number" step={paso} value={Number.isFinite(valor) ? valor : 0} onChange={(e) => onChange(+e.target.value)} className={campo} />
      {nota && <span className="text-[10.5px] text-[var(--color-ink-faint)]">{nota}</span>}
    </label>
  );
}

function Indicador({ titulo, valor, nota, alerta }: { titulo: string; valor: string; nota?: string; alerta?: boolean }) {
  return (
    <div className={`rounded-lg border bg-[var(--color-surface)] px-3 py-2.5 ${alerta ? "border-[var(--color-danger)]" : "border-[var(--color-border)]"}`}>
      <p className="text-[11px] uppercase tracking-wide text-[var(--color-ink-faint)]">{titulo}</p>
      <p className={`mono mt-1 text-[18px] font-semibold leading-tight ${alerta ? "text-[var(--color-danger)]" : ""}`}>{valor}</p>
      {nota && <p className="text-[11px] text-[var(--color-ink-muted)]">{nota}</p>}
    </div>
  );
}

/** Puntaje grande con barra de bandas (Revisar · Con condiciones · Apto). */
export function TarjetaPuntaje({ r }: { r: Resultado }) {
  const p = puntaje(datosDeResultado(r));
  if (p.total == null || !p.dictamen) return null;
  return (
    <div className="grid gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 md:grid-cols-[220px_1fr]">
      <div>
        <p className="text-[11px] uppercase tracking-wide text-[var(--color-ink-faint)]">Puntaje de riesgo del lote</p>
        <p className="mono mt-1 text-[40px] font-semibold leading-none">
          {p.total}
          <span className="text-[15px] font-normal text-[var(--color-ink-muted)]"> / 100</span>
        </p>
        <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-medium" style={{ borderColor: COLOR_DICTAMEN[p.dictamen], color: COLOR_DICTAMEN[p.dictamen] }}>
          <span className="h-2 w-2 rounded-full" style={{ background: COLOR_DICTAMEN[p.dictamen] }} />
          {p.dictamen}
        </p>
        <div className="relative mt-3 h-2 rounded-full" style={{ background: "linear-gradient(to right, var(--color-danger) 0 50%, var(--color-warning) 50% 70%, var(--color-positive) 70% 100%)", opacity: 0.85 }}>
          <span className="absolute -top-1 h-4 w-1 rounded bg-[var(--color-ink)]" style={{ left: `calc(${p.total}% - 2px)` }} />
        </div>
        <div className="mono mt-0.5 flex justify-between text-[10px] text-[var(--color-ink-faint)]">
          <span>0</span>
          <span>50</span>
          <span>70</span>
          <span>100</span>
        </div>
      </div>
      <ul className="space-y-1.5">
        {p.factores.map((f) => (
          <li key={f.clave} className="grid grid-cols-[150px_1fr_70px] items-center gap-2 text-[12px]">
            <span>
              {f.nombre}
              <span className="block text-[10.5px] text-[var(--color-ink-faint)]">{f.nota}</span>
            </span>
            <span className="h-2 rounded-full bg-[var(--color-surface-muted)]">
              <span className="block h-2 rounded-full" style={{ width: `${(f.valor ?? 0) * 100}%`, background: SERIE[0], opacity: f.valor == null ? 0 : 1 }} />
            </span>
            <span className="mono text-right text-[11.5px] text-[var(--color-ink-muted)]">
              {f.valor == null ? "—" : `${n(f.valor * f.peso, 0)} / ${f.peso}`}
            </span>
          </li>
        ))}
        {!p.completo && <li className="text-[11px] text-[var(--color-ink-faint)]">Faltan factores: su peso se repartió entre los demás.</li>}
      </ul>
    </div>
  );
}

export function Credito({ r, ha, precios }: { r: Resultado; ha: number; precios: Record<string, PrecioCosecha> }) {
  const sim = r.rinde?.simulado ?? {};
  const cultivos = Object.keys(sim);
  const principal = [...cultivos].sort((a, b) => (sim[b].correlacion_depto ?? -1) - (sim[a].correlacion_depto ?? -1))[0];
  const [cultivo, setCultivo] = useState(principal ?? "");
  const base = granoBase(cultivo);
  const [superficie, setSuperficie] = useState(Math.round(ha));
  const [precioManual, setPrecioManual] = useState<Record<string, number>>({});
  const [costoManual, setCostoManual] = useState<Record<string, number>>({});
  const precio = precioManual[base] ?? precios[base]?.precio ?? 300;
  const costo = costoManual[base] ?? COSTO_HA[base] ?? 450;
  const [alquiler, setAlquiler] = useState(0);
  const s = sim[cultivo];
  const ingresoP50 = s ? (s.p50_kg / 1000) * precio * superficie : 0;
  const [montoManual, setMontoManual] = useState<number | null>(null);
  const monto = montoManual ?? Math.round((ingresoP50 * 0.3) / 1000) * 1000;
  const [tasa, setTasa] = useState(8);
  const [plazo, setPlazo] = useState(12);

  if (!s) return <p className="text-[12px] text-[var(--color-ink-muted)]">Sin rindes simulados: no se puede estimar la capacidad de repago.</p>;

  const deuda = monto * (1 + (tasa / 100) * (plazo / 12));
  const margen = (kg: number, pr = precio) => (kg / 1000) * pr * superficie - (costo + alquiler) * superficie;
  const serie = s.serie.map((x) => ({ anio: x.anio, margen: Math.round(margen(x.simulado_kg)), cubre: margen(x.simulado_kg) >= deuda }));
  const sinCubrir = serie.filter((x) => !x.cubre).length;
  const pctSinCubrir = (sinCubrir / serie.length) * 100;
  const cobP50 = margen(s.p50_kg) / deuda;
  const cobP10 = margen(s.p10_kg) / deuda;
  const montoMax = Math.max(0, margen(s.p10_kg) / 1.25 / (1 + (tasa / 100) * (plazo / 12)));
  const equilibrio = (costo + alquiler) / (s.p50_kg / 1000);
  // Cobertura según el precio, de −40 % a +40 % del supuesto.
  const sens = Array.from({ length: 33 }, (_, i) => {
    const pr = precio * (0.6 + (i * 0.8) / 32);
    return { precio: Math.round(pr), p50: +(margen(s.p50_kg, pr) / deuda).toFixed(2), p10: +(margen(s.p10_kg, pr) / deuda).toFixed(2) };
  });
  const precioCritico = (deuda / superficie + costo + alquiler) / (s.p10_kg / 1000);

  return (
    <div className="space-y-4">
      <TarjetaPuntaje r={r} />

      <section className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-ink-muted)]">Capacidad de repago</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="block text-[12px]">
            Cultivo
            <select value={cultivo} onChange={(e) => setCultivo(e.target.value)} className={campo}>
              {cultivos.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <span className="text-[10.5px] text-[var(--color-ink-faint)]">P50 {n(s.p50_kg)} kg/ha</span>
          </label>
          <Numero etiqueta="Superficie (ha)" valor={superficie} onChange={setSuperficie} />
          <Numero
            etiqueta="Precio (USD/t)"
            valor={precio}
            onChange={(v) => setPrecioManual((m) => ({ ...m, [base]: v }))}
            nota={precios[base] ? `${precios[base].fuente}` : "sin cotización: cargalo"}
          />
          <Numero etiqueta="Costo directo (USD/ha)" valor={costo} onChange={(v) => setCostoManual((m) => ({ ...m, [base]: v }))} paso={10} nota="orientativo, editable" />
          <Numero etiqueta="Alquiler (USD/ha)" valor={alquiler} onChange={setAlquiler} paso={10} nota="0 si el campo es propio" />
          <Numero etiqueta="Monto del crédito (USD)" valor={monto} onChange={setMontoManual} paso={1000} nota="por defecto, 30 % del ingreso P50" />
          <Numero etiqueta="Tasa (% anual USD)" valor={tasa} onChange={setTasa} paso={0.5} />
          <Numero etiqueta="Plazo (meses)" valor={plazo} onChange={setPlazo} />
        </div>

        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          <Indicador titulo="Margen en año medio" valor={`USD ${n(margen(s.p50_kg))}`} nota={`${n(margen(s.p50_kg) / superficie)} USD/ha`} />
          <Indicador titulo="Cobertura año medio" valor={`${n(cobP50, 2)} ×`} nota="margen / deuda con intereses" alerta={cobP50 < 1.25} />
          <Indicador titulo="Cobertura año malo (P10)" valor={`${n(cobP10, 2)} ×`} nota={cobP10 < 1 ? "no alcanza a pagar" : "alcanza"} alerta={cobP10 < 1} />
          <Indicador titulo="Campañas que no cubren" valor={`${sinCubrir} de ${serie.length}`} nota={`${n(pctSinCubrir)} % de probabilidad histórica`} alerta={pctSinCubrir > 20} />
          <Indicador titulo="Monto máximo sugerido" valor={`USD ${n(Math.floor(montoMax / 1000) * 1000)}`} nota="cobertura 1,25 × en un año malo" />
        </div>
        <p className="text-[12px] text-[var(--color-ink-muted)]">
          Rinde de indiferencia: <b className="mono">{n(((costo + alquiler) / precio) * 1000)} kg/ha</b> · precio de indiferencia en año medio:{" "}
          <b className="mono">USD {n(equilibrio, 1)}/t</b> · con un precio menor a <b className="mono">USD {n(precioCritico, 1)}/t</b>, un año malo no
          alcanza para pagar el crédito.
        </p>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Marco titulo={`Margen de ${cultivo.toLowerCase()} en cada campaña simulada (USD)`} subtitulo={`línea: deuda con intereses, USD ${n(deuda)}; en rojo, las campañas que no la cubren`} alto={240}>
          <BarChart data={serie} margin={{ left: 8, right: 8, top: 8 }}>
            {REJILLA}
            <XAxis dataKey="anio" tick={EJE} interval={3} />
            <YAxis tick={EJE} tickFormatter={(v) => `${n(v / 1000)} k`} />
            <Tooltip {...AYUDA} formatter={(v) => [`USD ${n(Number(v))}`, "Margen"]} />
            <ReferenceLine y={deuda} stroke="var(--color-ink)" strokeDasharray="5 3" />
            <ReferenceLine y={0} stroke="var(--color-ink-faint)" />
            <Bar dataKey="margen" radius={[3, 3, 0, 0]} isAnimationActive={false}>
              {serie.map((x) => (
                <Cell key={x.anio} fill={x.cubre ? SERIE[0] : "var(--color-danger)"} />
              ))}
            </Bar>
          </BarChart>
        </Marco>
        <Marco titulo="Cobertura de la deuda según el precio (veces)" subtitulo="debajo de 1 no alcanza para pagar; el punto de inflexión es donde cada línea cruza el 1" alto={240}>
          <LineChart data={sens} margin={{ left: -10, right: 12, top: 8 }}>
            {REJILLA}
            <XAxis dataKey="precio" type="number" tick={EJE} domain={["dataMin", "dataMax"]} unit=" USD" />
            <YAxis tick={EJE} />
            <Tooltip {...AYUDA} labelFormatter={(p) => `USD ${p}/t`} formatter={(v, k) => [`${n(Number(v), 2)} ×`, String(k)]} />
            <Legend wrapperStyle={{ fontSize: 11 }} iconSize={9} />
            <ReferenceLine y={1} stroke="var(--color-danger)" strokeDasharray="5 3" />
            <ReferenceLine x={Math.round(precio)} stroke="var(--color-ink-muted)" strokeDasharray="4 3" label={{ value: "precio actual", fontSize: 10, fill: "var(--color-ink-muted)", position: "top" }} />
            <Line dataKey="p50" name="Año medio (P50)" stroke={SERIE[0]} strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line dataKey="p10" name="Año malo (P10)" stroke={SERIE[1]} strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </Marco>
      </div>
      <p className="text-[11.5px] leading-relaxed text-[var(--color-ink-faint)]">
        Usa los rindes simulados de cada campaña desde {s.desde} (AquaCrop ajustado al departamento y al lote) y el precio de la próxima
        cosecha en A3. Los costos son orientativos: conviene cargar los del productor. No incluye retenciones ni impuestos sobre el margen,
        ni otros ingresos o deudas del titular.
      </p>
    </div>
  );
}
