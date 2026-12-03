import Anthropic from "@anthropic-ai/sdk";
import { betaJSONSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/beta/json-schema";

/**
 * Noticias de tiempo severo para la capa del mapa, en tres pasos:
 *
 * 1. Titulares: búsquedas fijas en Google Noticias (RSS, Argentina, últimas
 *    48 h). Solo se usa el titular y el medio: el texto completo no hace falta
 *    para saber qué pasó y dónde, y Google no da el enlace directo a la nota.
 * 2. Claude lee la lista y se queda con los que cuentan un evento que YA
 *    ocurrió (descarta pronósticos, alertas y notas de color), con tipo,
 *    gravedad y las localidades afectadas.
 * 3. Georef (API oficial de nombres geográficos de Argentina) ubica cada lugar:
 *    localidad; si no aparece, departamento; si no, provincia. Si la nota no
 *    nombra un lugar, se usa la ciudad del medio, marcado como "medio".
 */

const BUSQUEDAS = [
  "granizo",
  "granizada",
  "caída de piedra cultivos",
  "temporal viento daños",
  "ráfagas voladura techos",
  "tormenta daños campo",
  "tornado",
  "heladas cultivos daños",
  "inundación campos anegados",
  "productores daños tormenta",
];

const MODELO = "claude-opus-5-5";
const TITULARES_POR_CONSULTA = 50; // tandas chicas en paralelo: la corrida entera tarda menos
const GEOREF = "https://apis.datos.gob.ar/georef/api";

export type Titular = {
  enlace: string;
  titulo: string;
  medio: string | null;
  dominio: string | null;
  publicada: string; // ISO
};

export type TipoEvento =
  | "granizo"
  | "viento"
  | "tormenta"
  | "helada"
  | "inundacion"
  | "tornado"
  | "sequia"
  | "incendio"
  | "otro";

export type EventoUbicado = {
  enlace: string;
  titulo: string;
  medio: string | null;
  publicada_en: string;
  fecha_evento: string | null;
  tipo: TipoEvento;
  severidad: number;
  resumen: string;
  lugar: string;
  provincia: string | null;
  precision: "localidad" | "departamento" | "provincia" | "medio";
  lat: number;
  lon: number;
};

const desescapar = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();

const normalizar = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Titulares de las últimas `horas` horas, sin repetidos (el mismo título en varias búsquedas). */
export async function buscarTitulares(horas = 48): Promise<Titular[]> {
  const desde = Date.now() - horas * 3600_000;
  const vistos = new Set<string>();
  const salida: Titular[] = [];

  const respuestas = await Promise.all(
    BUSQUEDAS.map((q) =>
      fetch(
        `https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:2d`)}&hl=es-419&gl=AR&ceid=AR:es-419`,
        { headers: { "User-Agent": "Mozilla/5.0 (Multirriesgo)" } }
      )
        .then((r) => (r.ok ? r.text() : ""))
        .catch(() => "")
    )
  );

  for (const xml of respuestas) {
    for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const campo = (n: string) => desescapar(item.match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`))?.[1] ?? "");
      const medio = campo("source") || null;
      const dominio = item.match(/<source url="([^"]+)"/)?.[1]?.replace(/^https?:\/\//, "") ?? null;
      // Google agrega " - Medio" al final del título.
      let titulo = campo("title");
      if (medio && titulo.endsWith(` - ${medio}`)) titulo = titulo.slice(0, -(medio.length + 3));
      const publicada = new Date(campo("pubDate"));
      const enlace = campo("link");
      if (!titulo || !enlace || isNaN(publicada.getTime()) || publicada.getTime() < desde) continue;
      const clave = normalizar(titulo);
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      salida.push({ enlace, titulo, medio, dominio, publicada: publicada.toISOString() });
    }
  }
  return salida.sort((a, b) => b.publicada.localeCompare(a.publicada));
}

