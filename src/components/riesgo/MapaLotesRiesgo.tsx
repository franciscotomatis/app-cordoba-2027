"use client";

import { CircleMarker, GeoJSON, Tooltip } from "react-leaflet";
import { useRouter } from "next/navigation";
import MapaBase from "./MapaBase";
import { LeyendaCategorias } from "./Leyenda";
import type { LoteRiesgo } from "@/lib/riesgo/tipos";

// Hex (no variables CSS): Leaflet los escribe como atributos SVG.
const COLOR: Record<string, string> = {
  Apto: "#13897a",
  "Apto con condiciones": "#d99a1a",
  Revisar: "#c8503f",
  sin: "#9fe3df",
};
import { limitesDe } from "@/lib/riesgo/geo";

export default function MapaLotesRiesgo({ lotes }: { lotes: (LoteRiesgo & { dictamen?: string | null; puntaje?: number | null })[] }) {
  const router = useRouter();
  const limites = lotes.length
    ? lotes.reduce((a, l) => a.extend(limitesDe(l.geojson)), limitesDe(lotes[0].geojson))
    : undefined;
  return (
    <div className="relative h-full">
      <MapaBase limites={limites}>
        {lotes.map((l) => {
          const color = COLOR[l.dictamen ?? "sin"] ?? COLOR.sin;
          const centro = limitesDe(l.geojson).getCenter();
          return [
            <CircleMarker
              key={`p${l.id}${l.dictamen ?? ""}`}
              center={centro}
              radius={7}
              pathOptions={{ color: "#ffffff", weight: 2, fillColor: color, fillOpacity: 1 }}
              eventHandlers={{ click: () => router.push(`/riesgo/lote/${l.id}`) }}
            >
              <Tooltip>
                {l.nombre} · {l.hectareas} ha{l.puntaje != null ? ` · puntaje ${l.puntaje}` : ""}
              </Tooltip>
            </CircleMarker>,
            <GeoJSON
              key={l.id + (l.dictamen ?? "")}
              data={l.geojson}
              style={{ color, weight: 2, fillColor: color, fillOpacity: 0.25 }}
              eventHandlers={{ click: () => router.push(`/riesgo/lote/${l.id}`) }}
            >
              <Tooltip sticky>
                {l.nombre} · {l.hectareas} ha{l.puntaje != null ? ` · puntaje ${l.puntaje}` : ""}
              </Tooltip>
            </GeoJSON>,
          ];
        })}
      </MapaBase>
      <div className="pointer-events-none absolute bottom-6 left-2 z-[1000]">
        <LeyendaCategorias
          titulo="Dictamen del lote"
          items={[
            { color: COLOR.Apto, etiqueta: "Apto (70+)" },
            { color: COLOR["Apto con condiciones"], etiqueta: "Con condiciones" },
            { color: COLOR.Revisar, etiqueta: "Revisar (<50)" },
            { color: COLOR.sin, etiqueta: "Sin informe" },
          ]}
        />
      </div>
    </div>
  );
}
