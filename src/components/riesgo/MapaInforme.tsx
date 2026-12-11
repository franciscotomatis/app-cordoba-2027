"use client";

import { useState } from "react";
import { GeoJSON, ImageOverlay } from "react-leaflet";
import MapaBase from "./MapaBase";
import type { Capas, Limites } from "@/lib/riesgo/tipos";
import { limitesDe } from "@/lib/riesgo/geo";
import { COLOR_CULTIVO, RAMPAS } from "@/lib/riesgo/escalas";
import { LeyendaCategorias, LeyendaContinua } from "./Leyenda";

type Opcion = { clave: string; etiqueta: string; png?: string; limites?: Limites; leyenda: React.ReactNode; nota: string };

const f = (x: number | undefined, d = 0) => (x == null ? "—" : x.toLocaleString("es-AR", { maximumFractionDigits: d }));

function opciones(capas: Capas | null, grupo: string): Opcion[] {
  if (!capas) return [];
  const l = capas.limites_lote;
  const r = capas.relieve;
  const todas: Record<string, Opcion[]> = {
    agua: [
      {
        clave: "rec", etiqueta: "Recurrencia", png: capas.recurrencia?.png, limites: l,
        leyenda: <LeyendaContinua titulo="Observaciones con agua" colores={RAMPAS.agua} min="0" max={f(capas.recurrencia?.vmax)} unidad="%" />,
        nota: "Qué parte de las pasadas satelitales desde 2015 vio agua en cada píxel. Lo más oscuro es lo que se anega más seguido.",
      },
      {
        clave: "anios", etiqueta: "Años con agua", png: capas.anios_con_agua?.png, limites: l,
        leyenda: <LeyendaContinua titulo="Años con agua alguna vez" colores={RAMPAS.azules} min="1" max={f(capas.anios_con_agua?.max)} unidad="años" />,
        nota: "En cuántos años distintos hubo agua al menos una vez: separa lo que se moja todos los años de lo excepcional.",
      },
    ],
    relieve: [
      {
        clave: "elev", etiqueta: "Elevación", png: r?.elevacion.png, limites: r?.limites,
        leyenda: <LeyendaContinua titulo="Altura sobre la cota mínima del lote" colores={RAMPAS.terreno} min="0" max={f(r?.elevacion.rango_m, 2)} unidad="m" />,
        nota: "Terreno desnudo GEM-15 (15 m). Azul y verde: lo más bajo; marrón y blanco: lo más alto.",
      },
      {
        clave: "bajos", etiqueta: "Bajos sin salida", png: r?.bajos.png, limites: r?.limites,
        leyenda: <LeyendaContinua titulo="Profundidad del agua estancada" colores={RAMPAS.azules.slice(2)} min="5 cm" max={r?.bajos.vmax_m ? `${f(r.bajos.vmax_m * 100)} cm o más` : "más"} />,
        nota: "Depresiones donde el agua no tiene por dónde salir por gravedad, con la lámina que quedaría si se llenaran.",
      },
      {
        clave: "rec", etiqueta: "Agua observada", png: capas.recurrencia?.png, limites: l,
        leyenda: <LeyendaContinua titulo="Observaciones con agua" colores={RAMPAS.agua} min="0" max={f(capas.recurrencia?.vmax)} unidad="%" />,
        nota: "Para contrastar: si los bajos del relieve coinciden con donde el satélite vio agua, el modelo de terreno es confiable.",
      },
    ],
    ambientes: [
      {
        clave: "amb", etiqueta: "Ambientes", png: capas.ambientes?.png, limites: l,
        leyenda: <LeyendaContinua titulo="NDVI frente al promedio del lote" colores={RAMPAS.productividad} min="−25 %" medio="promedio" max="+25 %" />,
        nota: "Promedio de las campañas de verano: rojo rinde por debajo del resto del lote, verde por encima, de forma persistente.",
      },
      {
        clave: "cult", etiqueta: `Cultivo ${capas.cultivo_ultimo?.campania ?? ""}`, png: capas.cultivo_ultimo?.png,
        limites: capas.cultivo_ultimo?.limites,
        leyenda: (
          <LeyendaCategorias
            titulo="Cultivo de verano"
            items={["Soja", "Maíz", "Girasol", "Sorgo", "No agrícola"].map((c) => ({ color: COLOR_CULTIVO[c], etiqueta: c }))}
          />
        ),
        nota: "Mapa Nacional de Cultivos (INTA – MAGyP), 30 m.",
      },
    ],
  };
  return (todas[grupo] ?? []).filter((o) => o.png && o.limites);
}

export default function MapaInforme({
  capas,
  grupo,
  contorno,
}: {
  capas: Capas | null;
  grupo: "agua" | "relieve" | "ambientes";
  contorno: GeoJSON.MultiPolygon;
}) {
  const ops = opciones(capas, grupo);
  const [elegida, setElegida] = useState(0);
  const [opacidad, setOpacidad] = useState(0.85);
  const o = ops[Math.min(elegida, ops.length - 1)];
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1.5 text-[12px]">
        {!capas && <span className="text-[var(--color-ink-faint)]">Cargando capas...</span>}
        {ops.map((x, i) => (
          <button
            key={x.clave}
            onClick={() => setElegida(i)}
            className={`rounded px-2 py-0.5 ${i === elegida ? "bg-[var(--color-accent)] text-white" : "border border-[var(--color-border)] hover:bg-[var(--color-surface-muted)]"}`}
          >
            {x.etiqueta}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-[11px] text-[var(--color-ink-muted)]">
          Opacidad
          <input type="range" min={0.2} max={1} step={0.05} value={opacidad} onChange={(e) => setOpacidad(+e.target.value)} className="w-20" />
        </label>
      </div>
      <div className="relative min-h-0 flex-1">
        <MapaBase limites={limitesDe(contorno)}>
          {o && <ImageOverlay key={o.clave} url={o.png!} bounds={o.limites!} opacity={opacidad} className="pixelado" />}
          <GeoJSON data={contorno} style={{ color: "#ffd84d", weight: 2, fill: false }} />
        </MapaBase>
        {o && <div className="pointer-events-none absolute bottom-2 left-2 z-[1000] max-w-[280px]">{o.leyenda}</div>}
      </div>
      {o && <p className="border-t border-[var(--color-border)] px-2.5 py-1.5 text-[11.5px] text-[var(--color-ink-muted)]">{o.nota}</p>}
    </div>
  );
}
