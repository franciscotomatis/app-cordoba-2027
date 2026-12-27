"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Bar, CartesianGrid, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  FASES, campaniaTexto, faseDe, num, pct, traer,
  type CapaDeptos, type Indice, type RindesCultivo, type SerieDepto,
} from "@/lib/rindes/datos";
import { exportarExcel } from "@/lib/exportar";
import { Campo, OPCIONES_FASE, Opciones, claseCampo, type FiltroFase } from "./controles";

const MapaDeptos = dynamic(() => import("./MapaDeptos"), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-[13px] text-[var(--color-ink-faint)]">Cargando mapa...</div>,
});

export type Medida = "rinde" | "desvio";
export type FilaDepto = {
  id: string;
  nombre: string;
  provincia: string;
  campanias: number;
  rinde: number;
  desvio: number | null; // % frente a lo esperable
  mejor: number;
  peor: number;
  ha: number; // sembradas, promedio de las campañas elegidas
};
const MIN_HA = 1000;
const FILAS_VISTA = 60;

/** Promedio de las campañas elegidas de un departamento. */
function resumir(d: SerieDepto, ks: number[]) {
  let n = 0, suma = 0, nd = 0, desvio = 0, ha = 0, nh = 0;
  let mejor = -Infinity, peor = Infinity;
  for (const k of ks) {
    const r = d.r[k];
    if (d.s[k] != null) { ha += d.s[k]!; nh++; }
    if (r == null) continue;
    n++;
    suma += r;
    mejor = Math.max(mejor, r);
    peor = Math.min(peor, r);
    const e = d.e[k];
    if (e) { desvio += r / e - 1; nd++; }
  }
  return n ? { campanias: n, rinde: suma / n, desvio: nd ? (100 * desvio) / nd : null, mejor, peor, ha: nh ? ha / nh : 0 } : null;
}

/** Desvío del conjunto: cada departamento y campaña pesa por lo sembrado (lo cosechado achicaría el peso de los años malos). */
function desvioConjunto(ds: SerieDepto[], ks: number[]) {
  let a = 0, b = 0;
  for (const d of ds) for (const k of ks) {
    const r = d.r[k], e = d.e[k], c = d.s[k];
    if (r != null && e && c) { a += c * (r / e - 1); b += c; }
  }
  return b ? (100 * a) / b : null;
}

type Orden = { clave: keyof FilaDepto; asc: boolean };
const COLUMNAS: { clave: keyof FilaDepto; titulo: string; num?: boolean }[] = [
  { clave: "nombre", titulo: "Departamento" },
  { clave: "provincia", titulo: "Provincia" },
  { clave: "rinde", titulo: "Rinde (kg/ha)", num: true },
  { clave: "desvio", titulo: "Frente a lo esperable", num: true },
  { clave: "peor", titulo: "Peor", num: true },
  { clave: "mejor", titulo: "Mejor", num: true },
  { clave: "ha", titulo: "Sembradas (ha)", num: true },
  { clave: "campanias", titulo: "Campañas", num: true },
];

