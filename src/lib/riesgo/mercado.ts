import "server-only";

/**
 * Datos de mercado públicos para el módulo financiero. Todo gratis y sin clave:
 * - Dólares: dolarapi.com (oficial, MEP, contado con liquidación, mayorista).
 * - BCRA, API de estadísticas v4: tasas de referencia e inflación.
 * - BCRA, API del Régimen de Transparencia: préstamos prendarios por banco.
 * - Bolsa de Comercio de Rosario, Cámara Arbitral: precios pizarra del día.
 * Los futuros de granos no tienen una fuente gratuita y abierta: se cargan a mano.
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

async function json<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url, { next: { revalidate: HORA }, signal: AbortSignal.timeout(15000) });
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
  denominacion: string;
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
      moneda: f.denominacion,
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
