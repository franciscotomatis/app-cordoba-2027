// Datos para calibrar y validar: clima por celda (clima.bin), rindes oficiales y ensayos.
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { gunzipSync, inflateRawSync } from "node:zlib";
import type { Dia } from "../../src/lib/rindes/motor.ts";
import type { Clima } from "../../src/lib/rindes/simulacion.ts";

export const lee = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
const I = lee("../../src/lib/rindes/clima-indice.json");
const bin = openSync(new URL("./fuentes/clima.bin", import.meta.url), "r");
process.on("exit", () => closeSync(bin));
const cache = new Map<string, Clima | null>();

export function climaEn(lat: number, lon: number): Clima | null {
  const la = Math.round(lat * 10), lo = Math.round(lon * 10);
  const sub = (lat * 10 >= la ? 0 : 2) + (lon * 10 >= lo ? 1 : 0), k = `${la}_${lo}_${sub}`;
  if (cache.has(k)) return cache.get(k)!;
  const c = I.celdas[`${la}_${lo}`];
  if (!c) { cache.set(k, null); return null; }
  const z = Buffer.alloc(c[1]); readSync(bin, z, 0, c[1], c[0]);
  const b = inflateRawSync(z), n = I.dias, dias: Dia[] = new Array(n);
  for (let i = 0; i < n; i++) dias[i] = { tx: b[i] / 2 - 20, tn: b[n + i] / 2 - 20, et0: b[2 * n + i] / 20, pp: (b[(3 + sub) * n + i] / 10) ** 2 };
  const r = { desde: I.desde, dias }; cache.set(k, r); return r;
}

export type Depto = { id: string; prov: string; lat: number; lon: number; au: number; r: (number | null)[]; e: (number | null)[]; ha: number };
const CAPA = lee("../../public/datos/rindes/departamentos.json");
const AU = lee("../../public/datos/suelo/departamentos.json");
export const DESDE = 1969;

/** Punto interior: el vértice medio de la franja horizontal más ancha a la altura del centro. */
function interior(g: { type: string; coordinates: number[][][] | number[][][][] }) {
  const ps = (g.type === "Polygon" ? [g.coordinates] : g.coordinates) as number[][][][];
  const a = ps.map((p) => p[0]).reduce((x, y) => (y.length > x.length ? y : x));
  const ys = a.map((q) => q[1]), y = (Math.min(...ys) + Math.max(...ys)) / 2 + 1e-7, xs: number[] = [];
  for (let i = 0, j = a.length - 1; i < a.length; j = i++) if (a[i][1] > y !== a[j][1] > y) xs.push(((a[j][0] - a[i][0]) * (y - a[i][1])) / (a[j][1] - a[i][1]) + a[i][0]);
  xs.sort((p, q) => p - q);
  let m = 0, w = -1;
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > w) { w = xs[i + 1] - xs[i]; m = (xs[i] + xs[i + 1]) / 2; }
  return { lat: y, lon: m };
}

const teselas = new Map<string, Buffer | null>();
/** Agua útil (mm a 1 m) de la grilla de suelos en un punto. */
export function sueloEn(lat: number, lon: number): number | null {
  const n = Math.ceil(lat), o = Math.floor(lon), k = `${n}_${o}`;
  if (!teselas.has(k)) { const f = new URL(`../../public/datos/suelo/${k}.bin`, import.meta.url); teselas.set(k, existsSync(f) ? gunzipSync(readFileSync(f)) : null); }
  const v = teselas.get(k)?.[Math.min(399, Math.floor((n - lat) * 400)) * 400 + Math.min(399, Math.floor((lon - o) * 400))];
  return v ? (v % 64) * 5 : null;
}

const enAnillo = (x: number, y: number, a: number[][]) => {
  let d = false;
  for (let i = 0, j = a.length - 1; i < a.length; j = i++) if (a[i][1] > y !== a[j][1] > y && x < ((a[j][0] - a[i][0]) * (y - a[i][1])) / (a[j][1] - a[i][1]) + a[i][0]) d = !d;
  return d;
};
/** Hasta n puntos repartidos dentro del departamento, con clima y suelo cargados. */
export function puntosEn(id: string, n: number) {
  const g = CAPA.features.find((f: { properties: { id: string } }) => f.properties.id === id).geometry;
  const ps = (g.type === "Polygon" ? [g.coordinates] : g.coordinates) as number[][][][];
  const t = ps.flatMap((p) => p[0]), x0 = Math.min(...t.map((q) => q[0])), x1 = Math.max(...t.map((q) => q[0])), y0 = Math.min(...t.map((q) => q[1])), y1 = Math.max(...t.map((q) => q[1]));
  const r: { lat: number; lon: number; au: number }[] = [];
  // Sucesión de Halton: puntos parejos y siempre los mismos
  const halton = (i: number, b: number) => { let f = 1, v = 0; while (i > 0) { f /= b; v += f * (i % b); i = Math.floor(i / b); } return v; };
  for (let i = 1; i < 400 && r.length < n; i++) {
    const lon = x0 + halton(i, 2) * (x1 - x0), lat = y0 + halton(i, 3) * (y1 - y0);
    if (!ps.some((p) => enAnillo(lon, lat, p[0]))) continue;
    const au = sueloEn(lat, lon);
    if (au && climaEn(lat, lon)) r.push({ lat, lon, au });
  }
  return r;
}

export function deptos(cultivo: string, minHa: number): Depto[] {
  const d = lee(`../../public/datos/rindes/${cultivo}.json`).deptos;
  return CAPA.features.flatMap((f: { properties: { id: string; provincia: string }; geometry: never }) => {
    const v = d[f.properties.id];
    if (!v) return [];
    const u = v.s.slice(-15).filter((x: number | null) => x != null), ha = u.reduce((a: number, b: number) => a + b, 0) / 15;
    return ha >= minHa ? [{ id: f.properties.id, prov: f.properties.provincia, ...interior(f.geometry), au: AU[f.properties.id] ?? 140, r: v.r, e: v.e, ha }] : [];
  });
}
export type Ensayo = { c: string; s: string; lat: number; lon: number; prov: string; dep: string; loc: string; gm: string; r: number[] };
export const ensayos = (c: string): Ensayo[] => lee("./fuentes/ensayos.json").filter((e: Ensayo) => e.c === c);
