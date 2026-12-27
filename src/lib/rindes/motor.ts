/**
 * Motor de simulación de rinde: balance de agua por capas + desarrollo del cultivo, paso diario.
 *
 * Sigue el esquema de AquaCrop (FAO 66) con sus parámetros por cultivo: la cobertura crece por
 * temperatura y se frena con falta de agua; la transpiración produce biomasa, y el rinde es la parte
 * de la biomasa que va a grano, recortada por estrés en floración y llenado.
 * `exceso` puede frenar al cultivo en suelo saturado, pero hoy va en 0: no mejoraba frente a los rindes reales.
 * No contempla plagas, enfermedades, malezas, granizo ni falta de fertilizante:
 * el nivel de rinde se ajusta después con el del departamento (ver ajuste.ts).
 *
 * Es código puro: lo usan el navegador y procesos/rindes/volcar.ts.
 */

export type ClaveCultivo =
  | "soja-1ra" | "soja-2da" | "maiz" | "girasol" | "sorgo" | "trigo-total" | "cebada-total";

export type Cultivo = {
  clave: ClaveCultivo;
  etiqueta: string;
  /** Siembra habitual según la latitud: [latitud, MM-DD], de norte a sur; entre puntos se interpola. */
  siembras: [number, string][];
  dias: number; // de siembra a madurez, habitual
  tbase: number;
  tmax: number;
  // Etapas como fracción de la suma térmica de siembra a madurez
  emergencia: number;
  cobertura: number;
  floracion: number;
  finFloracion: number;
  senescencia: number;
  ccMax: number;
  kc: number;
  wp: number; // g/m2 de biomasa por unidad de transpiración relativa
  wpLlenado: number; // fracción de wp durante el llenado (cultivos de grano aceitoso)
  hi: number;
  raiz: number; // profundidad máxima (m)
  pExp: [number, number];
  pEsto: number;
  pSen: number;
  sensLlenado: number; // pérdida de índice de cosecha por estrés hídrico en el llenado
  calor: [number, number]; // tmax desde la que falla la polinización y en la que falla toda
  helada: number; // tmin que corta el cultivo ya emergido (en floración para los de invierno)
  invierno: boolean;
  umbralHoja: number; // corre los umbrales de FAO para el freno del crecimiento de la hoja
  hojaSeca: number; // fracción de hoja que se pierde por día con seca total
  exceso: number; // cuánto frena el suelo saturado, 0 a 1
  aguaBarbecho: number; // % de agua útil al empezar el barbecho
};

const comun = { umbralHoja: 0.2, hojaSeca: 0.02, exceso: 0, aguaBarbecho: 60 };
const verano = { ...comun, invierno: false, helada: -1.5, calor: [38, 46] as [number, number] };
const invierno = { ...comun, invierno: true, helada: -2, calor: [33, 40] as [number, number] };

