import type { Cultivo } from "./motor.ts";
import { correlacion, historia, media, percentil, type Clima, type Linea, type Suelo } from "./simulacion.ts";
import type { SerieDepto } from "./datos.ts";
import coefJson from "./coeficientes.json" with { type: "json" };

/** Coeficientes de procesos/rindes/estadistica.py: [base, simulado, ...medidas por etapa]. */
type Coef = { todo: number[]; grupos: number[][]; dudas: number[]; ensayo?: { veces: number; localidades: number } };
const COEF = coefJson as unknown as { grupos: Record<string, number>; medidas: number[]; cultivos: Record<string, Coef> };

type Resultado = { rinde: number; reg: ArrayLike<number> };

export type Ajuste = {
  nivel: number; // rinde esperable hoy en el departamento (kg/ha)
  ref: number; // media simulada con suelo típico en la fecha elegida
  /** Rinde como fracción de lo esperable, según lo simulado. */
  razon: (x: Resultado) => number;
  fecha: number; // cuánto multiplica al rinde la fecha elegida frente a la habitual (1: igual)
  fechaMedida: boolean; // hay ensayos sembrados en esa fecha
  errores: number[]; // real − estimado de cada campaña, como fracción de lo esperable (sin historia: los del cultivo en el país)
  r: number | null; // correlación entre lo estimado y lo real, campaña por campaña
  error: number | null; // error medio (% de lo esperable) en campañas que el ajuste no vio
  errorBase: number | null; // el mismo error si se dijera siempre "lo esperable"
  campanias: number;
  ensayo: { veces: number; localidades: number } | null; // cuánto rinden los ensayos frente al departamento
  serie: { anio: number; real: number | null; simulado: number }[]; // % frente a lo esperable
};

const MIN_CAMPANIAS = 12;

/**
 * Cambio del rinde por día de atraso en la siembra, medido en ensayos (procesos/rindes/efecto_fecha.py): [desde, por día].
 * Reemplaza al efecto medio de la fecha en el motor, que daba al revés en soja y girasol. `rango`: fechas con ensayos.
 * En maíz el efecto medido no se distingue de cero. En sorgo no hay ensayos para medirlo.
 */
type Fechas = { inicio: string; rango: [string, string] | null; tramos: [string, number][] };
const SOJA: Fechas = { inicio: "07-01", rango: ["10-10", "02-01"], tramos: [["11-01", -0.0045], ["12-01", -0.0095]] };
const TRIGO: Fechas = { inicio: "01-01", rango: ["04-21", "08-29"], tramos: [["06-01", -0.0022], ["07-01", -0.0048]] };
const FECHAS: Record<string, Fechas> = {
  "soja-1ra": SOJA, "soja-2da": SOJA, "trigo-total": TRIGO, "cebada-total": TRIGO,
  maiz: { inicio: "07-01", rango: ["08-20", "02-01"], tramos: [] },
  girasol: { inicio: "07-01", rango: ["08-15", "01-07"], tramos: [["10-15", -0.0077]] },
  sorgo: { inicio: "07-01", rango: null, tramos: [] },
};
/** Días desde el inicio del año agrícola. */
function diaDe(f: Fechas, mmdd: string) {
  const n = (Date.parse(`2001-${mmdd === "02-29" ? "02-28" : mmdd}`) - Date.parse(`2001-${f.inicio}`)) / 864e5;
  return n < 0 ? n + 365 : n;
}
function efectoFecha(f: Fechas, mmdd: string) {
  const d = diaDe(f, mmdd);
  return f.tramos.reduce((s, [q, b], i) => {
    const a = diaDe(f, q), z = i + 1 < f.tramos.length ? diaDe(f, f.tramos[i + 1][0]) : Infinity;
    return s + b * Math.max(0, Math.min(d, z) - a);
  }, 0);
}

