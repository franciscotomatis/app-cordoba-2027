"use client";

import { LayerGroup, LayersControl, MapContainer, TileLayer } from "react-leaflet";
import { CapaLimites } from "./mapa/CapaLimites";
import { CapaNoticias } from "./mapa/CapaNoticias";
import { CapaTopeNuboso } from "./mapa/CapaTopeNuboso";
import "leaflet/dist/leaflet.css";

/**
 * Sección Tiempo: lo que está pasando ahora en la región, sin los lotes.
 * Tope nuboso de GOES-19 cada 10 minutos y eventos informados por la prensa.
 */
export default function MapaTiempo() {
  return (
    <MapContainer center={[-32.5, -63.5]} zoom={6} className="h-full w-full" preferCanvas>
      <LayersControl position="topright">
        <LayersControl.BaseLayer checked name="Gris">
          <TileLayer
            attribution="Esri"
            url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"
          />
        </LayersControl.BaseLayer>
        <LayersControl.BaseLayer name="Satélite">
          <TileLayer
            attribution="Esri"
            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
          />
        </LayersControl.BaseLayer>
        <LayersControl.BaseLayer name="Calles">
          <TileLayer
            attribution="Esri"
            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}"
          />
        </LayersControl.BaseLayer>

        <LayersControl.Overlay checked name="Tope nuboso (GOES-19)">
          <LayerGroup>
            <CapaTopeNuboso />
          </LayerGroup>
        </LayersControl.Overlay>
        <LayersControl.Overlay checked name="📰 Noticias del tiempo">
          <LayerGroup>
            <CapaNoticias />
          </LayerGroup>
        </LayersControl.Overlay>
        <LayersControl.Overlay checked name="Límite de Córdoba">
          <LayerGroup>
            <CapaLimites tipo="provincia" />
          </LayerGroup>
        </LayersControl.Overlay>
        <LayersControl.Overlay name="Departamentos">
          <LayerGroup>
            <CapaLimites tipo="departamentos" />
          </LayerGroup>
        </LayersControl.Overlay>
      </LayersControl>
    </MapContainer>
  );
}