export const CULTIVOS: Cultivo[] = [
  { clave: "soja-1ra", etiqueta: "Soja 1ra", siembras: [[-25, "11-25"], [-31, "11-15"], [-38, "11-10"]], dias: 135, tbase: 5, tmax: 30, emergencia: 0.07, cobertura: 0.48, floracion: 0.5, finFloracion: 0.75, senescencia: 0.83, ccMax: 0.98, kc: 1.1, wp: 15, wpLlenado: 0.6, hi: 0.4, raiz: 1.8, pExp: [0.15, 0.65], pEsto: 0.6, pSen: 0.7, sensLlenado: 0.5, ...verano },
  { clave: "soja-2da", etiqueta: "Soja 2da", siembras: [[-25, "12-20"], [-31, "12-15"], [-38, "12-15"]], dias: 115, tbase: 5, tmax: 30, emergencia: 0.07, cobertura: 0.5, floracion: 0.48, finFloracion: 0.75, senescencia: 0.83, ccMax: 0.95, kc: 1.1, wp: 15, wpLlenado: 0.6, hi: 0.4, raiz: 1.5, pExp: [0.15, 0.65], pEsto: 0.6, pSen: 0.7, sensLlenado: 0.5, ...verano },
  { clave: "maiz", etiqueta: "Maíz", siembras: [[-25, "12-20"], [-29, "12-10"], [-31, "09-25"], [-34, "09-28"], [-38, "10-18"]], dias: 150, tbase: 8, tmax: 30, emergencia: 0.05, cobertura: 0.42, floracion: 0.52, finFloracion: 0.63, senescencia: 0.82, ccMax: 0.96, kc: 1.05, wp: 33.7, wpLlenado: 1, hi: 0.48, raiz: 1.8, pExp: [0.14, 0.72], pEsto: 0.65, pSen: 0.69, sensLlenado: 0.5, ...verano },
  { clave: "girasol", etiqueta: "Girasol", siembras: [[-27, "08-15"], [-30, "08-28"], [-34, "10-10"], [-38, "10-28"]], dias: 125, tbase: 4, tmax: 30, emergencia: 0.07, cobertura: 0.45, floracion: 0.53, finFloracion: 0.67, senescencia: 0.79, ccMax: 0.98, kc: 1.1, wp: 18, wpLlenado: 0.6, hi: 0.35, raiz: 2, pExp: [0.15, 0.65], pEsto: 0.6, pSen: 0.7, sensLlenado: 0.4, ...verano },
  { clave: "sorgo", etiqueta: "Sorgo", siembras: [[-26, "12-10"], [-31, "11-08"], [-38, "11-20"]], dias: 130, tbase: 8, tmax: 30, emergencia: 0.08, cobertura: 0.45, floracion: 0.59, finFloracion: 0.75, senescencia: 0.88, ccMax: 0.9, kc: 1.07, wp: 33.7, wpLlenado: 1, hi: 0.45, raiz: 1.8, pExp: [0.15, 0.7], pEsto: 0.75, pSen: 0.7, sensLlenado: 0.4, ...verano },
  { clave: "trigo-total", etiqueta: "Trigo", siembras: [[-25, "05-15"], [-31, "06-08"], [-34, "06-20"], [-38, "07-05"]], dias: 165, tbase: 0, tmax: 26, emergencia: 0.06, cobertura: 0.45, floracion: 0.6, finFloracion: 0.7, senescencia: 0.78, ccMax: 0.96, kc: 1.1, wp: 15, wpLlenado: 1, hi: 0.48, raiz: 1.5, pExp: [0.2, 0.65], pEsto: 0.65, pSen: 0.7, sensLlenado: 0.4, ...invierno },
  { clave: "cebada-total", etiqueta: "Cebada", siembras: [[-31, "06-15"], [-34, "06-25"], [-38, "07-08"]], dias: 155, tbase: 0, tmax: 26, emergencia: 0.06, cobertura: 0.45, floracion: 0.62, finFloracion: 0.72, senescencia: 0.76, ccMax: 0.9, kc: 1.1, wp: 15, wpLlenado: 1, hi: 0.45, raiz: 1.4, pExp: [0.2, 0.65], pEsto: 0.6, pSen: 0.6, sensLlenado: 0.4, ...invierno },
];

const diaAnio = (mmdd: string) => (Date.parse(`2001-${mmdd}`) - Date.parse("2001-01-01")) / 864e5;
/** Siembra habitual (MM-DD) de un cultivo a una latitud, según las fechas de los ensayos de cada zona. */
export function siembraHabitual(c: Cultivo, lat: number) {
  const p = c.siembras;
  if (lat >= p[0][0]) return p[0][1];
  for (let i = 1; i < p.length; i++) {
    if (lat >= p[i][0]) {
      const f = (p[i - 1][0] - lat) / (p[i - 1][0] - p[i][0]);
      const a = diaAnio(p[i - 1][1]);
      return new Date(Date.parse("2001-01-01") + Math.round(a + f * (diaAnio(p[i][1]) - a)) * 864e5).toISOString().slice(5, 10);
    }
  }
  return p[p.length - 1][1];
}

export const cultivoDe = (c: string) => CULTIVOS.find((x) => x.clave === c) ?? CULTIVOS[0];

/** Un día de clima: lluvia, evapotranspiración de referencia (mm), mínima y máxima (°C). */
export type Dia = { pp: number; et0: number; tn: number; tx: number };

export type Punto = { rinde: number; biomasa: number; agua: number }; // kg/ha, kg/ha, % del agua útil (0-100)

const CAPA = 0.1; // m
const CURVA_NUMERO = 65; // escurrimiento: suelo agrícola llano, con rastrojo

