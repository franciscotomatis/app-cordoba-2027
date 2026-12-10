"use client";

import dynamic from "next/dynamic";

const cargando = () => (
  <div className="flex h-full w-full items-center justify-center text-[13px] text-[var(--color-ink-faint)]">
    Cargando mapa...
  </div>
);

// Leaflet usa window: estos mapas se cargan solo en el navegador.
export const MapaLotesRiesgo = dynamic(() => import("./MapaLotesRiesgo"), { ssr: false, loading: cargando });
export const EditorLote = dynamic(() => import("./EditorLote"), { ssr: false, loading: cargando });
export const MapaInforme = dynamic(() => import("./MapaInforme"), { ssr: false, loading: cargando });
export const SimuladorAnegamiento = dynamic(() => import("./SimuladorAnegamiento"), {
  ssr: false,
  loading: cargando,
});
