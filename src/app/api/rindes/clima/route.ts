import { inflateRawSync } from "node:zlib";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import indiceJson from "@/lib/rindes/clima-indice.json";
import type { ClimaPunto } from "@/lib/rindes/datos";

/**
 * Clima diario de un punto desde 1981 para el simulador de rindes.
 *
 * La historia sale del paquete propio (CHIRPS y ERA5-Land; lo arma procesos/rindes/empaquetar_clima.py
 * y vive en el release clima-v1): se lee solo la celda del punto con un pedido parcial. Desde donde
 * termina el paquete hasta hoy, y una semana de pronóstico, salen de Open-Meteo.
 */

export const maxDuration = 60;

const PAQUETE = "https://github.com/franciscotomatis/app-cordoba-2027/releases/download/clima-v1/clima.bin";
const DIAS_PRONOSTICO = 7;
const DIA = 864e5;
const indice = indiceJson as unknown as { desde: string; dias: number; celdas: Record<string, [number, number]> };

type Diario = Record<"time", string[]> & Record<string, (number | null)[]>;

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const utc = (s: string) => Date.parse(s + "T00:00:00Z");

async function openMeteo(url: string, revalidar: number): Promise<Diario> {
  const r = await fetch(url, { next: { revalidate: revalidar }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`Open-Meteo respondió ${r.status}`);
  return ((await r.json()) as { daily: Diario }).daily;
}

export async function GET(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });

  const q = new URL(req.url).searchParams;
  const lat = Number(q.get("lat") ?? NaN);
  const lon = Number(q.get("lon") ?? NaN);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return NextResponse.json({ error: "Falta el punto" }, { status: 400 });

  // Celda de 0,1° centrada en décimas
  const ila = Math.round(lat * 10);
  const ilo = Math.round(lon * 10);
  const celda = indice.celdas[`${ila}_${ilo}`];
  if (!celda) return NextResponse.json({ error: "Ese punto está fuera de la zona agrícola con clima cargado" }, { status: 404 });

  try {
    const variables = "precipitation_sum,et0_fao_evapotranspiration,temperature_2m_min,temperature_2m_max";
    const base = `latitude=${ila / 10}&longitude=${ilo / 10}&daily=${variables}&timezone=${encodeURIComponent("America/Argentina/Cordoba")}`;
    const hoy = iso(Date.now() - 3 * 3600e3);
    const sigue = iso(utc(indice.desde) + indice.dias * DIA);
    const finArchivo = iso(utc(hoy) - 6 * DIA);

    const [paquete, archivo, pronostico] = await Promise.all([
      fetch(PAQUETE, {
        headers: { Range: `bytes=${celda[0]}-${celda[0] + celda[1] - 1}` },
        cache: "no-store",
        signal: AbortSignal.timeout(30000),
      }),
      sigue <= finArchivo
        ? openMeteo(`https://archive-api.open-meteo.com/v1/archive?${base}&models=era5_seamless&start_date=${sigue}&end_date=${finArchivo}`, 12 * 3600)
        : null,
      openMeteo(`https://api.open-meteo.com/v1/forecast?${base}&past_days=14&forecast_days=${DIAS_PRONOSTICO + 1}`, 3 * 3600),
    ]);
    // 206 = llegó solo el pedazo pedido; con otro código habría que bajar el paquete entero
    if (paquete.status !== 206) throw new Error(`El paquete de clima respondió ${paquete.status}`);
    const b = inflateRawSync(Buffer.from(await paquete.arrayBuffer()));
    const n = indice.dias;
    if (b.length !== 7 * n) throw new Error("El paquete de clima no coincide con su índice");

    const sub = (lat * 10 >= ila ? 0 : 2) + (lon * 10 >= ilo ? 1 : 0); // subcelda de lluvia: NO, NE, SO, SE
    const tx: number[] = [];
    const tn: number[] = [];
    const et0: number[] = [];
    const pp: number[] = [];
    for (let i = 0; i < n; i++) {
      tx.push(b[i] / 2 - 20);
      tn.push(b[n + i] / 2 - 20);
      et0.push(b[2 * n + i] / 20);
      pp.push(Math.round((b[(3 + sub) * n + i] / 10) ** 2 * 10) / 10);
    }

    // Lo que falta hasta hoy y el pronóstico: manda el reanálisis; donde no llega, el modelo
    const dias = new Map<string, number[]>();
    for (const d of [archivo, pronostico]) {
      d?.time.forEach((t, i) => {
        const v = [d.precipitation_sum[i], d.et0_fao_evapotranspiration[i], d.temperature_2m_min[i], d.temperature_2m_max[i]];
        if (!dias.has(t) && v.every((x) => x != null)) dias.set(t, v as number[]);
      });
    }
    let faltantes = 0;
    for (let t = utc(sigue); t <= utc(hoy) + DIAS_PRONOSTICO * DIA; t += DIA) {
      let v = dias.get(iso(t));
      if (!v) {
        if (t > utc(hoy)) break;
        // Día sin dato: se repite el anterior, sin lluvia, y se avisa
        faltantes++;
        v = [0, et0[et0.length - 1], tn[tn.length - 1], tx[tx.length - 1]];
      }
      pp.push(v[0]);
      et0.push(v[1]);
      tn.push(v[2]);
      tx.push(v[3]);
    }
    const r: ClimaPunto = { desde: indice.desde, hoy, faltantes, pp, et0, tn, tx };
    return NextResponse.json(r, { headers: { "Cache-Control": "private, max-age=10800" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
