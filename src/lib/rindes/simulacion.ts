import { avanzar, copiar, estadoInicial, gradosDia, leer, type Cultivo, type Dia, type Estado, type Punto } from "./motor.ts";

/** Serie diaria de clima desde `desde` (AAAA-MM-DD). `real` = cantidad de días observados. */
export type Clima = { desde: string; dias: Dia[] };

const DIA = 864e5;
export const utc = (s: string) => Date.parse(s + "T00:00:00Z");
export const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const sumar = (s: string, n: number) => iso(utc(s) + n * DIA);
export const entre = (a: string, b: string) => Math.round((utc(b) - utc(a)) / DIA);

/** Días de barbecho que se simulan antes de sembrar, para saber con cuánta agua arranca el cultivo. */
export const BARBECHO = 120;
export const LARGO_MAX = 230; // días desde la siembra

/** Fecha de siembra de una campaña: la campaña 2025 va de julio de 2025 a junio de 2026. */
export function fechaSiembra(campania: number, mmdd: string) {
  const anio = +mmdd.slice(0, 2) >= 5 ? campania : campania + 1;
  return `${anio}-${mmdd === "02-29" ? "02-28" : mmdd}`;
}

export function percentil(v: number[], p: number) {
  if (!v.length) return NaN;
  const s = [...v].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const a = Math.floor(i);
  return s[a] + (s[Math.min(a + 1, s.length - 1)] - s[a]) * (i - a);
}
export const media = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/** Suma térmica de siembra a madurez de un ciclo habitual en el lugar: en cada zona se siembran cultivares de ciclo adecuado. */
export function sumaTermica(c: Cultivo, clima: Clima, mmdd: string) {
  const v: number[] = [];
  for (let a = +clima.desde.slice(0, 4); ; a++) {
    const i = entre(clima.desde, fechaSiembra(a, mmdd));
    if (i + c.dias >= clima.dias.length) break;
    if (i < 0) continue;
    let g = 0;
    for (let k = 0; k < c.dias; k++) g += gradosDia(c, clima.dias[i + k]);
    v.push(g);
  }
  return percentil(v, 0.5);
}

export type Suelo = { au1m: number; aguaPct: number | null }; // aguaPct null: sale del barbecho

function dia(e: Estado, c: Cultivo, d: Dia, total: number, k: number, suelo: Suelo) {
  // k = días desde la siembra
  if (k === 0) {
    e.sembrado = true;
    if (suelo.aguaPct != null) e.w.fill((e.cap * suelo.aguaPct) / 100);
  }
  avanzar(e, c, d, total);
}

/** Simula una campaña completa ya ocurrida. Devuelve null si falta clima. */
export function campania(c: Cultivo, clima: Clima, siembra: string, suelo: Suelo, total: number) {
  const i0 = entre(clima.desde, siembra);
  if (i0 - BARBECHO < 0) return null;
  const e = estadoInicial(c, suelo.au1m, c.aguaBarbecho);
  for (let k = -BARBECHO; k < LARGO_MAX && !e.fin; k++) {
    const d = clima.dias[i0 + k];
    if (!d) return null;
    dia(e, c, d, total, k, suelo);
  }
  return { ...leer(e, c), reg: e.reg };
}

export type Linea = { anio: number; puntos: (Punto | null)[]; final: number; reg: Float64Array };
export type Proyeccion = {
  siembra: string;
  /** Primer y último día del gráfico, contados desde la siembra. */
  desdeK: number;
  hastaK: number;
  hoyK: number; // día de hoy desde la siembra (puede ser negativo o pasar el final)
  observada: (Punto | null)[]; // de desdeK a hoy
  futuras: Linea[]; // una por campaña histórica, desde hoy
  terminada: boolean;
  reg: Float64Array; // registro de etapas hasta hoy
};

/**
 * Una línea hasta hoy con el clima ocurrido y, desde ahí, una por cada año de la historia:
 * mismo suelo y misma siembra, con el clima que hubo de esa fecha en adelante en cada año.
 */
export function proyectar(c: Cultivo, clima: Clima, siembra: string, suelo: Suelo, total: number): Proyeccion {
  const iS = entre(clima.desde, siembra);
  const ult = clima.dias.length - 1; // último día con dato (observado o pronóstico corto)
  const hoyK = ult - iS;
  const e = estadoInicial(c, suelo.au1m, c.aguaBarbecho);
  const desdeK = Math.min(0, Math.max(hoyK, -BARBECHO));
  const observada: (Punto | null)[] = [];
  let k = -BARBECHO;
  // Siembra lejana: el barbecho arranca con clima de cada año
  for (; k <= hoyK && k < LARGO_MAX && !e.fin; k++) {
    dia(e, c, clima.dias[iS + k], total, k, suelo);
    if (k >= desdeK) observada.push(leer(e, c));
  }
  const terminada = e.fin;
  const futuras: Linea[] = [];
  let hastaK = desdeK + observada.length - 1;
  if (!terminada) {
    const k0 = Math.max(k, -BARBECHO);
    const inicio = sumar(siembra, k0);
    const y0 = +inicio.slice(0, 4);
    for (let a = +clima.desde.slice(0, 4); a < y0; a++) {
      const mmdd = inicio.slice(5) === "02-29" ? "02-28" : inicio.slice(5);
      const i = entre(clima.desde, `${a}-${mmdd}`);
      if (i < 0 || i + LARGO_MAX - k0 > ult) continue;
      const f = copiar(e);
      const puntos: (Punto | null)[] = [];
      for (let q = k0; q < LARGO_MAX && !f.fin; q++) {
        dia(f, c, clima.dias[i + q - k0], total, q, suelo);
        puntos.push(leer(f, c));
      }
      // La campaña a la que pertenece ese clima
      const mes = +mmdd.slice(0, 2);
      const mesSiembra = +siembra.slice(5, 7);
      const camp = mes < 5 && mesSiembra >= 5 ? a - 1 : a;
      futuras.push({ anio: camp, puntos, final: puntos[puntos.length - 1]?.rinde ?? 0, reg: f.reg });
      hastaK = Math.max(hastaK, k0 + puntos.length - 1);
    }
  }
  return { siembra, desdeK, hastaK, hoyK: terminada ? hastaK : hoyK, observada, futuras, terminada, reg: e.reg };
}

/** Rinde simulado de cada campaña de la historia, sin ajustar. */
export function historia(c: Cultivo, clima: Clima, mmdd: string, suelo: Suelo, total: number) {
  const r: { anio: number; rinde: number; reg: Float64Array }[] = [];
  for (let a = +clima.desde.slice(0, 4); a <= +sumar(clima.desde, clima.dias.length).slice(0, 4); a++) {
    const p = campania(c, clima, fechaSiembra(a, mmdd), suelo, total);
    if (p) r.push({ anio: a, rinde: p.rinde, reg: p.reg });
  }
  return r;
}

export function correlacion(x: number[], y: number[]) {
  const mx = media(x);
  const my = media(y);
  let a = 0;
  let b = 0;
  let c = 0;
  x.forEach((v, i) => {
    a += (v - mx) * (y[i] - my);
    b += (v - mx) ** 2;
    c += (y[i] - my) ** 2;
  });
  return b && c ? a / Math.sqrt(b * c) : NaN;
}
