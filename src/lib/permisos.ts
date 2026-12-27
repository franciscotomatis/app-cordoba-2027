export const SECCIONES = [
  { clave: "resumen", etiqueta: "Resumen", href: "/" },
  { clave: "mapa", etiqueta: "Mapa", href: "/mapa" },
  { clave: "tiempo", etiqueta: "Tiempo", href: "/tiempo" },
  { clave: "rindes", etiqueta: "Rindes", href: "/rindes" },
  { clave: "clientes", etiqueta: "Clientes", href: "/clientes" },
  { clave: "siniestros", etiqueta: "Gestión de siniestros", href: "/siniestros" },
  { clave: "fotos", etiqueta: "Fotos", href: "/fotos" },
  { clave: "peritos", etiqueta: "Peritos", href: "/peritos" },
  { clave: "admin", etiqueta: "Administración", href: "/admin" },
] as const;

/** Menú de la app Riesgo de lote (bancos y aseguradoras). Se entra con el permiso `app:riesgo`. */
export const SECCIONES_RIESGO = [
  { clave: "lotes", etiqueta: "Lotes", href: "/riesgo" },
  { clave: "nuevo", etiqueta: "Nuevo lote", href: "/riesgo/nuevo" },
  { clave: "finanzas", etiqueta: "Finanzas", href: "/riesgo/finanzas" },
] as const;

export const ACCIONES = [
  { clave: "subir_fotos", etiqueta: "Subir fotos de campo" },
  { clave: "cambiar_estado", etiqueta: "Cambiar estado de siniestros" },
  { clave: "asignar_perito", etiqueta: "Asignar casos a un perito" },
  { clave: "exportar", etiqueta: "Exportar listados" },
] as const;

export const ROLES = ["admin", "perito", "cliente", "lectura"] as const;
export type Rol = (typeof ROLES)[number];

export const ETIQUETA_ROL: Record<string, string> = {
  admin: "Administrador",
  perito: "Perito de campo",
  cliente: "Cliente / productor",
  lectura: "Solo lectura",
};

export type Permisos = Record<string, boolean>;

export function puede(permisos: Permisos, clave: string) {
  return permisos[clave] === true;
}