/** La simulación aporta la variación entre años; el nivel sale de los rindes reales del departamento. */
export function ajustar(c: Cultivo, clima: Clima, suelo: Suelo, total: number, mmdd: string, elegida: string, d: SerieDepto, desde: number): Ajuste | null {
  const coef = COEF.cultivos[c.clave];
  const reales = d.r.filter((x): x is number => x != null);
  if (!reales.length || !coef) return null;
  const nivel = d.e.findLast((x) => x != null) ?? media(reales.slice(-8));
  const h = historia(c, clima, mmdd, suelo, total);
  const normal = (l: Resultado[]) => ({ ref: media(l.map((x) => x.rinde)), regRef: COEF.medidas.map((m) => media(l.map((x) => x.reg[m]))) });
  const habitual = normal(h);
  if (!(habitual.ref > 0)) return null;
  // Con otra fecha, cada clima se compara contra la media simulada en esa fecha, y el efecto del atraso sale de los ensayos
  const otra = elegida === mmdd ? habitual : normal(historia(c, clima, elegida, suelo, total));
  const base = otra.ref > 0.3 * habitual.ref ? otra : habitual;
  const f = FECHAS[c.clave];
  const fecha = Math.exp(efectoFecha(f, elegida) - efectoFecha(f, mmdd));
  const razonCon = (b: number[], x: Resultado, { ref, regRef }: typeof habitual) => {
    let y = b[0] + b[1] * (x.rinde / ref - 1);
    for (let i = 2; i < b.length; i++) y += b[i] * (x.reg[COEF.medidas[i - 2]] - regRef[i - 2]);
    return Math.max(0.05, y);
  };
  // Cada campaña se estima con los coeficientes que se calcularon sin ella
  const serie = h.map((x) => {
    const r = d.r[x.anio - desde], e = d.e[x.anio - desde];
    return { anio: x.anio, est: razonCon(coef.grupos[COEF.grupos[x.anio]] ?? coef.todo, x, habitual), real: r != null && e ? r / e : null };
  });
  const pares = serie.filter((x): x is typeof x & { real: number } => x.real != null);
  const hay = pares.length >= MIN_CAMPANIAS;
  const mr = hay ? media(pares.map((x) => x.real)) : 1;
  return {
    nivel, ref: base.ref, razon: (x) => fecha * razonCon(coef.todo, x, base), fecha,
    fechaMedida: elegida === mmdd || (f.rango != null && diaDe(f, elegida) >= diaDe(f, f.rango[0]) && diaDe(f, elegida) <= diaDe(f, f.rango[1])),
    campanias: pares.length, ensayo: coef.ensayo ?? null,
    errores: hay ? pares.map((x) => x.real - x.est) : coef.dudas,
    r: hay ? correlacion(pares.map((x) => x.est), pares.map((x) => x.real)) : null,
    error: hay ? 100 * media(pares.map((x) => Math.abs(x.real - x.est))) : null,
    errorBase: hay ? 100 * media(pares.map((x) => Math.abs(x.real - mr))) : null,
    serie: serie.map((x) => ({ anio: x.anio, simulado: 100 * (x.est - 1), real: x.real == null ? null : 100 * (x.real - 1) })),
  };
}

/** Percentiles del rinde sumando las dos dudas: qué clima viene y cuánto erra el modelo en el departamento. */
export function rango(a: Ajuste, finales: number[], nivel: number, ps: number[]) {
  const v = finales.flatMap((f) => a.errores.map((e) => Math.max(0, f + e * nivel * a.fecha)));
  return ps.map((p) => percentil(v, p));
}

/** Curva de rinde de una línea ajustada: parte de lo ya formado hoy y llega al rinde final ajustado, sin saltos. */
export function curvaAjustada(a: Ajuste, l: Linea, crudoHoy: number, nivel: number) {
  const k = (nivel * a.fecha) / a.ref;
  const fin = nivel * a.razon({ rinde: l.final, reg: l.reg });
  const tramo = l.final - crudoHoy;
  return l.puntos.map((p) => {
    if (!p) return null;
    return tramo > 0 ? k * crudoHoy + (fin - k * crudoHoy) * ((p.rinde - crudoHoy) / tramo) : fin;
  });
}
