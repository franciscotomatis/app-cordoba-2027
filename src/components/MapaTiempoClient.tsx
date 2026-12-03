"use client";

import dynamic from "next/dynamic";

const MapaTiempo = dynamic(() => import("./MapaTiempo"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center text-[13px] text-[var(--color-ink-faint)]">
      Cargando mapa...
    </div>
  ),
});

export default function MapaTiempoClient() {
  return <MapaTiempo />;
}
