"use client";

import { GeoJSON, Tooltip } from "react-leaflet";
import { useRouter } from "next/navigation";
import MapaBase from "./MapaBase";
import type { LoteRiesgo } from "@/lib/riesgo/tipos";
import { limitesDe } from "@/lib/riesgo/geo";

export default function MapaLotesRiesgo({ lotes }: { lotes: LoteRiesgo[] }) {
  const router = useRouter();
  const limites = lotes.length
    ? lotes.reduce((a, l) => a.extend(limitesDe(l.geojson)), limitesDe(lotes[0].geojson))
    : undefined;
  return (
    <MapaBase limites={limites}>
      {lotes.map((l) => (
        <GeoJSON
          key={l.id}
          data={l.geojson}
          style={{ color: "#ffd84d", weight: 2, fillOpacity: 0.1 }}
          eventHandlers={{ click: () => router.push(`/riesgo/lote/${l.id}`) }}
        >
          <Tooltip sticky>
            {l.nombre} · {l.hectareas} ha
          </Tooltip>
        </GeoJSON>
      ))}
    </MapaBase>
  );
}
