import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { clienteDeServicio } from "@/lib/supabase/servicio";
import { hayCredenciales, serieNdvi } from "@/lib/copernicus";
import { CAMPANIA } from "@/lib/campania";
import type { Geometry } from "geojson";

/**
 * Serie de NDVI del lote para la campaña.
 *
 * Copernicus cobra por píxel procesado y por tramo de tiempo, así que la serie
 * se pide lo menos posible: la campaña entera una sola vez, y después solo las
 * pasadas nuevas. Terminada la campaña, la serie queda fija y no se vuelve a
 * pedir nunca más.
 */

// Receta de la serie. Al subirla, cada lote rehace su serie completa la próxima
// vez que se abre. La 2 alinea la serie a la campaña, la pide incremental y baja
// la resolución.
const VERSION_SERIE = 2;

// Sentinel-2 pasa cada 5 días: revisar más seguido que cada 3 no trae nada nuevo.
const REVISAR_CADA_MS = 3 * 86_400_000;

// Las pasadas se publican con algunos días de atraso: al actualizar se vuelven a
// pedir los últimos tramos por si llegó alguna tarde.
const SOLAPE_DIAS = 10;

// Cerrada la campaña se sigue revisando dos semanas más por las pasadas de los
// últimos días que se publiquen tarde. Después la serie es definitiva.
const MARGEN_CIERRE_DIAS = 15;

const TRAMO_DIAS = 5;

const iso = (d: Date) => d.toISOString().slice(0, 10);

const sumarDias = (fecha: string, dias: number) => {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return iso(d);
};

/**
 * Inicio del tramo de 5 días que contiene "fecha", contando desde el arranque
 * de la campaña. Los pedidos incrementales tienen que caer en la misma grilla
 * que la serie completa: si no, la misma pasada queda registrada con dos fechas
 * distintas y el gráfico muestra puntos repetidos.
 */
