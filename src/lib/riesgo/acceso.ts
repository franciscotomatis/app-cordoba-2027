import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { permisosDelRol } from "@/lib/permisos-server";
import { puede } from "@/lib/permisos";

/** Usuario con su perfil y permisos; manda al login si no hay sesión. */
export async function sesion() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: perfil } = await supabase
    .from("profiles")
    .select("role, nombre_completo, email")
    .eq("id", user.id)
    .maybeSingle();
  const rol = perfil?.role ?? "lectura";
  const permisos = await permisosDelRol(rol);
  return {
    supabase,
    user,
    rol,
    permisos,
    nombre: perfil?.nombre_completo ?? perfil?.email ?? user.email ?? "",
    entraRiesgo: puede(permisos, "app:riesgo"),
    // Multirriesgo: alcanza con que vea alguna sección.
    entraMultirriesgo: Object.entries(permisos).some(([k, v]) => k.startsWith("seccion:") && v),
  };
}
