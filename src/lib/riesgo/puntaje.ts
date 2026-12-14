/**
 * Puntaje de riesgo del lote (0 = peor, 100 = mejor) para la evaluación de un crédito.
 *
 * Suma cinco factores con pesos fijos. Cada uno se lleva a 0–1 con cortes simples y
 * documentados, para que el analista del banco pueda explicar el número:
 * - Anegamiento (30): fracción de años con agua en más del 5 % del lote. 0 años = 1; la mitad o más = 0.
 * - Bajos sin salida (15): % del lote en bajos. 0 % = 1; 30 % o más = 0.
 * - Productividad (20): NDVI del lote frente a sus vecinos. 0,8 = 0; 1,2 = 1.
 * - Estabilidad del rinde (20): variación entre años del rinde simulado (el cultivo principal). 10 % = 1; 50 % = 0.
 * - Clima (15): variación de la lluvia anual. 15 % = 1; 45 % = 0.
 * Si falta un factor, se reparte su peso entre los demás.
 */

export type DatosPuntaje = {
  aniosConAgua?: number | null;
  aniosObservados?: number | null;
  bajosPct?: number | null;
  indiceProductividad?: number | null;
  cvRinde?: number | null;
  cvLluvia?: number | null;
};

export type Factor = { clave: string; nombre: string; peso: number; valor: number | null; nota: string };
export type Dictamen = "Apto" | "Apto con condiciones" | "Revisar";

const lineal = (x: number, malo: number, bueno: number) => Math.min(1, Math.max(0, (x - malo) / (bueno - malo)));

export function puntaje(d: DatosPuntaje) {
  const fr = d.aniosObservados ? (d.aniosConAgua ?? 0) / d.aniosObservados : null;
  const factores: Factor[] = [
    {
      clave: "agua",
      nombre: "Anegamiento",
      peso: 30,
      valor: fr == null ? null : lineal(fr, 0.5, 0),
      nota: fr == null ? "sin dato" : `${d.aniosConAgua} de ${d.aniosObservados} años con agua`,
    },
    {
      clave: "bajos",
      nombre: "Bajos sin salida",
      peso: 15,
      valor: d.bajosPct == null ? null : lineal(d.bajosPct, 30, 0),
      nota: d.bajosPct == null ? "sin dato" : `${d.bajosPct.toFixed(1)} % del lote`,
    },
    {
      clave: "productividad",
      nombre: "Productividad frente a vecinos",
      peso: 20,
      valor: d.indiceProductividad == null ? null : lineal(d.indiceProductividad, 0.8, 1.2),
      nota: d.indiceProductividad == null ? "sin dato" : `índice ${d.indiceProductividad.toFixed(2)} (1 = igual)`,
    },
    {
      clave: "estabilidad",
      nombre: "Estabilidad del rinde",
      peso: 20,
      valor: d.cvRinde == null ? null : lineal(d.cvRinde, 50, 10),
      nota: d.cvRinde == null ? "sin dato" : `variación ${d.cvRinde.toFixed(0)} % entre años`,
    },
    {
      clave: "clima",
      nombre: "Regularidad de la lluvia",
      peso: 15,
      valor: d.cvLluvia == null ? null : lineal(d.cvLluvia, 45, 15),
      nota: d.cvLluvia == null ? "sin dato" : `variación ${d.cvLluvia.toFixed(0)} % entre años`,
    },
  ];
  const con = factores.filter((f) => f.valor != null);
  const pesos = con.reduce((a, f) => a + f.peso, 0);
  const total = pesos ? Math.round((con.reduce((a, f) => a + f.peso * (f.valor ?? 0), 0) / pesos) * 100) : null;
  const dictamen: Dictamen | null = total == null ? null : total >= 70 ? "Apto" : total >= 50 ? "Apto con condiciones" : "Revisar";
  return { total, dictamen, factores, completo: con.length === factores.length };
}

/** Lo que el puntaje necesita del resultado del informe. */
export function datosDeResultado(r: {
  agua?: { anios_con_evento: number; anios_observados: number } | null;
  relieve?: { bajos_pct: number } | null;
  rinde?: {
    historico?: { indice_relativo: number }[] | null;
    simulado?: Record<string, { cv_pct: number; correlacion_depto: number | null }> | null;
  } | null;
  clima?: { lluvia_cv_pct: number } | null;
}): DatosPuntaje {
  const hist = r.rinde?.historico ?? [];
  const sim = Object.values(r.rinde?.simulado ?? {});
  // Cultivo principal: el de simulación más confiable.
  const principal = [...sim].sort((a, b) => (b.correlacion_depto ?? -1) - (a.correlacion_depto ?? -1))[0];
  return {
    aniosConAgua: r.agua?.anios_con_evento,
    aniosObservados: r.agua?.anios_observados,
    bajosPct: r.relieve?.bajos_pct,
    indiceProductividad: hist.length ? hist.reduce((a, h) => a + h.indice_relativo, 0) / hist.length : null,
    cvRinde: principal?.cv_pct ?? null,
    cvLluvia: r.clima?.lluvia_cv_pct,
  };
}

export const COLOR_DICTAMEN: Record<Dictamen, string> = {
  Apto: "var(--color-positive)",
  "Apto con condiciones": "var(--color-warning)",
  Revisar: "var(--color-danger)",
};
