import "server-only";

/**
 * Datos de mercado públicos para el módulo financiero. Todo gratis y sin clave:
 * - Dólares: dolarapi.com (oficial, MEP, contado con liquidación, mayorista).
 * - BCRA, API de estadísticas v4: tasas de referencia e inflación.
 * - BCRA, API del Régimen de Transparencia: préstamos prendarios por banco.
 * - Bolsa de Comercio de Rosario, Cámara Arbitral: precios pizarra del día.
 * - A3 Mercados (ex Matba-Rofex), API pública de cierres: futuros de granos y de dólar.
 * - argentinadatos.com: historia del dólar, inflación mensual y plazo fijo por banco.
 * - Yahoo Finance: futuros de Chicago (CBOT) como referencia internacional.
 * Todo se cachea una hora: la página se actualiza sola con cada cierre.
 */

const HORA = 3600;

export type Variable = { id: number; nombre: string; valor: number | null; fecha: string | null; unidad: string };

export const VARIABLES_BCRA = [
  { id: 5, nombre: "Dólar mayorista (A3500)", unidad: "$/USD" },
  { id: 27, nombre: "Inflación mensual", unidad: "%" },
  { id: 28, nombre: "Inflación interanual", unidad: "%" },
  { id: 7, nombre: "BADLAR bancos privados", unidad: "% TNA" },
  { id: 136, nombre: "TAMAR bancos privados", unidad: "% TNA" },
  { id: 1189, nombre: "Plazo fijo en pesos", unidad: "% TNA" },
  { id: 1193, nombre: "Plazo fijo en dólares", unidad: "% TNA" },
  { id: 1727, nombre: "Documentos a sola firma en pesos", unidad: "% TNA" },
  { id: 1765, nombre: "Documentos a sola firma en dólares", unidad: "% TNA" },
  { id: 1738, nombre: "Prendarios en pesos", unidad: "% TNA" },
  { id: 1776, nombre: "Prendarios en dólares", unidad: "% TNA" },
  { id: 145, nombre: "Adelantos en cuenta corriente a empresas", unidad: "% TNA" },
] as const;

