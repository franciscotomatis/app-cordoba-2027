import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import type { ClimaCampania, DiaCampania, DiaPronostico } from "@/lib/riesgo/clima";

/**
 * Clima de la campaña en curso de un lote de Riesgo de lote.
 *
 * Fuente: Open-Meteo. El pasado sale del reanálisis ERA5-Land, tanto para la campaña como
 * para lo normal (las 30 campañas anteriores): con la misma fuente, la diferencia entre ambas
 * no arrastra el sesgo entre productos. Los últimos días, que el reanálisis todavía no
 * publicó, y el pronóstico a 16 días salen del modelo de pronóstico de Open-Meteo.
 *
 * La campaña agrícola arranca el 1 de julio.
 */

export const maxDuration = 60;

const ZONA = "America/Argentina/Cordoba";
const CAMPANIAS_NORMAL = 30;
const DIA = 864e5;

type Diario = {
  time: string[];
  precipitation_sum: (number | null)[];
  et0_fao_evapotranspiration: (number | null)[];
  temperature_2m_min: (number | null)[];
  temperature_2m_max: (number | null)[];
};

async function bajar(url: string, revalidar: number): Promise<Diario> {
  const r = await fetch(url, { next: { revalidate: revalidar }, signal: AbortSignal.timeout(40000) });
  if (!r.ok) throw new Error(`Open-Meteo respondió ${r.status}`);
  const d = (await r.json()) as { daily?: Diario };
  if (!d.daily) throw new Error("Open-Meteo no devolvió datos diarios");
  return d.daily;
}

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const utc = (s: string) => Date.parse(s + "T00:00:00Z");
const r1 = (x: number) => Math.round(x * 10) / 10;

function percentil(v: number[], p: number) {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const a = Math.floor(i);
  return s[a] + (s[Math.min(a + 1, s.length - 1)] - s[a]) * (i - a);
}

