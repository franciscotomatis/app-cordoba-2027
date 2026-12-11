/** Lo que deja el procesador (procesos/riesgo/informe_lote.py) en rl_informe.resultado y .capas. */

export type Nivel = "verde" | "amarillo" | "rojo";

export type Resultado = {
  version: number;
  generado: string;
  segundos: number;
  avisos: string[];
  lote: {
    ha: number;
    centroide: [number, number];
    provincia?: string;
    departamento?: string;
    departamento_id?: string;
  };
  semaforos: { clave: string; titulo: string; nivel: Nivel; texto: string }[];
  cultivos?: {
    campania: string;
    verano: Record<string, number>;
    invierno: Record<string, number>;
    secuencia: string;
  }[];
  agua?: {
    desde: string;
    hasta: string;
    observaciones: number;
    pixel_m: number;
    umbral_anegado_pct: number;
    agua_permanente_ha: number;
    anios_con_evento: number;
    anios_observados: number;
    eventos_por_napa?: number;
    pago_promedio_pct: number | null;
    anual: {
      anio: number;
      dias_evaluados: number;
      dias_anegado: number;
      pct_max: number | null;
      ha_max: number | null;
      eventos: number;
      indice_pct: number | null;
      pago_pct: number | null;
      lluvia_mm: number | null;
    }[];
    eventos: {
      inicio: string;
      fin: string;
      dias: number;
      pct_max: number;
      ha_max: number;
      lluvia_30d_previa_mm: number | null;
    }[];
  };
  relieve?: {
    fuente: string;
    celda_m: number;
    cota_min: number;
    cota_max: number;
    desnivel_m: number;
    pendiente_media_pct: number;
    bajos_ha: number;
    bajos_pct: number;
    bajos_prof_max_m: number;
    volumen_bajos_m3: number;
    agua_observada_en_bajos_pct?: number;
    curva_superficie: { sobre_minimo_m: number; ha: number; pct: number }[];
  };
  vegetacion?: {
    serie_mensual: { mes: string; ndvi: number | null }[];
    ambientes?: { bajo: number; medio: number; alto: number; campanias: number };
  };
  suelo?: {
    arcilla_pct: number;
    arena_pct: number;
    limo_pct: number;
    carbono_organico_g_kg: number;
    ph: number;
    densidad_g_cm3: number;
    textura: string | null;
    fuente?: string;
  } | null;
  clima?: {
    lluvia_media_anual_mm: number;
    lluvia_cv_pct: number;
    anio_mas_seco: { anio: number; mm: number };
    anio_mas_lluvioso: { anio: number; mm: number };
    dias_helada_medio: number;
    lluvia_anual: { anio: number; mm: number }[];
    fuente: string;
  };
  rinde?: {
    departamento: Record<
      string,
      { media_kg: number; cv_pct: number; peor: { anio: string; kg: number }; serie: { anio: number; kg: number }[] }
    >;
    historico?: {
      campania: string;
      cultivo: string;
      ndvi_lote: number;
      ndvi_vecinos: number;
      indice_relativo: number;
      rinde_depto_kg: number | null;
      rinde_lote_kg: number | null;
    }[];
    simulado?: Record<
      string,
      {
        campanias: number;
        desde: number;
        p10_kg: number;
        p50_kg: number;
        p90_kg: number;
        cv_pct: number;
        factor_ajuste: number | null;
        indice_lote: number;
        correlacion_depto: number | null;
        serie: { anio: number; simulado_kg: number; depto_kg: number | null }[];
      }
    >;
  };
};

export type Limites = [[number, number], [number, number]];

export type Simulador = {
  ancho: number;
  alto: number;
  limites: Limites;
  celda_x_m: number;
  celda_y_m: number;
  cota_base: number;
  cota_cm: string;
  dentro: string;
  recurrencia?: string;
  agua_pico?: string;
  evento_pico?: { fecha: string; lluvia_mm: number; pct: number };
};

export type Capas = {
  limites_lote?: Limites;
  recurrencia?: { png: string; vmax: number };
  anios_con_agua?: { png: string; max: number };
  ambientes?: { png: string };
  cultivo_ultimo?: { png: string; limites: Limites; campania: string };
  relieve?: { limites: Limites; elevacion: { png: string; rango_m: number }; bajos: { png: string; vmax_m?: number } };
  simulador?: Simulador;
};

export type LoteRiesgo = {
  id: string;
  nombre: string;
  titular: string | null;
  cuit: string | null;
  hectareas: number;
  creado: string;
  geojson: GeoJSON.MultiPolygon;
  informe_estado: "pendiente" | "procesando" | "listo" | "error" | null;
  informe_pedido: string | null;
  informe_terminado: string | null;
};

/** Nivel general de un lote: el peor de sus semáforos. */
export function nivelGeneral(semaforos: { nivel: Nivel }[] | null | undefined): Nivel | null {
  if (!semaforos?.length) return null;
  if (semaforos.some((s) => s.nivel === "rojo")) return "rojo";
  if (semaforos.some((s) => s.nivel === "amarillo")) return "amarillo";
  return "verde";
}

export const COLOR_NIVEL_MAPA: Record<Nivel | "sin", string> = {
  verde: "#2f9e5b",
  amarillo: "#e0a400",
  rojo: "#d64545",
  sin: "#ffd84d",
};