const ESQUEMA = {
  type: "object",
  properties: {
    eventos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          noticia: { type: "integer", description: "Número del titular en la lista" },
          tipo: {
            type: "string",
            enum: ["granizo", "viento", "tormenta", "helada", "inundacion", "tornado", "sequia", "incendio", "otro"],
          },
          severidad: { type: "integer", enum: [1, 2, 3] },
          fecha_evento: { type: "string", description: "AAAA-MM-DD, o vacío si no se puede saber" },
          resumen: { type: "string", description: "Una oración, máximo 140 caracteres" },
          lugares: {
            type: "array",
            items: {
              type: "object",
              properties: {
                nombre: { type: "string" },
                nivel: { type: "string", enum: ["localidad", "departamento", "provincia"] },
                provincia: { type: "string" },
              },
              required: ["nombre", "nivel", "provincia"],
              additionalProperties: false,
            },
          },
          ciudad_medio: { type: "string", description: "Ciudad donde se edita el medio, o vacío" },
          provincia_medio: { type: "string" },
        },
        required: [
          "noticia",
          "tipo",
          "severidad",
          "fecha_evento",
          "resumen",
          "lugares",
          "ciudad_medio",
          "provincia_medio",
        ],
        additionalProperties: false,
      },
    },
  },
  required: ["eventos"],
  additionalProperties: false,
} as const;

const SISTEMA = `Leés titulares de noticias argentinas para una aseguradora agrícola que quiere marcar en un mapa dónde hubo tiempo severo.

Devolvé solo los titulares que informan un evento de tiempo que YA OCURRIÓ en Argentina y causó o pudo causar daños: granizo, viento fuerte o voladuras, tormentas severas, tornados, heladas, inundaciones o anegamientos, sequía, incendios rurales. Descartá pronósticos, alertas a futuro ("se esperan", "alerta amarilla para hoy"), consejos, notas sobre otros países y noticias que solo usan esas palabras en otro sentido.

Para cada evento:
- tipo: el fenómeno principal (granizo gana sobre tormenta si lo menciona).
- severidad: 1 leve o sin daños claros; 2 daños moderados (árboles caídos, cortes de luz, algunos cultivos); 3 graves (cultivos perdidos, piedra grande, techos volados, evacuados, víctimas).
- fecha_evento: la fecha en que pasó, deducida del titular y de la fecha de publicación; vacío si no se puede saber.
- resumen: una oración en español rioplatense, sin repetir el titular textual.
- lugares: cada localidad, departamento o provincia afectada que nombre el titular, con su provincia. Si nombra una localidad, no agregues también su provincia. Si solo nombra una provincia ("granizo en San Juan", "temporal en Mendoza"), cargala con nivel provincia: no la confundas con la ciudad capital. Si el medio es local y el titular habla de "la zona" o "el departamento" sin nombrarlo, usá la localidad del medio como lugar de nivel localidad. Dejá la lista vacía solo si no hay ninguna pista de dónde pasó.
- ciudad_medio y provincia_medio: dónde se edita el medio, si lo sabés por el nombre o el dominio (por ejemplo "La Voz del Interior" es Córdoba, Córdoba; "Puntal" es Río Cuarto, Córdoba). Vacío si es un medio nacional o no lo sabés.

Si un mismo evento aparece en varios titulares, devolvelo en cada uno: la deduplicación se hace después.`;

/** Claude elige los titulares que cuentan un evento y extrae tipo, gravedad y lugares. */
export async function interpretar(titulares: Titular[], cliente = new Anthropic()) {
  const tandas: Titular[][] = [];
  for (let i = 0; i < titulares.length; i += TITULARES_POR_CONSULTA) {
    tandas.push(titulares.slice(i, i + TITULARES_POR_CONSULTA));
  }

  const resultados = await Promise.all(
    tandas.map(async (tanda, t) => {
      const lista = tanda
        .map(
          (n, i) =>
            `[${i}] ${n.titulo} | ${n.medio ?? "?"}${n.dominio ? ` (${n.dominio})` : ""} | publicado ${n.publicada.slice(0, 10)}`
        )
        .join("\n");

      const respuesta = await cliente.beta.messages.parse({
        model: MODELO,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low", format: betaJSONSchemaOutputFormat(ESQUEMA) },
        system: SISTEMA,
        messages: [{ role: "user", content: `Titulares:\n${lista}` }],
      });

      if (respuesta.stop_reason === "refusal" || !respuesta.parsed_output) {
        console.warn(`noticias: la tanda ${t} no devolvió eventos (${respuesta.stop_reason})`);
        return [];
      }
      return respuesta.parsed_output.eventos
        .filter((e) => tanda[e.noticia])
        .map((e) => ({ ...e, titular: tanda[e.noticia] }));
    })
  );
  return resultados.flat();
}

