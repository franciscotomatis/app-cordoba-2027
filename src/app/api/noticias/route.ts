import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Eventos de las noticias de los últimos días como GeoJSON. Las notas que
 * cuentan lo mismo en el mismo lugar se juntan en un solo punto con todas sus
 * fuentes (cuando pega un granizo fuerte salen diez notas iguales).
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const dias = Math.min(30, Math.max(1, Number(searchParams.get("dias")) || 7));

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const { data, error } = await supabase
    .from("noticia_evento")
    .select("enlace,titulo,medio,publicada_en,fecha_evento,tipo,severidad,resumen,lugar,provincia,precision,lat,lon")
    .gte("publicada_en", new Date(Date.now() - dias * 86400_000).toISOString())
    .order("publicada_en", { ascending: false })
    .limit(2000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  type Fila = NonNullable<typeof data>[number];
  const grupos = new Map<string, Fila[]>();
  for (const f of data ?? []) {
    const dia = f.fecha_evento ?? f.publicada_en.slice(0, 10);
    const clave = `${f.lugar}|${f.provincia}|${f.tipo}|${dia}`;
    grupos.set(clave, [...(grupos.get(clave) ?? []), f]);
  }

  const features = [...grupos.values()].map((filas) => {
    const p = filas[0];
    return {
      type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates: [p.lon, p.lat] },
      properties: {
        tipo: p.tipo,
        severidad: Math.max(...filas.map((f) => f.severidad)),
        lugar: p.lugar,
        provincia: p.provincia,
        precision: p.precision,
        fecha: p.fecha_evento ?? p.publicada_en.slice(0, 10),
        resumen: p.resumen,
        notas: filas.slice(0, 6).map((f) => ({ titulo: f.titulo, medio: f.medio, enlace: f.enlace })),
        total_notas: filas.length,
      },
    };
  });

  return NextResponse.json({ type: "FeatureCollection", features });
}