export async function GET(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });

  // El lote se lee con RLS: si el usuario no lo ve, tampoco ve su clima.
  const id = new URL(req.url).searchParams.get("lote") ?? "";
  const { data: lote } = await supabase.from("rl_lote_vista").select("geojson").eq("id", id).maybeSingle();
  if (!lote) return NextResponse.json({ error: "Lote no encontrado" }, { status: 404 });

  // Centro del lote, redondeado a 0,05° (~5 km, menor que la celda del reanálisis): los lotes
  // vecinos comparten la consulta guardada.
  const coords = (lote.geojson as GeoJSON.MultiPolygon).coordinates.flat(2);
  const lon = Math.round((coords.reduce((a, c) => a + c[0], 0) / coords.length) * 20) / 20;
  const lat = Math.round((coords.reduce((a, c) => a + c[1], 0) / coords.length) * 20) / 20;

  const hoy = new Date(Date.now() - 3 * 3600e3); // hora argentina
  const anioCampania = hoy.getUTCMonth() >= 6 ? hoy.getUTCFullYear() : hoy.getUTCFullYear() - 1;
  const inicio = `${anioCampania}-07-01`;
  const hoyIso = iso(hoy.getTime());
  const finArchivo = iso(hoy.getTime() - 6 * DIA);
  const variables = "precipitation_sum,et0_fao_evapotranspiration,temperature_2m_min,temperature_2m_max";
  const base = `latitude=${lat}&longitude=${lon}&daily=${variables}&timezone=${encodeURIComponent(ZONA)}`;

  try {
    const [archivo, pronostico] = await Promise.all([
      bajar(
        `https://archive-api.open-meteo.com/v1/archive?${base}&start_date=${anioCampania - CAMPANIAS_NORMAL}-07-01&end_date=${finArchivo}`,
        12 * 3600,
      ),
      bajar(`https://api.open-meteo.com/v1/forecast?${base}&past_days=14&forecast_days=16`, 3 * 3600),
    ]);

    // Día a día: el reanálisis manda; donde todavía no hay, el modelo de pronóstico.
    const dias = new Map<string, { pp: number; et0: number; tmin: number | null; tmax: number | null; fuente: "archivo" | "modelo" }>();
    const cargar = (d: Diario, fuente: "archivo" | "modelo") =>
      d.time.forEach((t, i) => {
        if (fuente === "modelo" && dias.has(t)) return;
        if (d.precipitation_sum[i] == null) return;
        dias.set(t, {
          pp: d.precipitation_sum[i] ?? 0,
          et0: d.et0_fao_evapotranspiration[i] ?? 0,
          tmin: d.temperature_2m_min[i],
          tmax: d.temperature_2m_max[i],
          fuente,
        });
      });
    cargar(archivo, "archivo");
    cargar(pronostico, "modelo");

    // Acumulados de cada campaña anterior, por día de campaña (0 = 1 de julio).
    const kHoy = Math.round((utc(hoyIso) - utc(inicio)) / DIA);
    const largo = kHoy + 16;
    const normalPp: number[][] = Array.from({ length: largo + 1 }, () => []);
    const normalBal: number[][] = Array.from({ length: largo + 1 }, () => []);
    const normalMes = new Map<number, number[]>();
    const heladasNormal: number[] = [];
    for (let c = anioCampania - CAMPANIAS_NORMAL; c < anioCampania; c++) {
      let pp = 0;
      let bal = 0;
      let heladas = 0;
      const t0 = utc(`${c}-07-01`);
      const porMes = new Map<number, number>();
      for (let k = 0; k <= largo; k++) {
        const t = iso(t0 + k * DIA);
        const d = dias.get(t);
        if (!d) break;
        pp += d.pp;
        bal += d.pp - d.et0;
        if (k <= kHoy && d.tmin != null && d.tmin < 0) heladas++;
        normalPp[k].push(pp);
        normalBal[k].push(bal);
        // Por mes, solo hasta la fecha de hoy: el mes en curso se compara contra los mismos días.
        if (k <= kHoy) {
          const m = +t.slice(5, 7);
          porMes.set(m, (porMes.get(m) ?? 0) + d.pp);
        }
      }
      heladasNormal.push(heladas);
      porMes.forEach((v, m) => normalMes.set(m, [...(normalMes.get(m) ?? []), v]));
    }

    // Campaña actual hasta hoy y pronóstico desde mañana.
    const serie: DiaCampania[] = [];
    let pp = 0;
    let bal = 0;
    let heladas = 0;
    let ppPron: number | null = null;
    const mesActual = new Map<number, number>();
    for (let k = 0; k <= largo; k++) {
      const t = iso(utc(inicio) + k * DIA);
      const d = dias.get(t);
      const futuro = t > hoyIso;
      if (d) {
        if (!futuro) {
          pp += d.pp;
          bal += d.pp - d.et0;
          if (d.tmin != null && d.tmin < 0) heladas++;
          const m = +t.slice(5, 7);
          mesActual.set(m, (mesActual.get(m) ?? 0) + d.pp);
        } else {
          ppPron = (ppPron ?? pp) + d.pp;
        }
      }
      const n = normalPp[k];
      serie.push({
        fecha: t,
        pp: futuro ? null : r1(pp),
        ppPronostico: futuro ? (ppPron == null ? null : r1(ppPron)) : t === hoyIso ? r1(pp) : null,
        normal: n.length ? r1(percentil(n, 0.5)) : null,
        p10: n.length ? r1(percentil(n, 0.1)) : null,
        p90: n.length ? r1(percentil(n, 0.9)) : null,
        balance: futuro ? null : r1(bal),
        balanceNormal: normalBal[k].length ? r1(percentil(normalBal[k], 0.5)) : null,
      });
    }

    const normalHoy = percentil(normalPp[kHoy] ?? [], 0.5);
    const posicion = (normalPp[kHoy] ?? []).filter((v) => v < pp).length;

    // Últimos 30 días frente a los mismos 30 días de cada campaña anterior.
    const suma = (desde: number, hasta: number) => {
      let total = 0;
      for (let t = desde; t <= hasta; t += DIA) total += dias.get(iso(t))?.pp ?? 0;
      return total;
    };
    const t30 = utc(hoyIso);
    const lluvia30 = suma(t30 - 29 * DIA, t30);
    const normal30 = percentil(
      Array.from({ length: CAMPANIAS_NORMAL }, (_, i) => {
        const fin = utc(`${anioCampania - CAMPANIAS_NORMAL + i}-07-01`) + kHoy * DIA;
        return suma(fin - 29 * DIA, fin);
      }),
      0.5,
    );

    // Racha actual sin lluvias de al menos 5 mm.
    let racha = 0;
    for (let t = t30; t >= utc(inicio); t -= DIA) {
      const d = dias.get(iso(t));
      if (!d || d.pp >= 5) break;
      racha++;
    }

    const pron: DiaPronostico[] = pronostico.time
      .map((t, i) => ({
        fecha: t,
        pp: r1(pronostico.precipitation_sum[i] ?? 0),
        tmin: pronostico.temperature_2m_min[i],
        tmax: pronostico.temperature_2m_max[i],
      }))
      .filter((d) => d.fecha > hoyIso);

    const meses = [7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6];
    const mensual = meses
      .filter((m) => normalMes.has(m))
      .map((m) => ({
        mes: m,
        actual: mesActual.has(m) ? r1(mesActual.get(m)!) : null,
        normal: r1(percentil(normalMes.get(m)!, 0.5)),
      }))
      .filter((x, i, a) => x.actual != null || a.slice(0, i).every((y) => y.actual != null));

    const resultado: ClimaCampania = {
      campania: `${anioCampania}/${String(anioCampania + 1).slice(2)}`,
      inicio,
      hoy: hoyIso,
      ultimoArchivo: finArchivo,
      lat,
      lon,
      lluvia: r1(pp),
      normal: r1(normalHoy),
      anomaliaPct: normalHoy ? Math.round(((pp - normalHoy) / normalHoy) * 100) : null,
      posicion,
      campaniasNormal: CAMPANIAS_NORMAL,
      lluvia30: r1(lluvia30),
      normal30: r1(normal30),
      balance: r1(bal),
      balanceNormal: r1(percentil(normalBal[kHoy] ?? [], 0.5)),
      diasSinLluvia: racha,
      heladas,
      heladasNormal: Math.round(percentil(heladasNormal, 0.5)),
      pronostico16: r1(pron.reduce((a, d) => a + d.pp, 0)),
      serie,
      mensual,
      pronostico: pron,
    };
    return NextResponse.json(resultado);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
