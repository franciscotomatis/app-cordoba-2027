import { NextResponse } from "next/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { buscarTitulares, interpretar, ubicar } from "@/lib/noticias";

/**
 * Pone al día la capa de noticias del tiempo. La ejecuta Vercel Cron una vez
 * por día (ver vercel.json); un administrador también puede dispararla a mano.
 *
 * Mira las últimas 48 h para no perder lo publicado justo antes de la corrida
 * anterior, pero solo le pasa a Claude los titulares que todavía no se
 * procesaron: correrla dos veces no gasta el doble.
 */

// Claude lee ~200 titulares en tandas paralelas: lleva más de un minuto.
export const maxDuration = 300;

export async function GET(request: Request) {
  const secreto = process.env.CRON_SECRET;
  const cabecera = request.headers.get("authorization");
  const esCron = Boolean(secreto) && cabecera === `Bearer ${secreto}`;

  if (!esCron) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { data: perfil } = user
      ? await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle()
      : { data: null };
    if (perfil?.role !== "admin") {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !clave || !process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json(
      { error: "Faltan SUPABASE_SERVICE_ROLE_KEY o ANTHROPIC_API_KEY en el servidor" },
      { status: 500 }
    );
  }
  const admin = createServiceClient(url, clave, { auth: { persistSession: false } });

  const titulares = await buscarTitulares(48);

  // Los titulares ya leídos en corridas anteriores no se vuelven a mandar.
  const { data: previas } = await admin
    .from("noticia_titular_visto")
    .select("enlace")
    .gte("visto_en", new Date(Date.now() - 4 * 86400_000).toISOString());
  const yaVistos = new Set((previas ?? []).map((p) => p.enlace));
  const nuevos = titulares.filter((t) => !yaVistos.has(t.enlace));

  if (nuevos.length === 0) {
    return NextResponse.json({ titulares: titulares.length, nuevos: 0, eventos: 0 });
  }

  const eventos = await ubicar(await interpretar(nuevos));

  if (eventos.length > 0) {
    const { error } = await admin
      .from("noticia_evento")
      .upsert(eventos, { onConflict: "enlace,lugar", ignoreDuplicates: true });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const { error: errorVistos } = await admin
    .from("noticia_titular_visto")
    .upsert(nuevos.map((t) => ({ enlace: t.enlace })), { onConflict: "enlace", ignoreDuplicates: true });
  if (errorVistos) return NextResponse.json({ error: errorVistos.message }, { status: 500 });

  return NextResponse.json({
    titulares: titulares.length,
    nuevos: nuevos.length,
    eventos: eventos.length,
  });
}
