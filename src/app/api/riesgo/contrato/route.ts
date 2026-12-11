import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { historiaContrato } from "@/lib/riesgo/mercado";

/** Cierres del último año de un contrato de A3, para el gráfico de Finanzas. */
export async function GET(req: Request) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  const simbolo = new URL(req.url).searchParams.get("simbolo") ?? "";
  return NextResponse.json(await historiaContrato(simbolo));
}
