/**
 * Escalas de color de los mapas. Los cortes salen de las mismas paletas de matplotlib con que
 * el procesador (procesos/riesgo) pinta los PNG, así la leyenda coincide con el mapa.
 */
export const RAMPAS = {
  agua: ["#ffffd9", "#e1f3b2", "#97d6b9", "#40b5c4", "#1f80b8", "#24419a", "#081d58"], // YlGnBu
  azules: ["#f7fbff", "#d6e6f4", "#abd0e6", "#6aaed6", "#3787c0", "#105ba4", "#08306b"], // Blues
  terreno: ["#333399", "#00a0e8", "#55dd77", "#fefe98", "#aa926b", "#ab938e", "#ffffff"], // terrain
  productividad: ["#a50026", "#ea5739", "#fdbf6f", "#feffbe", "#b7e075", "#4bb05c", "#006837"], // RdYlGn
  // Profundidad del simulador (de celeste a azul oscuro, 0 a 50 cm o más)
  profundidad: ["#96d2ff", "#6fb3f0", "#4a92de", "#2a6fc4", "#0a3ca0"],
} as const;

/** Paleta categórica validada (orden fijo; nunca se recicla). */
export const SERIE = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];

/** Colores del Mapa Nacional de Cultivos en el informe (mismos que procesos/riesgo/cultivos.py). */
export const COLOR_CULTIVO: Record<string, string> = {
  Maíz: "#e0b000",
  Soja: "#3c9a3c",
  Girasol: "#c86ad8",
  Sorgo: "#b5562d",
  "Cereales de invierno": "#5b8fd6",
  Barbecho: "#bdb29b",
  "No agrícola": "#7d7d7d",
};

export function colorProfundidad(m: number): [number, number, number] {
  const r = RAMPAS.profundidad;
  const t = Math.min(Math.max(m / 0.5, 0), 1) * (r.length - 1);
  const i = Math.min(Math.floor(t), r.length - 2);
  const f = t - i;
  const a = hex(r[i]);
  const b = hex(r[i + 1]);
  return [0, 1, 2].map((k) => Math.round(a[k] + (b[k] - a[k]) * f)) as [number, number, number];
}

function hex(h: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}