export function Historico({ indice, capa }: { indice: Indice; capa: CapaDeptos }) {
  const [cultivo, setCultivo] = useState("soja-total");
  const [fase, setFase] = useState<FiltroFase>("todas");
  const [desde, setDesde] = useState(1990);
  const [hasta, setHasta] = useState(indice.hasta);
  const [provincia, setProvincia] = useState("");
  const [medida, setMedida] = useState<Medida>("rinde");
  const [chicos, setChicos] = useState(false);
  const [orden, setOrden] = useState<Orden>({ clave: "ha", asc: false });
  const [elegido, setElegido] = useState<string | null>(null);
  const [todas, setTodas] = useState(false);
  const [datos, setDatos] = useState<{ cultivo: string; r: RindesCultivo } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const info = indice.cultivos.find((c) => c.clave === cultivo)!;

  useEffect(() => {
    let vivo = true;
    traer<RindesCultivo>(`/datos/rindes/${cultivo}.json`)
      .then((r) => { if (vivo) { setDatos({ cultivo, r }); setError(null); } })
      .catch((e: Error) => vivo && setError(e.message));
    return () => { vivo = false; };
  }, [cultivo]);

  const cambiarCultivo = (c: string) => {
    const i = indice.cultivos.find((x) => x.clave === c)!;
    setCultivo(c);
    // Si el período elegido no toca los datos del cultivo, se abre a todo lo que hay
    if (desde > i.hasta || hasta < i.desde) { setDesde(i.desde); setHasta(i.hasta); }
  };

  const enRango = useMemo(() => {
    const ks: number[] = [];
    for (let a = desde; a <= hasta; a++) ks.push(a - indice.desde);
    return ks;
  }, [desde, hasta, indice.desde]);
  const elegidas = useMemo(
    () => enRango.filter((k) => fase === "todas" || indice.enso[k + indice.desde]?.fase === fase),
    [enRango, fase, indice],
  );

  const deptos = useMemo(() => new Map(capa.features.map((f) => [f.properties.id, f.properties])), [capa]);
  const provincias = useMemo(() => [...new Set([...deptos.values()].map((d) => d.provincia))].sort((a, b) => a.localeCompare(b, "es")), [deptos]);

  const filas = useMemo(() => {
    if (!datos) return [];
    const r: FilaDepto[] = [];
    for (const [id, d] of Object.entries(datos.r.deptos)) {
      const p = deptos.get(id);
      if (!p || (provincia && p.provincia !== provincia)) continue;
      const s = resumir(d, elegidas);
      if (s && (chicos || s.ha >= MIN_HA)) r.push({ ...p, ...s });
    }
    return r;
  }, [datos, deptos, provincia, elegidas, chicos]);

  const ordenadas = useMemo(() => {
    const s = orden.asc ? 1 : -1;
    return [...filas].sort((a, b) => {
      const x = a[orden.clave], y = b[orden.clave];
      if (x == null) return 1;
      if (y == null) return -1;
      return s * (typeof x === "string" ? x.localeCompare(y as string, "es") : x - (y as number));
    });
  }, [filas, orden]);

  // Efecto de cada fase en el conjunto de departamentos a la vista
  const porFase = useMemo(() => {
    if (!datos) return [];
    const ds = filas.map((f) => datos.r.deptos[f.id]);
    return FASES.map((f) => {
      const ks = enRango.filter((k) => indice.enso[k + indice.desde]?.fase === f.clave && ds.some((d) => d.r[k] != null));
      return { ...f, campanias: ks.length, desvio: desvioConjunto(ds, ks) };
    });
  }, [datos, filas, enRango, indice]);

  const anios = [];
  for (let a = info.hasta; a >= info.desde; a--) anios.push(a);
  const lugar = provincia || "el país";
  const actual = indice.enso[Math.max(...Object.keys(indice.enso).map(Number))];
  const campActual = Math.max(...Object.keys(indice.enso).map(Number));
  const nombreArchivo = `rindes-${cultivo}-${fase}-${desde}-${hasta}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Campo etiqueta="Cultivo">
          <select className={claseCampo} value={cultivo} onChange={(e) => cambiarCultivo(e.target.value)}>
            <optgroup label="Con datos recientes">
              {indice.cultivos.filter((c) => c.hasta >= indice.hasta - 2).map((c) => <option key={c.clave} value={c.clave}>{c.nombre}</option>)}
            </optgroup>
            <optgroup label="Sin datos recientes">
              {indice.cultivos.filter((c) => c.hasta < indice.hasta - 2).map((c) => <option key={c.clave} value={c.clave}>{`${c.nombre} (hasta ${c.hasta})`}</option>)}
            </optgroup>
          </select>
        </Campo>
        <Opciones etiqueta="Años" valor={fase} opciones={OPCIONES_FASE} cambiar={setFase} />
        <Campo etiqueta="Desde">
          <select className={claseCampo} value={Math.max(desde, info.desde)} onChange={(e) => { const a = +e.target.value; setDesde(a); if (a > hasta) setHasta(a); }}>
            {anios.map((a) => <option key={a} value={a}>{campaniaTexto(a)}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Hasta">
          <select className={claseCampo} value={Math.min(hasta, info.hasta)} onChange={(e) => { const a = +e.target.value; setHasta(a); if (a < desde) setDesde(a); }}>
            {anios.map((a) => <option key={a} value={a}>{campaniaTexto(a)}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Provincia">
          <select className={claseCampo} value={provincia} onChange={(e) => { setProvincia(e.target.value); setElegido(null); }}>
            <option value="">Todas</option>
            {provincias.map((p) => <option key={p}>{p}</option>)}
          </select>
        </Campo>
        <Opciones
          etiqueta="Mostrar"
          valor={medida}
          opciones={[{ clave: "rinde", etiqueta: "Rinde" }, { clave: "desvio", etiqueta: "Frente a lo esperable" }]}
          cambiar={setMedida}
        />
        <label className="flex h-8 items-center gap-1.5 text-[12.5px] text-[var(--color-ink-muted)]">
          <input type="checkbox" checked={chicos} onChange={(e) => setChicos(e.target.checked)} />
          Incluir departamentos con menos de {num(MIN_HA)} ha
        </label>
      </div>

      {error && <p className="text-[13px] text-[var(--color-danger)]">{error}</p>}

      <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
        <h2 className="text-[13px] font-medium">
          {info.nombre} en {lugar}: cuánto se apartó de lo esperable según el año
        </h2>
        <div className="mt-2 flex flex-wrap gap-x-8 gap-y-2">
          {porFase.map((f) => (
            <div key={f.clave}>
              <p className="flex items-center gap-1.5 text-[11.5px] text-[var(--color-ink-muted)]">
                <span className="h-2 w-2 rounded-full" style={{ background: f.color }} />
                {f.etiqueta} · {f.campanias} {f.campanias === 1 ? "campaña" : "campañas"}
              </p>
              <p className="text-[20px] font-semibold">{pct(f.desvio, 1)}</p>
            </div>
          ))}
          {actual && (
            <p className="max-w-md self-center text-[12px] text-[var(--color-ink-muted)]">
              La campaña {campaniaTexto(campActual)} viene {actual.fase === "neutro" ? "neutra" : `con ${faseDe(actual.fase).etiqueta}`} (índice ONI {num(actual.oni, 1)} °C, último trimestre publicado).
            </p>
          )}
        </div>
      </section>

      <div className={`grid gap-4 lg:grid-cols-2 ${datos?.cultivo !== cultivo ? "opacity-60" : ""}`}>
        <div className="h-[560px] overflow-hidden rounded-lg border border-[var(--color-border)]">
          <MapaDeptos capa={capa} filas={filas} medida={medida} elegido={elegido} elegir={setElegido} provincia={provincia} />
        </div>
        <div className="flex h-[560px] flex-col rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-[12px] text-[var(--color-ink-muted)]">
              {filas.length} departamentos · {elegidas.length} {elegidas.length === 1 ? "campaña" : "campañas"}
            </span>
            <button
              className="text-[12px] text-[var(--color-accent)] hover:underline disabled:opacity-40"
              disabled={!filas.length}
              onClick={() =>
                exportarExcel(ordenadas, COLUMNAS.map((c) => ({
                  clave: c.clave, titulo: c.clave === "desvio" ? "Frente a lo esperable (%)" : c.titulo,
                  valor: (f: FilaDepto) => { const v = f[c.clave]; return typeof v === "number" ? Math.round(v * 10) / 10 : v; },
                })), nombreArchivo, info.nombre.slice(0, 30))
              }
            >
              Descargar Excel
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full text-[12.5px]">
              <thead className="sticky top-0 bg-[var(--color-surface-muted)] text-[11.5px] text-[var(--color-ink-muted)]">
                <tr>
                  {COLUMNAS.map((c) => (
                    <th key={c.clave} className={`px-2 py-1.5 font-medium ${c.num ? "text-right" : "text-left"}`}
                      aria-sort={orden.clave === c.clave ? (orden.asc ? "ascending" : "descending") : undefined}>
                      <button onClick={() => setOrden((o) => ({ clave: c.clave, asc: o.clave === c.clave ? !o.asc : !c.num }))}>
                        {c.titulo}{orden.clave === c.clave ? (orden.asc ? " ↑" : " ↓") : ""}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(todas ? ordenadas : ordenadas.slice(0, FILAS_VISTA)).map((f) => (
                  <tr key={f.id} onClick={() => setElegido(f.id)}
                    className={`cursor-pointer border-t border-[var(--color-border)] ${elegido === f.id ? "bg-[var(--color-accent-soft)]" : "hover:bg-[var(--color-surface-muted)]"}`}>
                    <td className="px-2 py-1"><button className="text-left">{f.nombre}</button></td>
                    <td className="px-2 py-1 text-[var(--color-ink-muted)]">{f.provincia}</td>
                    <td className="mono px-2 py-1 text-right">{num(f.rinde)}</td>
                    <td className="mono px-2 py-1 text-right">{pct(f.desvio, 1)}</td>
                    <td className="mono px-2 py-1 text-right">{num(f.peor)}</td>
                    <td className="mono px-2 py-1 text-right">{num(f.mejor)}</td>
                    <td className="mono px-2 py-1 text-right">{num(f.ha)}</td>
                    <td className="mono px-2 py-1 text-right">{f.campanias}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!filas.length && datos && <p className="p-4 text-[13px] text-[var(--color-ink-faint)]">No hay datos con estos filtros.</p>}
            {!todas && ordenadas.length > FILAS_VISTA && (
              <button className="w-full p-2 text-[12px] text-[var(--color-accent)] hover:underline" onClick={() => setTodas(true)}>
                Ver los {ordenadas.length} departamentos
              </button>
            )}
          </div>
        </div>
      </div>

      {elegido && datos?.r.deptos[elegido] && (
        <DetalleDepto
          titulo={`${info.nombre} en ${deptos.get(elegido)?.nombre}, ${deptos.get(elegido)?.provincia}`}
          serie={datos.r.deptos[elegido]}
          indice={indice}
          ks={enRango}
          fase={fase}
        />
      )}
      {!elegido && <p className="text-[12.5px] text-[var(--color-ink-muted)]">Tocá un departamento en el mapa o en la tabla para ver su historia.</p>}

      <p className="text-[11.5px] text-[var(--color-ink-faint)]">
        Rinde sobre hectárea cosechada, Estimaciones Agrícolas de la Secretaría de Agricultura. &quot;Lo esperable&quot; es la tendencia de las
        campañas cercanas del mismo departamento: descuenta la mejora de genética y manejo para poder comparar años lejanos. Año Niño o Niña:
        índice ONI de la NOAA de octubre a diciembre, con umbral de ±0,5 °C.
      </p>
    </div>
  );
}

function DetalleDepto({ titulo, serie, indice, ks, fase }: { titulo: string; serie: SerieDepto; indice: Indice; ks: number[]; fase: FiltroFase }) {
  const datos = ks.map((k) => {
    const a = k + indice.desde;
    const s = serie.s[k], c = serie.c[k];
    return {
      campania: campaniaTexto(a), rinde: serie.r[k], esperable: serie.e[k], fase: indice.enso[a]?.fase,
      ha: s, perdida: s && c != null ? Math.max(0, 100 * (1 - c / s)) : null,
    };
  });
  return (
    <figure className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
      <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[13px] font-medium">{titulo}: rinde por campaña (kg/ha)</span>
        <span className="flex flex-wrap gap-3 text-[11.5px] text-[var(--color-ink-muted)]">
          {FASES.map((f) => (
            <span key={f.clave} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: f.color }} />{f.etiqueta}</span>
          ))}
          <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-[var(--color-ink)]" />Esperable</span>
        </span>
      </figcaption>
      <div className="h-[260px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={datos} margin={{ left: 0, right: 8, top: 5 }}>
            <CartesianGrid stroke="var(--color-border)" vertical={false} />
            <XAxis dataKey="campania" tick={{ fontSize: 11, fill: "var(--color-ink-faint)" }} minTickGap={14} />
            <YAxis tick={{ fontSize: 11, fill: "var(--color-ink-faint)" }} tickFormatter={(v: number) => num(v)} width={48} />
            <Tooltip
              cursor={{ fill: "var(--color-surface-muted)", opacity: 0.6 }}
              content={({ active, payload }) => {
                const d = payload?.[0]?.payload as (typeof datos)[number] | undefined;
                if (!active || !d) return null;
                return (
                  <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-2 text-[12px] shadow-sm">
                    <p className="text-[var(--color-ink-muted)]">{d.campania} · {faseDe(d.fase).etiqueta}</p>
                    <p><b>{num(d.rinde)}</b> kg/ha · esperable {num(d.esperable)}</p>
                    <p><b>{pct(d.rinde && d.esperable ? 100 * (d.rinde / d.esperable - 1) : null, 1)}</b> frente a lo esperable</p>
                    <p>{num(d.ha)} ha sembradas · {num(d.perdida, 1)} % sin cosechar</p>
                  </div>
                );
              }}
            />
            <Bar dataKey="rinde" radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {datos.map((d) => (
                <Cell key={d.campania} fill={faseDe(d.fase).color} fillOpacity={fase === "todas" || d.fase === fase ? 1 : 0.2} />
              ))}
            </Bar>
            <Line dataKey="esperable" stroke="var(--color-ink)" strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