type Punto = { lat: number; lon: number; nombre: string; provincia: string | null };

async function georef(
  recurso: "localidades" | "departamentos" | "provincias",
  nombre: string,
  provincia: string
): Promise<Punto | null> {
  // Las provincias no tienen el campo provincia.nombre: pedirlo hace que Georef rechace la consulta.
  const campos = recurso === "provincias" ? "nombre,centroide" : "nombre,centroide,provincia.nombre";
  const p = new URLSearchParams({ nombre, max: "1", campos });
  if (provincia && recurso !== "provincias") p.set("provincia", provincia);
  try {
    const r = await fetch(`${GEOREF}/${recurso}?${p}`);
    if (!r.ok) return null;
    const d = await r.json();
    const f = d[recurso]?.[0];
    if (!f?.centroide) return null;
    return {
      lat: f.centroide.lat,
      lon: f.centroide.lon,
      nombre: f.nombre,
      provincia: f.provincia?.nombre ?? (recurso === "provincias" ? f.nombre : null),
    };
  } catch {
    return null;
  }
}

/** Ubica cada lugar de cada evento. Los pedidos repetidos se resuelven una sola vez. */
export async function ubicar(eventos: Awaited<ReturnType<typeof interpretar>>): Promise<EventoUbicado[]> {
  const memo = new Map<string, Promise<Punto | null>>();
  const buscar = (nivel: "localidades" | "departamentos" | "provincias", nombre: string, prov: string) => {
    const clave = `${nivel}|${normalizar(nombre)}|${normalizar(prov)}`;
    if (!memo.has(clave)) memo.set(clave, georef(nivel, nombre, prov));
    return memo.get(clave)!;
  };

  const salida: EventoUbicado[] = [];
  for (const e of eventos) {
    const base = {
      enlace: e.titular.enlace,
      titulo: e.titular.titulo,
      medio: e.titular.medio,
      publicada_en: e.titular.publicada,
      fecha_evento: /^\d{4}-\d{2}-\d{2}$/.test(e.fecha_evento) ? e.fecha_evento : null,
      tipo: e.tipo,
      severidad: Math.min(3, Math.max(1, e.severidad)),
      resumen: e.resumen.slice(0, 200),
    };

    const puntos: { p: Punto; precision: EventoUbicado["precision"] }[] = [];
    for (const l of e.lugares) {
      let p: Punto | null = null;
      let precision: EventoUbicado["precision"] = "provincia";
      if (l.nivel === "localidad") {
        p = await buscar("localidades", l.nombre, l.provincia);
        precision = "localidad";
      }
      if (!p && l.nivel !== "provincia") {
        p = await buscar("departamentos", l.nombre, l.provincia);
        precision = "departamento";
      }
      if (!p) {
        p = await buscar("provincias", l.nivel === "provincia" ? l.nombre : l.provincia, "");
        precision = "provincia";
      }
      if (p) puntos.push({ p, precision });
    }
    if (puntos.length === 0 && e.ciudad_medio) {
      const p = await buscar("localidades", e.ciudad_medio, e.provincia_medio);
      if (p) puntos.push({ p, precision: "medio" });
    }

    for (const { p, precision } of puntos) {
      salida.push({ ...base, lugar: p.nombre, provincia: p.provincia, precision, lat: p.lat, lon: p.lon });
    }
  }
  return salida;
}
