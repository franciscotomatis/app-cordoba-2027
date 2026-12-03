"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GeoJSON, useMap } from "react-leaflet";
import L from "leaflet";
import type { Feature, FeatureCollection, Point } from "geojson";

/**
 * Eventos de tiempo severo informados por la prensa: los arma una vez por día
 * /api/noticias/actualizar (Google Noticias + Claude + Georef).
 */

type Nota = { titulo: string; medio: string | null; enlace: string };
type EventoProps = {
  tipo: string;
  severidad: number;
  lugar: string;
  provincia: string | null;
  precision: "localidad" | "departamento" | "provincia" | "medio";
  fecha: string;
  resumen: string;
  notas: Nota[];
  total_notas: number;
};

export const TIPOS: Record<string, { color: string; nombre: string }> = {
  granizo: { color: "#7c3aed", nombre: "Granizo" },
  viento: { color: "#0891b2", nombre: "Viento" },
  tormenta: { color: "#2563eb", nombre: "Tormenta" },
  tornado: { color: "#be123c", nombre: "Tornado" },
  helada: { color: "#38bdf8", nombre: "Helada" },
  inundacion: { color: "#1e3a8a", nombre: "Inundación" },
  sequia: { color: "#b45309", nombre: "Sequía" },
  incendio: { color: "#ea580c", nombre: "Incendio" },
  otro: { color: "#64748b", nombre: "Otro" },
};

const PRECISION: Record<EventoProps["precision"], string> = {
  localidad: "",
  departamento: "Ubicación aproximada: centro del departamento.",
  provincia: "Ubicación aproximada: centro de la provincia.",
  medio: "La nota no dice dónde: se marcó la ciudad del medio.",
};

const DIAS = [3, 7, 15, 30];

const escapar = (v: unknown) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function popupEvento(p: EventoProps) {
  const tipo = TIPOS[p.tipo] ?? TIPOS.otro;
  const fecha = p.fecha.split("-").reverse().join("/");
  const notas = p.notas
    .map(
      (n) =>
        `<li style="margin-top:3px"><a href="${escapar(n.enlace)}" target="_blank" rel="noopener noreferrer" style="color:var(--color-accent)">${escapar(n.titulo)}</a>${
          n.medio ? ` <span style="color:var(--color-ink-faint)">· ${escapar(n.medio)}</span>` : ""
        }</li>`
    )
    .join("");
  const mas = p.total_notas > p.notas.length ? `<div style="font-size:11px;color:var(--color-ink-faint)">y ${p.total_notas - p.notas.length} notas más</div>` : "";
  return `<div style="font-size:12px;line-height:1.35">
    <div style="font-weight:600"><span style="color:${tipo.color}">●</span> ${tipo.nombre} · ${escapar(p.lugar)}${p.provincia && p.provincia !== p.lugar ? `, ${escapar(p.provincia)}` : ""}</div>
    <div style="font-size:11px;color:var(--color-ink-muted)">${fecha} · gravedad ${p.severidad} de 3</div>
    <div style="margin-top:4px">${escapar(p.resumen)}</div>
    ${PRECISION[p.precision] ? `<div style="margin-top:4px;font-size:11px;color:var(--color-ink-faint)">${PRECISION[p.precision]}</div>` : ""}
    <ul style="margin:6px 0 0;padding-left:14px;font-size:11px">${notas}</ul>${mas}
    <div style="margin-top:6px;font-size:10px;color:var(--color-ink-faint)">Leído de la prensa con IA: confirmar con la nota.</div>
  </div>`;
}

export function CapaNoticias() {
  const map = useMap();
  const [dias, setDias] = useState(7);
  const [datos, setDatos] = useState<FeatureCollection | null>(null);
  const [estado, setEstado] = useState<"cargando" | "listo" | "error">("cargando");
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let vigente = true;
    fetch(`/api/noticias?dias=${dias}`)
      .then((r) => r.json())
      .then((d) => {
        if (!vigente) return;
        if (d.error) return setEstado("error");
        setDatos(d);
        setEstado("listo");
      })
      .catch(() => vigente && setEstado("error"));
    return () => {
      vigente = false;
    };
  }, [dias]);

  useEffect(() => {
    if (panelRef.current) {
      L.DomEvent.disableClickPropagation(panelRef.current);
      L.DomEvent.disableScrollPropagation(panelRef.current);
    }
  });

  const tiposPresentes = new Set((datos?.features ?? []).map((f) => (f.properties as EventoProps).tipo));

  const panel = (
    <div
      ref={panelRef}
      className="absolute bottom-8 left-3 z-[1000] w-52 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)]/95 p-2.5 text-[11px] shadow-sm backdrop-blur"
    >
      <p className="mb-1.5 text-[10px] font-semibold tracking-wide text-[var(--color-ink-faint)] uppercase">
        Noticias del tiempo
      </p>
      <div className="mb-1.5 flex gap-1">
        {DIAS.map((d) => (
          <button
            key={d}
            onClick={() => {
              if (d === dias) return;
              setEstado("cargando");
              setDias(d);
            }}
            className={`flex-1 rounded border px-1 py-0.5 ${
              d === dias
                ? "border-[var(--color-accent)] bg-[var(--color-accent)] text-white"
                : "border-[var(--color-border)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
            }`}
          >
            {d} d
          </button>
        ))}
      </div>
      {estado === "cargando" ? (
        <p className="text-[var(--color-ink-muted)]">Cargando...</p>
      ) : estado === "error" ? (
        <p className="text-[var(--color-ink-muted)]">No se pudieron cargar las noticias.</p>
      ) : !datos?.features.length ? (
        <p className="text-[var(--color-ink-muted)]">Sin eventos en la prensa en estos días.</p>
      ) : (
        <ul className="space-y-0.5">
          {Object.entries(TIPOS)
            .filter(([k]) => tiposPresentes.has(k))
            .map(([k, t]) => (
              <li key={k} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: t.color }} />
                <span className="text-[var(--color-ink-muted)]">{t.nombre}</span>
              </li>
            ))}
          <li className="pt-1 text-[10px] text-[var(--color-ink-faint)]">
            {datos.features.length} lugares · tamaño = gravedad
          </li>
        </ul>
      )}
    </div>
  );

  return (
    <>
      {datos && (
        <GeoJSON
          key={dias}
          data={datos}
          pointToLayer={(feature, latlng) => {
            const p = feature.properties as EventoProps;
            const aproximado = p.precision !== "localidad";
            return L.circleMarker(latlng, {
              radius: 4 + p.severidad * 2,
              color: "#ffffff",
              weight: 2,
              dashArray: aproximado ? "3 3" : undefined,
              fillColor: (TIPOS[p.tipo] ?? TIPOS.otro).color,
              fillOpacity: aproximado ? 0.55 : 0.9,
            });
          }}
          onEachFeature={(feature: Feature<Point>, layer) => {
            layer.bindPopup(popupEvento(feature.properties as EventoProps), { maxWidth: 280 });
          }}
        />
      )}
      {createPortal(panel, map.getContainer())}
    </>
  );
}
