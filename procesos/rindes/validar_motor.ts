// Compara el motor con los rindes reales por departamento, campaña por campaña.
// node --experimental-strip-types procesos/rindes/validar_motor.ts [cultivo]
import { readFileSync } from "node:fs";
import { CULTIVOS, type Dia } from "../../src/lib/rindes/motor.ts";
import { correlacion, historia, media, percentil, sumaTermica, type Clima } from "../../src/lib/rindes/simulacion.ts";

const lee = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
const { desde, puntos } = lee("./fuentes/clima_prueba.json");
const enso = lee("../../public/datos/rindes/indice.json").enso;
const f = (x: number, d = 0) => x.toFixed(d);

for (const c of CULTIVOS.filter((c) => !process.argv[2] || c.clave === process.argv[2])) {
  const real = lee(`../../public/datos/rindes/${c.clave}.json`);
  const ids = Object.keys(puntos).filter((i) => real.deptos[i]?.s.slice(-10).reduce((a: number, b: number) => a + (b ?? 0), 0) > (c.clave === "algodon" ? 20000 : 100000));
  const rs: number[] = [], cvS: number[] = [], cvR: number[] = [], eM: number[] = [], eB: number[] = [], nivel: number[] = [], dur: number[] = [], pend: number[] = [];
  const fase: Record<string, number[]> = { nino: [], nina: [], neutro: [] };
  for (const id of ids) {
    const p = puntos[id];
    const clima: Clima = { desde, dias: p.pp.map((pp: number, i: number): Dia => ({ pp, et0: p.et0[i], tn: p.tn[i], tx: p.tx[i] })) };
    const total = sumaTermica(c, clima);
    const h = historia(c, clima, c.siembra, { au1m: 150, aguaPct: null }, total);
    const m = media(h.map((x) => x.rinde));
    const d = real.deptos[id];
    const par = h.map((x) => ({ a: x.anio, s: x.rinde / m, r: d.r[x.anio - real.desde] / d.e[x.anio - real.desde] })).filter((x) => x.r > 0 && isFinite(x.r));
    if (par.length < 12) continue;
    const S = par.map((x) => x.s), R = par.map((x) => x.r);
    const r = correlacion(S, R);
    const sd = (v: number[]) => Math.sqrt(media(v.map((x) => (x - media(v)) ** 2)));
    rs.push(r); cvS.push(sd(S)); cvR.push(sd(R)); pend.push((r * sd(R)) / sd(S));
    // error dejando fuera la campaña evaluada
    par.forEach((x, i) => {
      const o = par.filter((_, j) => j !== i);
      const so = o.map((q) => q.s), ro = o.map((q) => q.r), b = Math.max(0, (correlacion(so, ro) * sd(ro)) / sd(so));
      eM.push(Math.abs(media(ro) + b * (x.s - media(so)) - x.r) / x.r); eB.push(Math.abs(media(ro) - x.r) / x.r);
      fase[enso[x.a].fase].push(x.s - 1);
    });
    nivel.push(m / d.e.filter(Boolean).at(-1)); dur.push(total);
  }
  if (!rs.length) { console.log(c.clave, "sin datos"); continue; }
  const q = (v: number[]) => `${f(percentil(v, 0.1), 2)}/${f(percentil(v, 0.5), 2)}/${f(percentil(v, 0.9), 2)}`;
  console.log(`${c.clave.padEnd(13)} n ${rs.length} · r p10/50/90 ${q(rs)} · CV sim ${f(percentil(cvS, 0.5) * 100)}% real ${f(percentil(cvR, 0.5) * 100)}% · pendiente ${q(pend)} · error ${f(media(eM) * 100, 1)}% vs ${f(media(eB) * 100, 1)}% sin motor · nivel ${q(nivel)} · Niño ${f(media(fase.nino) * 100)}% Niña ${f(media(fase.nina) * 100)}%`);
}
