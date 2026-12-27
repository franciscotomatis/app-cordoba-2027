"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { GeoJSON, MapContainer, useMap } from "react-leaflet";
import L from "leaflet";
import type { FeatureCollection } from "geojson";
import "leaflet/dist/leaflet.css";
import { num, pct, traer, type CapaDeptos, type PropsDepto } from "@/lib/rindes/datos";
import { percentil } from "@/lib/rindes/simulacion";
import type { FilaDepto, Medida } from "./Historico";

const AZULES = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];
// Debajo de lo esperable en rojo, encima en azul, gris en el medio
const DESVIO = ["#b32d2e", "#ec4647", "#f4a3a3", "#c9c9c9", "#9dc8f7", "#338ced", "#1757ac"];
const CORTES_DESVIO = [-30, -15, -5, 5, 15, 30];
const PAIS: L.LatLngBoundsExpression = [[-41.5, -69], [-22, -53.5]];

function Encuadre({ capa, provincia }: { capa: CapaDeptos; provincia: string }) {
  const mapa = useMap();
  useEffect(() => {
    const fs = provincia ? capa.features.filter((f) => f.properties.provincia === provincia) : [];
    mapa.fitBounds(fs.length ? L.geoJSON({ type: "FeatureCollection", features: fs } as FeatureCollection).getBounds() : PAIS, { padding: [8, 8] });
  }, [mapa, capa, provincia]);
  return null;
}

export default function MapaDeptos({
  capa, filas, medida, elegido, elegir, provincia,
}: {
  capa: CapaDeptos;
  filas: FilaDepto[];
  medida: Medida;
  elegido: string | null;
  elegir: (id: string) => void;
  provincia: string;
}) {
  const [provincias, setProvincias] = useState<FeatureCollection | null>(null);
  useEffect(() => { traer<FeatureCollection>("/datos/rindes/provincias.json").then(setProvincias).catch(() => {}); }, []);

  const porId = useMemo(() => new Map(filas.map((f) => [f.id, f])), [filas]);
  const cortes = useMemo(() => {
    if (medida === "desvio") return CORTES_DESVIO;
    const v = filas.map((f) => f.rinde);
    if (!v.length) return [];
    const paso = percentil(v, 0.9) > 2000 ? 100 : 10;
    return [...new Set([1, 2, 3, 4, 5, 6].map((i) => Math.round(percentil(v, i / 7) / paso) * paso))];
  }, [filas, medida]);
  const colores = medida === "desvio" ? DESVIO : AZULES;
  const colorDe = (v: number | null) => (v == null ? "transparent" : colores[cortes.filter((c) => v >= c).length]);

  // Los manejadores de Leaflet se crean una sola vez: leen lo último desde acá
  const vigente = useRef({ porId, elegir });
  useEffect(() => { vigente.current = { porId, elegir }; });

  const rangos = Array.from({ length: cortes.length + 1 }, (_, i) => {
    const f = (x: number) => (medida === "desvio" ? pct(x) : num(x));
    return { color: colores[i], texto: i === 0 ? `menos de ${f(cortes[0])}` : i === cortes.length ? `${f(cortes[i - 1])} o más` : `${f(cortes[i - 1])} a ${f(cortes[i])}` };
  });

  return (
    <div className="relative h-full">
      <MapContainer bounds={PAIS} zoomSnap={0.25} preferCanvas className="mapa-rindes h-full w-full" attributionControl={false}>
        <Encuadre capa={capa} provincia={provincia} />
        <GeoJSON
          data={capa}
          style={(f) => {
            const id = (f?.properties as PropsDepto).id;
            const d = porId.get(id);
            const sel = id === elegido;
            return {
              fillColor: d ? colorDe(medida === "desvio" ? d.desvio : d.rinde) : "#888",
              fillOpacity: d ? 0.95 : 0.08,
              color: sel ? "#d97757" : "#8a8278",
              weight: sel ? 3 : 0.4,
            };
          }}
          onEachFeature={(f, capaDepto) => {
            const p = f.properties as PropsDepto;
            capaDepto.bindTooltip(() => {
              const d = vigente.current.porId.get(p.id);
              const e = document.createElement("div");
              e.textContent = d
                ? `${p.nombre}, ${p.provincia}: ${num(d.rinde)} kg/ha · ${pct(d.desvio, 1)} frente a lo esperable · ${d.campanias} campañas`
                : `${p.nombre}, ${p.provincia}: sin datos`;
              return e;
            }, { sticky: true });
            capaDepto.on("click", () => { if (vigente.current.porId.has(p.id)) vigente.current.elegir(p.id); });
          }}
        />
        {provincias && <GeoJSON data={provincias} interactive={false} style={{ fill: false, color: "#5d564e", weight: 1.2 }} />}
      </MapContainer>
      {filas.length > 0 && (
        <div className="pointer-events-none absolute right-2 bottom-2 z-[500] rounded-md border border-[var(--color-border)] bg-[var(--color-surface)]/95 px-2.5 py-2 text-[11px]">
          <p className="mb-1 font-medium">{medida === "desvio" ? "Frente a lo esperable" : "Rinde (kg/ha)"}</p>
          <ul className="flex flex-col gap-0.5">
            {rangos.reverse().map((r) => (
              <li key={r.texto} className="flex items-center gap-1.5 text-[var(--color-ink-muted)]">
                <span className="h-2.5 w-3.5 rounded-sm" style={{ background: r.color }} />{r.texto}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