async function json<T>(url: string, revalidar = HORA): Promise<T | null> {
  try {
    const r = await fetch(url, { next: { revalidate: revalidar }, signal: AbortSignal.timeout(15000) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

export async function variablesBcra(): Promise<Variable[]> {
  return Promise.all(
    VARIABLES_BCRA.map(async (v) => {
      const d = await json<{ results: { detalle: { fecha: string; valor: number }[] }[] }>(
        `https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/${v.id}?limit=1`,
      );
      const ult = d?.results?.[0]?.detalle?.[0];
      return { ...v, valor: ult?.valor ?? null, fecha: ult?.fecha ?? null };
    }),
  );
}

export type Dolar = { casa: string; nombre: string; compra: number; venta: number; fechaActualizacion: string };

export async function dolares(): Promise<Dolar[]> {
  return (await json<Dolar[]>("https://dolarapi.com/v1/dolares")) ?? [];
}

export type Pizarra = { fecha: string | null; precios: { grano: string; pesos: number | null; dolares: number | null }[] };

export async function pizarraRosario(): Promise<Pizarra> {
  try {
    const r = await fetch("https://www.cac.bcr.com.ar/es/precios-de-pizarra", {
      next: { revalidate: HORA },
      signal: AbortSignal.timeout(15000),
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    const html = (await r.text()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    const fecha = html.match(/Precios Pizarra del d[ií]a (\d{2}\/\d{2}\/\d{4})/)?.[1] ?? null;
    const aNum = (s?: string) => (s ? Number(s.replace(/\./g, "").replace(",", ".")) : null);
    const precios = ["Trigo", "Maíz", "Girasol", "Soja", "Sorgo"].map((grano) => {
      const m = html.match(new RegExp(`${grano}\\s+(?:S/C\\s+)?(?:\\(E\\)\\s+)?\\$\\s?([\\d.,]+)\\s+US\\$\\s?(?:\\(E\\)\\s+)?([\\d.,]+)`));
      return { grano, pesos: aNum(m?.[1]), dolares: aNum(m?.[2]) };
    });
    return { fecha, precios };
  } catch {
    return { fecha: null, precios: [] };
  }
}

export type OfertaPrestamo = {
  banco: string;
  nombre: string;
  destino: string | null;
  moneda: string;
  tea: number | null;
  cft: number | null;
  plazoMeses: number | null;
  montoMax: number | null;
  tipoTasa: string | null;
  fecha: string | null;
};

type FilaTransparencia = {
  descripcionEntidad: string;
  nombreCompleto: string;
  destinoFondos: string | null;
  denominacion: string | null;
  tasaEfectivaAnualMaxima: number | null;
  costoFinancieroEfectivoTotalMaximo: number | null;
  plazoMaximoOtorgable: number | null;
  montoMaximoOtorgable: number | null;
  tipoTasa: string | null;
  fechaInformacion: string | null;
};

/** Préstamos prendarios informados por cada banco al BCRA, de menor a mayor costo total. */
export async function prestamosPrendarios(): Promise<OfertaPrestamo[]> {
  const d = await json<{ results: FilaTransparencia[] }>("https://api.bcra.gob.ar/transparencia/v1.0/Prestamos/Prendarios");
  return (d?.results ?? [])
    .map((f) => ({
      banco: f.descripcionEntidad,
      nombre: f.nombreCompleto,
      destino: f.destinoFondos,
      moneda: f.denominacion ?? "Sin dato",
      tea: f.tasaEfectivaAnualMaxima,
      cft: f.costoFinancieroEfectivoTotalMaximo,
      plazoMeses: f.plazoMaximoOtorgable,
      montoMax: f.montoMaximoOtorgable,
      tipoTasa: f.tipoTasa,
      fecha: f.fechaInformacion,
    }))
    .filter((o) => o.cft != null && o.cft > 0)
    .sort((a, b) => (a.cft ?? 0) - (b.cft ?? 0));
}

/**
 * Una oferta por banco, destino y moneda (la más barata). Las de menos de 1 % de costo total son
 * tasas subsidiadas por fabricantes de maquinaria: se apartan para no tapar la comparación.
 */
export function ofertasComparables(ofertas: OfertaPrestamo[]) {
  const vistas = new Set<string>();
  const comparables: OfertaPrestamo[] = [];
  const subsidiadas: OfertaPrestamo[] = [];
  for (const o of ofertas) {
    const clave = `${o.banco}|${o.destino}|${o.moneda}`;
    if (vistas.has(clave)) continue;
    vistas.add(clave);
    ((o.cft ?? 0) < 1 ? subsidiadas : comparables).push(o);
  }
  return { comparables, subsidiadas };
}

/* ---------- Series históricas ---------- */

export type Punto = { fecha: string; valor: number };

/** Serie diaria de una variable del BCRA (más reciente al final). */
export async function serieBcra(id: number, dias = 400): Promise<Punto[]> {
  const d = await json<{ results: { detalle: { fecha: string; valor: number }[] }[] }>(
    `https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/${id}?limit=${dias}`,
  );
  return (d?.results?.[0]?.detalle ?? []).map((x) => ({ fecha: x.fecha, valor: x.valor })).reverse();
}

export type FilaDolar = { fecha: string; oficial?: number; mep?: number; ccl?: number };

/** Dólar oficial, MEP y contado con liquidación del último año, día por día. */
export async function historiaDolares(dias = 365): Promise<FilaDolar[]> {
  const desde = new Date(Date.now() - dias * 864e5).toISOString().slice(0, 10);
  const casas = [["oficial", "oficial"], ["bolsa", "mep"], ["contadoconliqui", "ccl"]] as const;
  const filas = new Map<string, FilaDolar>();
  await Promise.all(
    casas.map(async ([casa, clave]) => {
      const d = await json<{ fecha: string; venta: number }[]>(`https://api.argentinadatos.com/v1/cotizaciones/dolares/${casa}`);
      for (const x of d ?? []) {
        if (x.fecha < desde) continue;
        const f = filas.get(x.fecha) ?? { fecha: x.fecha };
        f[clave] = x.venta;
        filas.set(x.fecha, f);
      }
    }),
  );
  return [...filas.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** Inflación mensual (INDEC) de los últimos meses. */
export async function historiaInflacion(meses = 36): Promise<Punto[]> {
  const d = await json<{ fecha: string; valor: number }[]>("https://api.argentinadatos.com/v1/finanzas/indices/inflacion");
  return (d ?? []).slice(-meses);
}

export type TasaBanco = { banco: string; tna: number };

/** Tasa de plazo fijo a 30 días para clientes, por banco (BCRA vía argentinadatos). */
export async function plazoFijoBancos(): Promise<TasaBanco[]> {
  const d = await json<{ entidad: string; tnaClientes: number | null }[]>("https://api.argentinadatos.com/v1/finanzas/tasas/plazoFijo");
  return (d ?? [])
    .filter((x) => x.tnaClientes && x.tnaClientes > 0)
    .map((x) => ({
      banco: x.entidad
        .replace(/^BANCO (DE LA |DEL |DE )?/i, "")
        .replace(/ (S\.?A\.?U?\.?|ARGENTINA)$/i, "")
        .toLowerCase()
        .replace(/(^|\s)\S/g, (c) => c.toUpperCase())
        .replace(/ (De|Del|La|Y) /g, (c) => c.toLowerCase()),
      tna: x.tnaClientes! * 100,
    }))
    .sort((a, b) => b.tna - a.tna);
}

/* ---------- Futuros de A3 Mercados ---------- */

const MESES = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];

type CierreA3 = { dateTime: string; symbol: string; settlement: number; openInterest: number | null; volume: number | null };

async function cierresA3(desde: string, hasta: string, simbolo?: string, revalidar = HORA): Promise<CierreA3[]> {
  const base = "https://apicem.matbarofex.com.ar/api/v2/closing-prices?type=FUT&excludeEmptyVol=false&sortDir=ASC&market=ROFX&pageSize=1000";
  const filas: CierreA3[] = [];
  for (let pagina = 1; pagina <= 5; pagina++) {
    const url = `${base}&from=${desde}&to=${hasta}&page=${pagina}${simbolo ? `&symbol=${encodeURIComponent(simbolo)}` : ""}`;
    const d = await json<{ data: CierreA3[]; totalEntries: number }>(url, revalidar);
    if (!d) break;
    filas.push(...d.data);
    if (filas.length >= d.totalEntries || !d.data.length) break;
  }
  return filas;
}

/** Vencimiento aproximado de una posición ("MAY27" = fin de mayo de 2027). */
function vencimiento(pos: string): Date | null {
  const m = MESES.indexOf(pos.slice(0, 3));
  const a = Number(pos.slice(3));
  if (m < 0 || !a) return null;
  return new Date(Date.UTC(2000 + a, m + 1, 0));
}

export type Posicion = {
  simbolo: string;
  posicion: string;
  vence: string | null;
  meses: number;
  precio: number;
  interesAbierto: number;
  volumen: number;
};

export type Futuros = {
  fecha: string | null;
  granos: Record<string, Posicion[]>;
  dolar: Posicion[];
};

const GRANOS_A3: Record<string, string> = { SOJ: "Soja", MAI: "Maíz", TRI: "Trigo", GIR: "Girasol" };

/** Curvas de futuros del último cierre: granos en Rosario (USD/t) y dólar ($/USD). */
export async function futurosA3(): Promise<Futuros> {
  const hoy = new Date();
  const desde = new Date(hoy.getTime() - 8 * 864e5).toISOString().slice(0, 10);
  const filas = await cierresA3(desde, hoy.toISOString().slice(0, 10));
  const fecha = filas.reduce<string | null>((m, f) => (!m || f.dateTime > m ? f.dateTime : m), null);
  const ultimo = new Map<string, CierreA3>();
  for (const f of filas) {
    const prev = ultimo.get(f.symbol);
    if (!prev || f.dateTime > prev.dateTime) ultimo.set(f.symbol, f);
  }
  const meses = (d: Date | null) => (d ? Math.max(0, (d.getTime() - hoy.getTime()) / (30.44 * 864e5)) : 0);
  const granos: Record<string, Posicion[]> = {};
  const dolar: Posicion[] = [];
  for (const f of ultimo.values()) {
    if (!f.settlement) continue;
    const g = f.symbol.match(/^(SOJ|MAI|TRI|GIR)\.ROS\/([A-Z]{3}\d{2})$/);
    if (g) {
      const disponible = g[2].startsWith("DIS");
      const v = disponible ? hoy : vencimiento(g[2]);
      (granos[GRANOS_A3[g[1]]] ??= []).push({
        simbolo: f.symbol,
        posicion: disponible ? "Disponible" : g[2],
        vence: v ? v.toISOString().slice(0, 10) : null,
        meses: disponible ? 0 : meses(v),
        precio: f.settlement,
        interesAbierto: f.openInterest ?? 0,
        volumen: f.volume ?? 0,
      });
      continue;
    }
    const d = f.symbol.match(/^DLR(\d{2})(\d{4})$/);
    if (d) {
      const v = new Date(Date.UTC(+d[2], +d[1], 0));
      dolar.push({
        simbolo: f.symbol,
        posicion: `${MESES[+d[1] - 1]}${d[2].slice(2)}`,
        vence: v.toISOString().slice(0, 10),
        meses: meses(v),
        precio: f.settlement,
        interesAbierto: f.openInterest ?? 0,
        volumen: f.volume ?? 0,
      });
    }
  }
  for (const k in granos) granos[k].sort((a, b) => a.meses - b.meses);
  dolar.sort((a, b) => a.meses - b.meses);
  return { fecha: fecha?.slice(0, 10) ?? null, granos, dolar };
}

/** Historia de cierres de un contrato de A3 (último año). */
export async function historiaContrato(simbolo: string): Promise<Punto[]> {
  if (!/^[A-Z]{3}(\.ROS)?\/[A-Z]{3}\d{2}$|^DLR\d{6}$/.test(simbolo)) return [];
  const hoy = new Date();
  const desde = new Date(hoy.getTime() - 365 * 864e5).toISOString().slice(0, 10);
  const filas = await cierresA3(desde, hoy.toISOString().slice(0, 10), simbolo);
  return filas.filter((f) => f.settlement).map((f) => ({ fecha: f.dateTime.slice(0, 10), valor: f.settlement }));
}

/* ---------- Chicago ---------- */

export type FilaChicago = { fecha: string; Soja?: number; Maíz?: number; Trigo?: number };

/** Futuros de Chicago (primera posición) del último año, convertidos a USD/t. */
export async function chicago(): Promise<FilaChicago[]> {
  const series = [["ZS=F", "Soja", 36.7437], ["ZC=F", "Maíz", 39.3683], ["ZW=F", "Trigo", 36.7437]] as const;
  const filas = new Map<string, FilaChicago>();
  await Promise.all(
    series.map(async ([tic, nombre, bushelPorT]) => {
      const d = await json<{ chart: { result: { timestamp: number[]; indicators: { quote: { close: (number | null)[] }[] } }[] } }>(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(tic)}?range=1y&interval=1d`,
      );
      const r = d?.chart?.result?.[0];
      r?.timestamp.forEach((t, i) => {
        const c = r.indicators.quote[0].close[i];
        if (c == null) return;
        const fecha = new Date(t * 1000).toISOString().slice(0, 10);
        const f = filas.get(fecha) ?? { fecha };
        f[nombre] = Math.round(((c / 100) * bushelPorT) * 10) / 10;
        filas.set(fecha, f);
      });
    }),
  );
  return [...filas.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/* ---------- Precio a cosecha por cultivo ---------- */

export type PrecioCosecha = { precio: number; posicion: string; fuente: string };

const MESES_COSECHA: Record<string, string[]> = {
  Soja: ["MAY", "JUN"],
  Maíz: ["ABR", "JUL", "MAY"],
  Trigo: ["DIC", "ENE"],
  Girasol: ["FEB", "MAR"],
};

/** Precio de la próxima cosecha de cada grano según la curva de A3; si no hay, el disponible o la pizarra. */
export async function preciosCosecha(): Promise<Record<string, PrecioCosecha>> {
  const [f, piz] = await Promise.all([futurosA3(), pizarraRosario()]);
  const out: Record<string, PrecioCosecha> = {};
  for (const [grano, meses] of Object.entries(MESES_COSECHA)) {
    const curva = f.granos[grano] ?? [];
    const pos = curva.find((p) => p.meses > 0.3 && meses.includes(p.posicion.slice(0, 3)));
    const disp = curva.find((p) => p.meses === 0);
    const pizarra = piz.precios.find((p) => p.grano === grano)?.dolares;
    if (pos) out[grano] = { precio: pos.precio, posicion: pos.posicion, fuente: `A3 ${pos.simbolo}` };
    else if (disp) out[grano] = { precio: disp.precio, posicion: "Disponible", fuente: "A3 disponible" };
    else if (pizarra) out[grano] = { precio: pizarra, posicion: "Disponible", fuente: `pizarra Rosario ${piz.fecha ?? ""}` };
  }
  return out;
}

/* ---------- Insumos para la relación insumo / producto ---------- */

async function html(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { next: { revalidate: 6 * HORA }, signal: AbortSignal.timeout(20000), headers: { "User-Agent": "Mozilla/5.0" } });
    return r.ok ? await r.text() : null;
  } catch {
    return null;
  }
}

export type PrecioMensual = { mes: string; valor: number }; // mes "aaaa-mm"

/**
 * Gasoil grado 2 en surtidores YPF de la Ciudad de Buenos Aires, $/litro, mes a mes.
 * surtidores.com.ar publica una tabla por año con el precio de cada mes.
 */
export async function gasoilMensual(): Promise<PrecioMensual[]> {
  const pagina = await html("https://surtidores.com.ar/precios/");
  if (!pagina) return [];
  const t = pagina.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const out: PrecioMensual[] = [];
  const bloques = t.matchAll(/(20\d\d) Enero Febrero Marzo Abril Mayo Junio Julio Agosto Septiembre Octubre Noviembre Diciembre (.*?)(?=20\d\d Enero|$)/g);
  for (const [, anio, cuerpo] of bloques) {
    const fila = cuerpo.match(/Gasoil((?: \d+(?:[.,]\d+)?){1,12})/);
    if (!fila) continue;
    fila[1]
      .trim()
      .split(" ")
      .forEach((v, i) => out.push({ mes: `${anio}-${String(i + 1).padStart(2, "0")}`, valor: Number(v.replace(",", ".")) }));
  }
  return out.filter((x) => x.valor > 0).sort((a, b) => a.mes.localeCompare(b.mes));
}

export type Glifosato = { mediana: number | null; productos: { nombre: string; precio: number }[] };

/** Glifosato líquido (bidones en litros) en Camposimple: USD por litro, mediana de los productos publicados. */
export async function glifosato(): Promise<Glifosato> {
  const pagina = await html("https://www.camposimple.com.ar/default/herbicidas/glifosato.html");
  if (!pagina) return { mediana: null, productos: [] };
  const nombres = [...pagina.matchAll(/class="product-item-link"[^>]*>\s*([^<]+)/g)].map((m) => m[1].replace(/\s+/g, " ").trim());
  const precios = [...pagina.matchAll(/data-price-amount="([\d.]+)"/g)].map((m) => Number(m[1]));
  const productos = nombres
    .map((nombre, i) => ({ nombre, precio: precios[i] }))
    .filter((p) => p.precio > 0 && /\b(lts?|litros?)\b/i.test(p.nombre));
  const v = productos.map((p) => p.precio).sort((a, b) => a - b);
  const mediana = v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null;
  return { mediana, productos };
}