function inicioDeTramo(fecha: string) {
  const base = new Date(`${CAMPANIA.desde}T00:00:00Z`).getTime();
  const dias = Math.floor((new Date(`${fecha}T00:00:00Z`).getTime() - base) / 86_400_000);
  const tramos = Math.max(0, Math.floor(dias / TRAMO_DIAS));
  return sumarDias(CAMPANIA.desde, tramos * TRAMO_DIAS);
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ loteId: string }> }
) {
  const { loteId } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  // Se lee con RLS: si el usuario no ve el lote, tampoco su NDVI.
  const { data: lote } = await supabase
    .from("lotes_mapa")
    .select("geometry")
    .eq("id", loteId)
    .maybeSingle();

  if (!lote?.geometry) {
    return NextResponse.json({ error: "Lote sin geometría" }, { status: 404 });
  }

  // La caché la escribe el servidor: el permiso ya se validó al leer el lote.
  const cache = clienteDeServicio() ?? supabase;

  const ayer = new Date();
  ayer.setDate(ayer.getDate() - 1);
  const fin = iso(ayer) < CAMPANIA.hasta ? iso(ayer) : CAMPANIA.hasta;

  const { data: consulta } = await supabase
    .from("ndvi_consulta")
    .select("consultado_en, desde, hasta, fechas, version, validos_referencia")
    .eq("lote_id", loteId)
    .maybeSingle();

  // Qué hay que pedirle a Copernicus:
  //   sin serie, receta vieja u otra campaña   → la campaña entera
  //   campaña cerrada y ya pedida hasta el fin → nada, es definitiva
  //   pasaron 3 días desde la última revisión  → solo las pasadas nuevas
  const rehacer =
    !consulta ||
    (consulta.version ?? 1) < VERSION_SERIE ||
    consulta.desde !== CAMPANIA.desde;

  const definitiva =
    !rehacer &&
    consulta.hasta >= CAMPANIA.hasta &&
    iso(new Date(consulta.consultado_en)) >= sumarDias(CAMPANIA.hasta, MARGEN_CIERRE_DIAS);

  const toca =
    !rehacer &&
    !definitiva &&
    Date.now() - new Date(consulta.consultado_en).getTime() > REVISAR_CADA_MS;

  const pedido = rehacer
    ? { desde: CAMPANIA.desde, completo: true }
    : toca
      ? { desde: inicioDeTramo(sumarDias(consulta.hasta, -SOLAPE_DIAS)), completo: false }
      : null;

  let avisoFuente: string | null = null;

  if (pedido && pedido.desde <= fin) {
    if (!hayCredenciales()) {
      avisoFuente =
        "Falta configurar las credenciales de Copernicus (COPERNICUS_CLIENT_ID y COPERNICUS_CLIENT_SECRET).";
    } else {
      try {
        const { puntos, maximoValidos, diagnostico } = await serieNdvi(
          lote.geometry as Geometry,
          pedido.desde,
          fin,
          pedido.completo ? 0 : (consulta?.validos_referencia ?? 0)
        );

        if (pedido.completo && puntos.length === 0) {
          avisoFuente =
            diagnostico.conError > 0
              ? `Copernicus no pudo procesar ${diagnostico.conError} de ${diagnostico.intervalos} períodos (${diagnostico.motivos.join(", ")}).`
              : diagnostico.descartadosPorNubes > 0
                ? `Las ${diagnostico.descartadosPorNubes} pasadas del período tenían demasiadas nubes sobre el lote (cobertura observada: ${diagnostico.coberturas.join(", ")}).`
                : "Sentinel-2 no devolvió imágenes útiles para este lote en el período.";
        }

        if (puntos.length > 0) {
          // Al rehacer la serie entera se borra la anterior: armada sobre otra
          // grilla de tramos o de otra campaña, sus fechas quedarían mezcladas
          // con las nuevas.
          if (pedido.completo) {
            await cache.from("ndvi_lote").delete().eq("lote_id", loteId);
          }
          await cache.from("ndvi_lote").upsert(
            puntos.map((p) => ({
              lote_id: loteId,
              fecha: p.fecha,
              ndvi: p.ndvi,
              nubosidad: 1 - p.cobertura,
            })),
            { onConflict: "lote_id,fecha" }
          );
        }

        await cache.from("ndvi_consulta").upsert(
          {
            lote_id: loteId,
            desde: CAMPANIA.desde,
            hasta: fin,
            consultado_en: new Date().toISOString(),
            fechas: pedido.completo ? puntos.length : (consulta?.fechas ?? 0) + puntos.length,
            version: VERSION_SERIE,
            validos_referencia: pedido.completo
              ? maximoValidos
              : Math.max(consulta?.validos_referencia ?? 0, maximoValidos),
            error: null,
          },
          { onConflict: "lote_id" }
        );
      } catch (e) {
        avisoFuente = (e as Error).message;
        // Se registra el intento sin mover lo ya pedido: si la serie estaba por
        // rehacerse, se vuelve a intentar la próxima vez; si era una
        // actualización, espera los 3 días de siempre.
        await cache.from("ndvi_consulta").upsert(
          {
            lote_id: loteId,
            desde: consulta?.desde ?? CAMPANIA.desde,
            hasta: consulta?.hasta ?? CAMPANIA.desde,
            consultado_en: new Date().toISOString(),
            fechas: consulta?.fechas ?? 0,
            version: consulta?.version ?? 1,
            validos_referencia: consulta?.validos_referencia ?? null,
            error: avisoFuente,
          },
          { onConflict: "lote_id" }
        );
      }
    }
  }

  const { data: serie } = await supabase
    .from("ndvi_lote")
    .select("fecha, ndvi, nubosidad")
    .eq("lote_id", loteId)
    .gte("fecha", CAMPANIA.desde)
    .lte("fecha", CAMPANIA.hasta)
    .order("fecha");

  const valores = (serie ?? []).map((p) => Number(p.ndvi));

  return NextResponse.json({
    serie: (serie ?? []).map((p) => ({
      fecha: p.fecha,
      ndvi: Number(p.ndvi),
      nubosidad: p.nubosidad === null ? null : Number(p.nubosidad),
    })),
    resumen: valores.length
      ? {
          desde: serie![0].fecha,
          hasta: serie![serie!.length - 1].fecha,
          fechas: valores.length,
          maximo: Math.max(...valores),
          ultimo: valores[valores.length - 1],
        }
      : null,
    aviso: avisoFuente,
    fuente: "Sentinel-2 L2A · Copernicus Data Space Ecosystem",
  });
}
