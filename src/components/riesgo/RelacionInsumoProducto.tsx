"use client";

import { useSyncExternalStore, useState } from "react";
import { Pencil, RotateCcw } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, Tooltip, XAxis, YAxis } from "recharts";
import type { FilaChicago, FilaDolar, Futuros, Glifosato, Pizarra, PrecioMensual } from "@/lib/riesgo/mercado";
import { AYUDA, EJE, Marco } from "./GraficosRiesgo";
import { SERIE } from "@/lib/riesgo/escalas";

/**
 * Relación insumo / producto: cuánto grano hay que entregar para comprar un insumo.
 * Relación = precio del insumo ÷ precio del grano, en la misma moneda y con la base física
 * declarada. Siempre se lee igual: más alto = el insumo está más caro medido en grano.
 */

const GRANOS = ["Soja", "Maíz", "Trigo"] as const;
type Grano = (typeof GRANOS)[number];
type Manual = { map?: number; urea?: number; glifosato?: number; gasoil?: number };

const CLAVE = "rl-precios-insumos";
const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const fecha = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");
const mesLargo = (m: string) => `${MES[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
/** Coma decimal; dos decimales bajo 100, ninguno desde 100. */
const rel = (x: number | null) =>
  x == null || !Number.isFinite(x) ? "—" : x.toLocaleString("es-AR", { maximumFractionDigits: x < 100 ? 2 : 0, minimumFractionDigits: x < 100 ? 2 : 0 });
const n = (x: number | null | undefined, d = 0) =>
  x == null || !Number.isFinite(x) ? "—" : x.toLocaleString("es-AR", { maximumFractionDigits: d, minimumFractionDigits: d });
const campo =
  "w-full rounded-md border border-[var(--color-border)] bg-[var(--color-canvas)] px-2 py-1 text-[12.5px] mono outline-none focus:border-[var(--color-accent)]";

// Precios cargados a mano (fertilizantes sobre todo): quedan en el navegador.
const avisar = () => window.dispatchEvent(new Event(CLAVE));
const suscribir = (f: () => void) => {
  window.addEventListener(CLAVE, f);
  window.addEventListener("storage", f);
  return () => {
    window.removeEventListener(CLAVE, f);
    window.removeEventListener("storage", f);
  };
};

export function RelacionInsumoProducto({
  futuros,
  pizarra,
  chicago,
  dolarOficial,
  historiaDolar,
  gasoil,
  glifosato,
  hoy,
}: {
  futuros: Futuros;
  pizarra: Pizarra;
  chicago: FilaChicago[];
  dolarOficial: { venta: number; fecha: string } | null;
  historiaDolar: FilaDolar[];
  gasoil: PrecioMensual[];
  glifosato: Glifosato;
  hoy: string; // aaaa-mm-dd, hora argentina
}) {
  const guardado = useSyncExternalStore(suscribir, () => localStorage.getItem(CLAVE), () => null);
  const manual: Manual = guardado ? JSON.parse(guardado) : {};
  const fijar = (k: keyof Manual, v: number | undefined) => {
    const nuevo = { ...manual, [k]: v };
    if (v == null || !Number.isFinite(v) || v <= 0) delete nuevo[k];
    localStorage.setItem(CLAVE, JSON.stringify(nuevo));
    avisar();
  };
  const [editando, setEditando] = useState(false);
  const [base, setBase] = useState<"rosario" | "chicago">("rosario");

  // Granos
  const ultimoCbot = [...chicago].reverse().find((f) => f.Soja && f.Maíz && f.Trigo);
  const grano = (g: Grano): { precio: number | null; fuente: string } => {
    if (base === "chicago") return { precio: ultimoCbot?.[g] ?? null, fuente: `CBOT, ${fecha(ultimoCbot?.fecha)}` };
    const disp = futuros.granos[g]?.find((p) => p.meses === 0);
    if (disp) return { precio: disp.precio, fuente: `A3 disponible Rosario, ${fecha(futuros.fecha)}` };
    const piz = pizarra.precios.find((p) => p.grano === g)?.dolares;
    return { precio: piz ?? null, fuente: `pizarra Rosario, ${pizarra.fecha ?? "—"}` };
  };

  // Insumos
  const ultGasoil = gasoil.at(-1) ?? null;
  const gasoilArs = manual.gasoil ?? ultGasoil?.valor ?? null;
  const gasoilUsd = gasoilArs && dolarOficial ? gasoilArs / dolarOficial.venta : null;
  const glifo = manual.glifosato ?? glifosato.mediana;
  const insumos = [
    { clave: "map" as const, nombre: "MAP", precio: manual.map ?? null, base: "t de grano por t de MAP", corta: "t grano / t", tipo: "fert" },
    { clave: "urea" as const, nombre: "Urea", precio: manual.urea ?? null, base: "t de grano por t de urea", corta: "t grano / t", tipo: "fert" },
    { clave: "glifosato" as const, nombre: "Glifosato", precio: glifo, base: "kg de grano por litro", corta: "kg grano / L", tipo: "litro" },
    { clave: "gasoil" as const, nombre: "Gasoil", precio: gasoilUsd, base: "kg de grano por litro", corta: "kg grano / L", tipo: "litro" },
  ];
  const relacion = (precioInsumo: number | null, tipo: string, precioGrano: number | null) =>
    precioInsumo == null || !precioGrano ? null : tipo === "fert" ? precioInsumo / precioGrano : precioInsumo / (precioGrano / 1000);


  // Historia: gasoil medido en grano, mes a mes (Chicago, que tiene serie diaria del último año).
  const promedioMes = <T extends { fecha: string }>(filas: T[], valor: (f: T) => number | undefined) => {
    const m = new Map<string, { s: number; n: number }>();
    for (const f of filas) {
      const v = valor(f);
      if (v == null) continue;
      const k = f.fecha.slice(0, 7);
      const a = m.get(k) ?? { s: 0, n: 0 };
      a.s += v;
      a.n++;
      m.set(k, a);
    }
    return new Map([...m].map(([k, a]) => [k, a.s / a.n]));
  };
  const oficialMes = promedioMes(historiaDolar, (f) => f.oficial);
  const cbotMes = Object.fromEntries(GRANOS.map((g) => [g, promedioMes(chicago, (f) => f[g])])) as Record<Grano, Map<string, number>>;
  const historia = gasoil
    .filter((x) => oficialMes.has(x.mes) && cbotMes.Soja.has(x.mes))
    .slice(-13)
    .map((x) => {
      const usdL = x.valor / oficialMes.get(x.mes)!;
      const fila: Record<string, string | number> = { mes: x.mes };
      for (const g of GRANOS) {
        const p = cbotMes[g].get(x.mes);
        if (p) fila[g] = +(usdL / (p / 1000)).toFixed(2);
      }
      return fila;
    });

  const lineaPrecios = [
    ...GRANOS.map((g) => {
      const x = grano(g);
      return `${g} USD ${n(x.precio, 1)}/t (${x.fuente})`;
    }),
    manual.map ? `MAP USD ${n(manual.map)}/t (cargado a mano)` : null,
    manual.urea ? `Urea USD ${n(manual.urea)}/t (cargado a mano)` : null,
    glifo != null
      ? `Glifosato USD ${n(glifo, 2)}/L (${manual.glifosato ? "cargado a mano" : `mediana de ${glifosato.productos.length} bidones en Camposimple, ${fecha(hoy)}`})`
      : null,
    gasoilArs != null
      ? `Gasoil $ ${n(gasoilArs)}/L (${manual.gasoil ? "cargado a mano" : `YPF CABA, surtidores.com.ar, ${mesLargo(ultGasoil!.mes)}`})`
      : null,
    gasoilArs != null && dolarOficial ? `TC $ ${n(dolarOficial.venta, 2)}/USD (oficial, ${fecha(dolarOficial.fecha)})` : null,
  ].filter(Boolean);

  return (
    <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] px-4 py-2.5">
        <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-ink-muted)]">
          Relación insumo / producto <span className="font-normal normal-case tracking-normal text-[var(--color-ink-faint)]">al {fecha(hoy)}</span>
        </h2>
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <div className="flex overflow-hidden rounded-md border border-[var(--color-border)]">
            {(["rosario", "chicago"] as const).map((b) => (
              <button
                key={b}
                onClick={() => setBase(b)}
                className={`px-2.5 py-1 ${base === b ? "bg-[var(--color-accent)] text-white" : "hover:bg-[var(--color-surface-muted)]"}`}
              >
                {b === "rosario" ? "Grano en Rosario" : "Grano en Chicago"}
              </button>
            ))}
          </div>
          {Object.keys(manual).length > 0 && (
            <button
              onClick={() => {
                localStorage.removeItem(CLAVE);
                avisar();
              }}
              className="flex items-center gap-1 rounded-md border border-[var(--color-border)] px-2 py-1 hover:bg-[var(--color-surface-muted)]"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Volver a datos publicados
            </button>
          )}
          <button
            onClick={() => setEditando((e) => !e)}
            className={`flex items-center gap-1 rounded-md px-2 py-1 ${editando ? "bg-[var(--color-accent)] text-white" : "border border-[var(--color-border)] hover:bg-[var(--color-surface-muted)]"}`}
          >
            <Pencil className="h-3.5 w-3.5" /> {editando ? "Listo" : "Editar precios"}
          </button>
        </div>
      </header>

      <div className="space-y-3 p-4">
        {editando && (
          <div className="grid grid-cols-2 gap-3 rounded-md bg-[var(--color-surface-muted)] p-3 sm:grid-cols-4">
            {[
              { k: "map" as const, etiqueta: "MAP (USD/t)", valor: manual.map, nota: "fosfato monoamónico 11-52-0" },
              { k: "urea" as const, etiqueta: "Urea (USD/t)", valor: manual.urea, nota: "por ejemplo, el de IF Fertilizantes" },
              { k: "glifosato" as const, etiqueta: "Glifosato (USD/L)", valor: manual.glifosato ?? glifosato.mediana ?? undefined, nota: "vacío = Camposimple" },
              { k: "gasoil" as const, etiqueta: "Gasoil ($/L)", valor: manual.gasoil ?? ultGasoil?.valor, nota: "vacío = YPF CABA" },
            ].map((c) => (
              <label key={c.k} className="block text-[12px]">
                {c.etiqueta}
                <input
                  type="number"
                  step="any"
                  defaultValue={c.valor ?? ""}
                  onBlur={(e) => fijar(c.k, e.target.value === "" ? undefined : +e.target.value)}
                  className={campo}
                />
                <span className="text-[10.5px] text-[var(--color-ink-faint)]">{c.nota}</span>
              </label>
            ))}
            <p className="col-span-full text-[11px] text-[var(--color-ink-muted)]">
              Los precios que cargues quedan guardados en este navegador. MAP y urea no tienen una fuente pública que se pueda leer
              automáticamente.
            </p>
          </div>
        )}

        <div className="overflow-auto">
          <table className="w-full text-[12.5px]">
            <thead className="text-left text-[10.5px] uppercase tracking-wide text-[var(--color-ink-faint)]">
              <tr>
                <th className="py-1 pr-4 font-medium">Relación</th>
                <th className="py-1 pr-4 font-medium">Par</th>
                <th className="py-1 pr-4 font-medium">Base</th>
                <th className="py-1 text-right font-medium">Precio del insumo</th>
              </tr>
            </thead>
            <tbody>
              {insumos.flatMap((ins, i) =>
                GRANOS.map((g, j) => {
                  const v = relacion(ins.precio, ins.tipo, grano(g).precio);
                  return (
                    <tr key={`${ins.clave}${g}`} className={`border-t border-[var(--color-border)] ${j === 0 && i > 0 ? "border-t-2" : ""}`}>
                      <td className="mono py-1.5 pr-4 text-[18px] font-semibold text-[var(--color-accent)]">
                        {v == null ? (
                          ins.clave === "map" || ins.clave === "urea" ? (
                            <button onClick={() => setEditando(true)} className="text-[12px] font-normal text-[var(--color-ink-faint)] hover:text-[var(--color-accent)]">
                              cargar precio
                            </button>
                          ) : (
                            "—"
                          )
                        ) : (
                          rel(v)
                        )}
                      </td>
                      <td className="py-1.5 pr-4">
                        {ins.nombre} / {g}
                      </td>
                      <td className="py-1.5 pr-4 text-[11.5px] text-[var(--color-ink-muted)]">{ins.corta}</td>
                      <td className="mono py-1.5 text-right text-[11.5px] text-[var(--color-ink-muted)]">
                        {j === 0 && ins.precio != null ? (ins.tipo === "fert" ? `USD ${n(ins.precio)}/t` : `USD ${n(ins.precio, 2)}/L`) : ""}
                      </td>
                    </tr>
                  );
                }),
              )}
            </tbody>
          </table>
        </div>

        <p className="text-[11px] leading-relaxed text-[var(--color-ink-faint)]">
          Relación = precio del insumo ÷ precio del grano, en dólares. Fertilizantes: toneladas de grano por tonelada; glifosato y gasoil:
          kilos de grano por litro. Más alto = el insumo está más caro medido en grano. Con el grano en Chicago la relación da más baja que
          la que enfrenta el productor, porque no descuenta retenciones ni fletes.
          <br />
          Precios: {lineaPrecios.join(" · ")}
        </p>

        {historia.length > 2 && (
          <Marco
            titulo="Gasoil medido en grano, mes a mes (kg de grano por litro)"
            subtitulo="gasoil YPF CABA al dólar oficial del mes, contra Chicago; más alto = más caro"
            alto={220}
          >
            <LineChart data={historia} margin={{ left: -14, right: 10, top: 8 }}>
              <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="mes" tick={EJE} tickFormatter={(m) => `${MES[+String(m).slice(5, 7) - 1]} ${String(m).slice(2, 4)}`} />
              <YAxis tick={EJE} />
              <Tooltip {...AYUDA} labelFormatter={(m) => mesLargo(String(m))} formatter={(v, k) => [`${rel(Number(v))} kg/L`, String(k)]} />
              <Legend wrapperStyle={{ fontSize: 11 }} iconSize={9} />
              {GRANOS.map((g, i) => (
                <Line key={g} dataKey={g} stroke={SERIE[i]} strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
              ))}
            </LineChart>
          </Marco>
        )}
      </div>
    </section>
  );
}
