/**
 * Escalas de color de los mapas. Los cortes salen de las mismas paletas de matplotlib con que
 * el procesador (procesos/riesgo) pinta los PNG, así la leyenda coincide con el mapa.
 */
/** Ocean Tide: de espuma a fondo marino (igual que OCEANO en procesos/riesgo/comun.py). */
export const OCEANO = ["#e6f7f8", "#b4e6e4", "#6fcdd0", "#2eaec0", "#1a85b0", "#0f5c96", "#0a3a6b", "#061f3d"] as const;

export const RAMPAS = {
  agua: OCEANO,
  azules: OCEANO,
  terreno: ["#333399", "#00a0e8", "#55dd77", "#fefe98", "#aa926b", "#ab938e", "#ffffff"], // terrain
  productividad: ["#a50026", "#ea5739", "#fdbf6f", "#feffbe", "#b7e075", "#4bb05c", "#006837"], // RdYlGn
  // Profundidad del simulador (de celeste a azul oscuro, 0 a 50 cm o más)
  profundidad: ["#9fe3df", "#4fc4cb", "#1f97bd", "#0f6aa0", "#0a3a6b"],
} as const;

/** Paleta categórica validada (orden fijo; nunca se recicla). */
export const SERIE = ["#0b6fa4", "#ee7d2c", "#1aa99c", "#7b5ea7", "#d9a21b", "#e04f68", "#3d9fd9", "#1f8a5c"];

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
