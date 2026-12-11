"use client";

import { GeoJSON, Tooltip } from "react-leaflet";
import { useRouter } from "next/navigation";
import MapaBase from "./MapaBase";
import { LeyendaCategorias } from "./Leyenda";
import { COLOR_NIVEL_MAPA, type LoteRiesgo, type Nivel } from "@/lib/riesgo/tipos";
import { limitesDe } from "@/lib/riesgo/geo";

export default function MapaLotesRiesgo({ lotes }: { lotes: (LoteRiesgo & { nivel?: Nivel | null })[] }) {
  const router = useRouter();
  const limites = lotes.length
    ? lotes.reduce((a, l) => a.extend(limitesDe(l.geojson)), limitesDe(lotes[0].geojson))
    : undefined;
  return (
    <div className="relative h-full">
      <MapaBase limites={limites}>
        {lotes.map((l) => {
          const color = COLOR_NIVEL_MAPA[l.nivel ?? "sin"];
          return (
            <GeoJSON
              key={l.id + (l.nivel ?? "")}
              data={l.geojson}
              style={{ color, weight: 2, fillColor: color, fillOpacity: 0.25 }}
              eventHandlers={{ click: () => router.push(`/riesgo/lote/${l.id}`) }}
            >
              <Tooltip sticky>
                {l.nombre} · {l.hectareas} ha
              </Tooltip>
            </GeoJSON>
          );
        })}
      </MapaBase>
      <div className="pointer-events-none absolute bottom-6 left-2 z-[1000]">
        <LeyendaCategorias
          titulo="Riesgo del lote (peor indicador)"
          items={[
            { color: COLOR_NIVEL_MAPA.verde, etiqueta: "Bajo" },
            { color: COLOR_NIVEL_MAPA.amarillo, etiqueta: "Medio" },
            { color: COLOR_NIVEL_MAPA.rojo, etiqueta: "Alto" },
            { color: COLOR_NIVEL_MAPA.sin, etiqueta: "Sin informe" },
          ]}
        />
      </div>
    </div>
  );
}
