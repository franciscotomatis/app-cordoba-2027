"use client";

import { useEffect } from "react";
import { LayersControl, MapContainer, TileLayer, useMap } from "react-leaflet";
import type { LatLngBoundsExpression } from "leaflet";
import "leaflet/dist/leaflet.css";

function Encuadre({ limites }: { limites?: LatLngBoundsExpression }) {
  const map = useMap();
  const clave = JSON.stringify(limites ?? null);
  useEffect(() => {
    if (limites) map.fitBounds(limites, { padding: [20, 20] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, map]);
  return null;
}

/** Mapa con satélite de fondo; los hijos son capas de react-leaflet. */
export default function MapaBase({
  limites,
  children,
  className = "h-full w-full",
}: {
  limites?: LatLngBoundsExpression;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <MapContainer center={[-33, -62]} zoom={6} className={className} doubleClickZoom={false}>
      <LayersControl position="topright">
        <LayersControl.BaseLayer checked name="Satélite">
          <TileLayer
            attribution="Esri"
            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
            maxZoom={19}
          />
        </LayersControl.BaseLayer>
        <LayersControl.BaseLayer name="Calles">
          <TileLayer
            attribution="Esri"
            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}"
          />
        </LayersControl.BaseLayer>
      </LayersControl>
      <Encuadre limites={limites} />
      {children}
    </MapContainer>
  );
}