export function gradosDia(c: Cultivo, d: Dia) {
  const lim = (t: number) => Math.min(Math.max(t, c.tbase), c.tmax);
  return (lim(d.tx) + lim(d.tn)) / 2 - c.tbase;
}

/** Estado de la simulación. Se copia para abrir muchos futuros desde el mismo presente. */
export type Estado = {
  w: Float64Array; // agua útil por capa (mm)
  cap: number; // capacidad por capa (mm)
  gd: number; // suma térmica desde la siembra
  gdCob: number; // suma térmica que hizo crecer la cobertura
  verde: number; // fracción de la cobertura que sigue viva
  biomasa: number; // kg/ha
  flor: number; // fracción de flores logradas
  llenado: number; // avance efectivo del grano, 0 a 1
  sembrado: boolean;
  fin: boolean;
  anegado: number; // mm que el suelo no pudo guardar, con memoria de unos días
  reg: Float64Array; // lo que pasó en cada etapa, para el ajuste estadístico (ver MEDIDAS)
};

/** Por etapa (vegetativa, crítica, llenado): seca, exceso, calor, frío, demanda de agua y días; al final, lluvia de cosecha. */
export const MEDIDAS = ["seca", "exceso", "calor", "frio", "demanda", "dias"] as const;
export const LARGO_REG = 3 * MEDIDAS.length + 1;

export function estadoInicial(c: Cultivo, au1m: number, aguaPct: number): Estado {
  const n = Math.round(c.raiz / CAPA);
  const cap = au1m * CAPA;
  return { w: new Float64Array(n).fill((cap * aguaPct) / 100), cap, gd: 0, gdCob: 0, verde: 1, biomasa: 0, flor: 0, llenado: 0, sembrado: false, fin: false, anegado: 0, reg: new Float64Array(LARGO_REG) };
}

export const copiar = (e: Estado): Estado => ({ ...e, w: e.w.slice(), reg: e.reg.slice() });

const acotar = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
/** Coeficiente de estrés convexo de AquaCrop: 1 sin estrés, 0 con estrés total. */
const ks = (s: number, forma = 3) => 1 - (Math.exp(acotar(s) * forma) - 1) / (Math.exp(forma) - 1);

