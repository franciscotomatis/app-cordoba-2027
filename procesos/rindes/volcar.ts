// Tabla de entrenamiento: por departamento y campaña, y por ensayo, lo simulado y lo que pasó en cada etapa.
// node --experimental-strip-types volcar.ts <cultivo>  →  fuentes/tabla_<cultivo>.json
import { writeFileSync } from "node:fs";
import { cultivoDe, siembraHabitual } from "../../src/lib/rindes/motor.ts";
import { campania, historia, media, sumaTermica } from "../../src/lib/rindes/simulacion.ts";
import { DESDE, climaEn, deptos, ensayos, lee } from "./base.ts";

const clave = process.argv[2], c = cultivoDe(clave);
const HA: Record<string, number> = { algodon: 3000, sorgo: 5000, girasol: 5000, "cebada-total": 5000, "trigo-total": 10000 };
const red = (x: number) => Math.round(x * 1000) / 1000;
const medias = (h: { rinde: number; reg: Float64Array }[]) => ({ s: media(h.map((x) => x.rinde)), reg: [...h[0].reg].map((_, i) => media(h.map((x) => x.reg[i]))) });
const D: unknown[] = [], E: unknown[] = [];
const oficial = lee(`../../public/datos/rindes/${clave}.json`).deptos;
for (const d of deptos(clave, HA[clave] ?? 15000)) {
  const cl = climaEn(d.lat, d.lon); if (!cl) continue;
  const mm = siembraHabitual(c, d.lat), h = historia(c, cl, mm, { au1m: d.au, aguaPct: null }, sumaTermica(c, cl, mm)), m = medias(h);
  if (!(m.s > 0)) continue;
  for (const x of h) {
    const r = d.r[x.anio - DESDE], e = d.e[x.anio - DESDE]; if (r == null || !e) continue;
    D.push([d.id, d.prov, red(d.lat), x.anio, red(r / e), red(x.rinde / m.s), ...[...x.reg].map((v, i) => red(v - m.reg[i])), Math.round(d.ha)]);
  }
}
for (const t of ensayos(clave)) {
  const cl = climaEn(t.lat, t.lon); if (!cl) continue;
  const mm = siembraHabitual(c, t.lat), tot = sumaTermica(c, cl, mm), su = { au1m: 150, aguaPct: null }, s = campania(c, cl, t.s, su, tot);
  if (!s) continue;
  const m = medias(historia(c, cl, mm, su, tot)), a = +t.s.slice(0, 4) - (+t.s.slice(5, 7) < 5 ? 1 : 0);
  E.push([t.loc, t.prov, red(t.lat), a, t.r, red(s.rinde / m.s), ...[...s.reg].map((v, i) => red(v - m.reg[i])), t.gm, t.s, oficial[t.dep]?.e[a - DESDE] ?? oficial[t.dep]?.e.findLast((v: number | null) => v != null) ?? null]);
}
writeFileSync(new URL(`./fuentes/tabla_${clave}.json`, import.meta.url), JSON.stringify({ D, E }));
console.log(clave, D.length, "filas de departamentos,", E.length, "ensayos");
