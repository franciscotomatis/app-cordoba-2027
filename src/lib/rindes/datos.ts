/** Datos públicos de la sección Rindes (public/datos, los arma procesos/rindes). */
import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";

export type Fase = "nino" | "nina" | "neutro";
export const FASES: { clave: Fase; etiqueta: string; plural: string; color: string }[] = [
  { clave: "nino", etiqueta: "Niño", plural: "años Niño", color: "var(--fase-nino)" },
  { clave: "nina", etiqueta: "Niña", plural: "años Niña", color: "var(--fase-nina)" },
  { clave: "neutro", etiqueta: "Neutro", plural: "años neutros", color: "var(--fase-neutro)" },
];
export const faseDe = (f?: Fase) => FASES.find((x) => x.clave === f) ?? FASES[2];

export type Indice = {
  desde: number;
  hasta: number;
  cultivos: { clave: string; nombre: string; deptos: number; desde: number; hasta: number; ha: number }[];
  enso: Record<string, { oni: number; fase: Fase }>;
};
/** Por campaña desde `desde`: rinde y esperable (kg/ha), hectáreas sembradas y cosechadas. */
export type SerieDepto = { r: (number | null)[]; e: (number | null)[]; s: (number | null)[]; c: (number | null)[] };
export type RindesCultivo = { desde: number; deptos: Record<string, SerieDepto> };
export type PropsDepto = { id: string; nombre: string; provincia: string };
export type CapaDeptos = FeatureCollection<Polygon | MultiPolygon, PropsDepto>;

export type ClimaPunto = { desde: string; hoy: string; faltantes: number; pp: number[]; et0: number[]; tn: number[]; tx: number[] };

const guardados = new Map<string, Promise<unknown>>();
/** Baja un JSON una sola vez por sesión; si falla, el próximo pedido reintenta. */
export function traer<T>(url: string): Promise<T> {
  let p = guardados.get(url);
  if (!p) {
    p = fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `Error ${r.status}`);
      return r.json();
    });
    guardados.set(url, p);
    p.catch(() => guardados.delete(url));
  }
  return p as Promise<T>;
}

export const campaniaTexto = (a: number) => `${a}/${String(a + 1).slice(2)}`;
export const num = (x: number | null | undefined, d = 0) =>
  x == null || !Number.isFinite(x) ? "—" : x.toLocaleString("es-AR", { minimumFractionDigits: d, maximumFractionDigits: d });
export function pct(x: number | null | undefined, d = 0) {
  if (x == null || !Number.isFinite(x)) return "—";
  const texto = num(Math.abs(x), d);
  const signo = /[1-9]/.test(texto) ? (x > 0 ? "+" : "−") : ""; // un cero redondeado va sin signo
  return `${signo}${texto} %`;
}

function enAnillo(x: number, y: number, a: number[][]) {
  let d = false;
  for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
    if (a[i][1] > y !== a[j][1] > y && x < ((a[j][0] - a[i][0]) * (y - a[i][1])) / (a[j][1] - a[i][1]) + a[i][0]) d = !d;
  }
  return d;
}
export function deptoEn(capa: CapaDeptos, lat: number, lon: number): PropsDepto | null {
  for (const f of capa.features) {
    const ps = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    if (ps.some((p) => enAnillo(lon, lat, p[0]) && !p.slice(1).some((h) => enAnillo(lon, lat, h)))) return f.properties;
  }
  return null;
}

export type SueloPunto = { au: number; fuente: 1 | 2 | 3 };
export const FUENTE_SUELO: Record<number, string> = {
  1: "publicada en la carta de suelos de Córdoba",
  2: "calculada con la serie de la carta de suelos y perfiles del INTA",
  3: "aproximada por textura, mapa de suelos a escala gruesa",
};
/** Agua útil a 1 m en el punto, de la grilla de 250 m. null si no hay dato. */
export async function sueloEn(lat: number, lon: number): Promise<SueloPunto | null> {
  const n = Math.ceil(lat);
  const o = Math.floor(lon);
  const r = await fetch(`/datos/suelo/${n}_${o}.bin`);
  if (!r.ok || !r.body) return null;
  const b = new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  const v = b[Math.min(399, Math.floor((n - lat) * 400)) * 400 + Math.min(399, Math.floor((lon - o) * 400))];
  return v ? { au: (v % 64) * 5, fuente: Math.floor(v / 64) as 1 | 2 | 3 } : null;
}
