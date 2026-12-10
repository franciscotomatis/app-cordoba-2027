"use client";

import { GeoJSON, Polyline, CircleMarker, useMapEvents } from "react-leaflet";
import MapaBase from "./MapaBase";
import { limitesDe } from "@/lib/riesgo/geo";

function Dibujo({ activo, onPunto }: { activo: boolean; onPunto: (p: [number, number]) => void }) {
  useMapEvents({
    click(e) {
      if (activo) onPunto([e.latlng.lng, e.latlng.lat]);
    },
  });
  return null;
}

/** Mapa para dibujar el lote con clics o ver el que se subió. */
export default function EditorLote({
  geometria,
  dibujando,
  puntos,
  onPunto,
}: {
  geometria: GeoJSON.MultiPolygon | null;
  dibujando: boolean;
  puntos: number[][];
  onPunto: (p: [number, number]) => void;
}) {
  return (
    <MapaBase limites={geometria ? limitesDe(geometria) : undefined}>
      <Dibujo activo={dibujando} onPunto={onPunto} />
      {geometria && (
        <GeoJSON key={JSON.stringify(geometria)} data={geometria} style={{ color: "#ffd84d", weight: 2 }} />
      )}
      {puntos.length > 0 && (
        <Polyline positions={puntos.map(([x, y]) => [y, x])} pathOptions={{ color: "#ffd84d", dashArray: "4 4" }} />
      )}
      {puntos.map(([x, y], i) => (
        <CircleMarker key={i} center={[y, x]} radius={4} pathOptions={{ color: "#ffd84d", fillOpacity: 1 }} />
      ))}
    </MapaBase>
  );
}
