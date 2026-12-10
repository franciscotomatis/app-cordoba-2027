"use client";

import { useState } from "react";
import { GeoJSON, ImageOverlay } from "react-leaflet";
import MapaBase from "./MapaBase";
import type { Capas, Limites } from "@/lib/riesgo/tipos";
import { limitesDe } from "@/lib/riesgo/geo";

type Opcion = { clave: string; etiqueta: string; png?: string; limites?: Limites; leyenda: string };

function opciones(capas: Capas | null, grupo: string): Opcion[] {
  if (!capas) return [];
  const l = capas.limites_lote;
  const r = capas.relieve;
  const todas: Record<string, Opcion[]> = {
    agua: [
      { clave: "rec", etiqueta: "Recurrencia", png: capas.recurrencia?.png, limites: l,
        leyenda: `% de las observaciones con agua (0 a ${capas.recurrencia?.vmax ?? "—"} %)` },
      { clave: "anios", etiqueta: "Años con agua", png: capas.anios_con_agua?.png, limites: l,
        leyenda: `Cantidad de años con agua alguna vez (1 a ${capas.anios_con_agua?.max ?? "—"})` },
    ],
    relieve: [
      { clave: "elev", etiqueta: "Elevación", png: r?.elevacion.png, limites: r?.limites,
        leyenda: `Altura sobre la cota mínima del lote (0 a ${r?.elevacion.rango_m ?? "—"} m)` },
      { clave: "bajos", etiqueta: "Bajos sin salida", png: r?.bajos.png, limites: r?.limites,
        leyenda: "Profundidad del agua que quedaría estancada (más oscuro = más profundo)" },
      { clave: "rec", etiqueta: "Agua observada", png: capas.recurrencia?.png, limites: l,
        leyenda: "% de las observaciones con agua, para contrastar con los bajos" },
    ],
    ambientes: [
      { clave: "amb", etiqueta: "Ambientes", png: capas.ambientes?.png, limites: l,
        leyenda: "Rojo: rinde menos que el promedio del lote · verde: rinde más (NDVI de verano)" },
      { clave: "cult", etiqueta: `Cultivo ${capas.cultivo_ultimo?.campania ?? ""}`, png: capas.cultivo_ultimo?.png,
        limites: capas.cultivo_ultimo?.limites,
        leyenda: "Amarillo maíz · verde soja · violeta girasol · gris no agrícola" },
    ],
  };
  return (todas[grupo] ?? []).filter((o) => o.png && o.limites);
}

export default function MapaInforme({
  capas,
  grupo,
  contorno,
}: {
  capas: Capas | null;
  grupo: "agua" | "relieve" | "ambientes";
  contorno: GeoJSON.MultiPolygon;
}) {
  const ops = opciones(capas, grupo);
  const [elegida, setElegida] = useState(0);
  const o = ops[Math.min(elegida, ops.length - 1)];
  return (
    <div className="relative h-full w-full">
      <MapaBase limites={limitesDe(contorno)}>
        {o && <ImageOverlay key={o.clave} url={o.png!} bounds={o.limites!} className="pixelado" />}
        <GeoJSON data={contorno} style={{ color: "#ffd84d", weight: 2, fill: false }} />
      </MapaBase>
      <div className="absolute bottom-2 left-2 z-[1000] max-w-[75%] rounded-md bg-[var(--color-surface)]/95 p-2 text-[11.5px] shadow">
        {!capas && <p>Cargando capas...</p>}
        <div className="flex flex-wrap gap-1">
          {ops.map((x, i) => (
            <button
              key={x.clave}
              onClick={() => setElegida(i)}
              className={`rounded px-2 py-0.5 ${i === elegida ? "bg-[var(--color-accent)] text-white" : "border border-[var(--color-border)]"}`}
            >
              {x.etiqueta}
            </button>
          ))}
        </div>
        {o && <p className="mt-1 text-[var(--color-ink-muted)]">{o.leyenda}</p>}
      </div>
    </div>
  );
}