/** Avanza un día. `gdTotal` es la suma térmica de siembra a madurez del lugar. */
export function avanzar(e: Estado, c: Cultivo, d: Dia, gdTotal: number) {
  const n = e.w.length;

  // Lluvia: escurre una parte (curva número) y el resto baja capa por capa
  const s = 25400 / CURVA_NUMERO - 254;
  const esc = d.pp > 0.2 * s ? (d.pp - 0.2 * s) ** 2 / (d.pp + 0.8 * s) : 0;
  let baja = d.pp - esc;
  for (let i = 0; i < n && baja > 0; i++) {
    const entra = Math.min(baja, e.cap - e.w[i]);
    e.w[i] += entra;
    baja -= entra;
  }
  e.anegado = e.anegado * 0.85 + baja;
  const ksAire = 1 - c.exceso * acotar((e.anegado - 30) / 120);

  let f = 0;
  let cc = 0;
  let profRaiz = 0;
  let agotado = 0;
  if (e.sembrado && !e.fin) {
    const g = gradosDia(c, d);
    e.gd += g;
    f = e.gd / gdTotal;
    profRaiz = 0.3 + (c.raiz - 0.3) * Math.sqrt(acotar((f - c.emergencia) / (c.finFloracion - c.emergencia)));
    const capas = Math.max(1, Math.round(profRaiz / CAPA));
    let hay = 0;
    for (let i = 0; i < capas; i++) hay += e.w[i];
    agotado = 1 - hay / (capas * e.cap);

    // La demanda alta de agua adelanta el estrés
    const aj = 0.04 * (5 - d.et0) * Math.log10(10 - 9 * agotado);
    const crece = ks((agotado - (c.pExp[0] + c.umbralHoja + aj)) / (c.pExp[1] - c.pExp[0]));
    if (f > c.emergencia && f < c.floracion + 0.1) e.gdCob += g * crece;
    const x = e.gdCob / (gdTotal * (c.cobertura - c.emergencia));
    cc = f > c.emergencia ? c.ccMax / (1 + Math.exp(-9 * (x - 0.5))) : 0;

    // Muerte de hojas por seca y por fin de ciclo
    const seca = 1 - ks((agotado - (c.pSen + aj)) / (1 - c.pSen));
    if (f > c.emergencia) e.verde *= 1 - c.hojaSeca * seca;
    cc *= e.verde * (f > c.senescencia ? acotar(1 - 0.8 * ((f - c.senescencia) / (1 - c.senescencia)) ** 1.5) : 1);

    const enFlor = f >= c.floracion && f < c.finFloracion;
    if (d.tn <= c.helada && (c.invierno ? enFlor : f > c.emergencia)) {
      if (c.invierno) e.flor *= 0.8;
      else e.fin = true; // la helada corta el ciclo; queda el grano llenado hasta ese día
    }

    const ksEsto = ks((agotado - (c.pEsto + aj)) / (1 - c.pEsto));
    const ccAj = 1.72 * cc - cc ** 2 + 0.3 * cc ** 3;
    const pide = ksEsto * ksAire * c.kc * ccAj * d.et0;

    // Extrae más agua de las capas de arriba; lo que no hay arriba lo busca abajo
    let falta = pide;
    for (let v = 0; v < 2 && falta > 1e-6; v++) {
      let peso = 0;
      for (let i = 0; i < capas; i++) if (e.w[i] > 0) peso += 2 * capas - i;
      if (!peso) break;
      const reparte = falta;
      for (let i = 0; i < capas; i++) {
        if (e.w[i] <= 0) continue;
        const saca = Math.min(e.w[i], (reparte * (2 * capas - i)) / peso);
        e.w[i] -= saca;
        falta -= saca;
      }
    }
    const tr = pide - falta;
    const frio = acotar(g / (0.45 * (c.tmax - c.tbase)));
    const enLlenado = f >= c.floracion;
    e.biomasa += 10 * c.wp * (enLlenado ? c.wpLlenado : 1) * (tr / Math.max(d.et0, 0.5)) * frio;

    if (enFlor) {
      const poliniza = ks((agotado - 0.8) / 0.2) * (1 - acotar((d.tx - c.calor[0]) / (c.calor[1] - c.calor[0])));
      e.flor = Math.min(1, e.flor + (1.35 * poliniza * g) / (gdTotal * (c.finFloracion - c.floracion)));
    }
    if (enLlenado) e.llenado += ((1 - c.sensLlenado * (1 - ksEsto)) * g) / (gdTotal * (1 - c.floracion));
    if (f > c.emergencia) {
      const m = MEDIDAS.length;
      const o = f < c.floracion - 0.08 ? 0 : f < c.finFloracion ? m : 2 * m;
      e.reg[o] += 1 - ksEsto;
      e.reg[o + 1] += acotar((e.anegado - 30) / 120);
      e.reg[o + 2] += Math.max(0, d.tx - (c.invierno ? 28 : 33));
      e.reg[o + 3] += Math.max(0, (c.invierno ? 3 : 14) - d.tn);
      e.reg[o + 4] += d.et0;
      e.reg[o + 5] += 1;
      if (f > 0.9) e.reg[3 * m] += d.pp;
    }
    if (f >= 1) e.fin = true;
  }

  // Evaporación del suelo descubierto: solo las dos primeras capas
  const cubierto = acotar(1.72 * cc - cc ** 2 + 0.3 * cc ** 3);
  for (let i = 0; i < 2; i++) {
    const hum = e.w[i] / e.cap;
    e.w[i] -= Math.min(e.w[i], (i ? 0.3 : 0.7) * 1.1 * (1 - cubierto) * d.et0 * acotar(hum * 1.4) ** 2);
  }
}

/** Rinde (kg/ha de materia seca, sin ajustar), biomasa y agua en el suelo del estado actual. */
export function leer(e: Estado, c: Cultivo): Punto {
  const x = acotar(e.llenado);
  const curva = x * x * (3 - 2 * x); // el grano arranca y termina despacio
  let hay = 0;
  for (const v of e.w) hay += v;
  return { rinde: e.biomasa * c.hi * curva * e.flor, biomasa: e.biomasa, agua: (100 * hay) / (e.w.length * e.cap) };
}
