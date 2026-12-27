import type { Cultivo } from "./motor.ts";
import { correlacion, historia, media, type Clima, type Linea, type Suelo } from "./simulacion.ts";
import type { SerieDepto } from "./datos.ts";

export type Ajuste = {
  nivel: number; // rinde esperable hoy en el departamento (kg/ha)
  ref: number; // media simulada con suelo típico y siembra habitual
  amplitud: number; // cuánto de la variación simulada se traslada al rinde
  r: number | null; // correlación entre lo simulado y lo real, campaña por campaña
  error: number | null; // error medio (%) al estimar cada campaña sin haberla usado
  errorBase: number | null; // el mismo error si se dijera siempre "lo esperable"
  campanias: number;
  serie: { anio: number; real: number | null; simulado: number }[]; // % frente a lo esperable
};

const desvio = (v: number[]) => { const m = media(v); return Math.sqrt(media(v.map((x) => (x - m) ** 2))); };
const acotar = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** La simulación aporta la variación entre años; el nivel y cuánto varía salen de los rindes reales del departamento. */
export function ajustar(c: Cultivo, clima: Clima, suelo: Suelo, total: number, d: SerieDepto, desde: number): Ajuste | null {
  const ult = d.e.findLastIndex((x) => x != null);
  const reales = d.r.filter((x): x is number => x != null);
  if (!reales.length) return null;
  const nivel = ult >= 0 ? d.e[ult]! : media(reales.slice(-8));
  const h = historia(c, clima, c.siembra, suelo, total);
  const ref = media(h.map((x) => x.rinde));
  if (!(ref > 0)) return null;
  const pares = h.flatMap((x) => {
    const r = d.r[x.anio - desde], e = d.e[x.anio - desde];
    return r != null && e ? [{ anio: x.anio, s: x.rinde / ref, r: r / e }] : [];
  });
  const medir = (p: typeof pares) => acotar(desvio(p.map((x) => x.r)) / desvio(p.map((x) => x.s)), 0.3, 1.5);
  const hay = pares.length >= 12;
  const amplitud = hay ? medir(pares) : 1;
  let error: number | null = null, errorBase: number | null = null;
  if (hay) {
    const e = pares.map((x, i) => {
      const o = pares.filter((_, j) => j !== i);
      const b = medir(o), m = media(o.map((q) => q.r)), ms = media(o.map((q) => q.s));
      return [Math.abs(m + b * (x.s - ms) - x.r) / x.r, Math.abs(m - x.r) / x.r];
    });
    error = 100 * media(e.map((x) => x[0]));
    errorBase = 100 * media(e.map((x) => x[1]));
  }
  return {
    nivel, ref, amplitud, error, errorBase, campanias: pares.length,
    r: hay ? correlacion(pares.map((x) => x.s), pares.map((x) => x.r)) : null,
    serie: h.map((x) => {
      const r = d.r[x.anio - desde], e = d.e[x.anio - desde];
      return { anio: x.anio, simulado: 100 * amplitud * (x.rinde / ref - 1), real: r != null && e ? 100 * (r / e - 1) : null };
    }),
  };
}

/** Rinde final simulado llevado a kg/ha del departamento. */
export const aKilos = (a: Ajuste, simulado: number) => Math.max(0, a.nivel * (1 + a.amplitud * (simulado / a.ref - 1)));

/** Curva de rinde de una línea ajustada: parte de lo ya formado hoy y llega al rinde final ajustado, sin saltos. */
export function curvaAjustada(a: Ajuste, l: Linea, crudoHoy: number) {
  const k = a.nivel / a.ref;
  const fin = aKilos(a, l.final);
  const tramo = l.final - crudoHoy;
  return l.puntos.map((p) => {
    if (!p) return null;
    return tramo > 0 ? k * crudoHoy + (fin - k * crudoHoy) * ((p.rinde - crudoHoy) / tramo) : k * p.rinde;
  });
}
