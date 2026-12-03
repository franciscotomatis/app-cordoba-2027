"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ImageOverlay, useMap } from "react-leaflet";
import L from "leaflet";
import { Pause, Play } from "lucide-react";

/**
 * Tope nuboso de GOES-19 (banda 13). Las imágenes las genera cada 10 minutos
 * procesos/goes/tope_nuboso.py y quedan en el bucket público "satelite" con un
 * índice de los últimos cuadros. Acá solo se muestran: el mapa no procesa nada.
 */

type Cuadro = { ruta: string; hora: string; tope_min: number | null };
type Indice = { limites: [[number, number], [number, number]]; actualizado: string; cuadros: Cuadro[] };

const BASE = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/satelite`;
const REVISAR_CADA_MS = 2 * 60 * 1000;
const PASO_ANIMACION_MS = 600;

// Misma escala que ESCALA en procesos/goes/tope_nuboso.py.
const LEYENDA = [
  { color: "rgb(200,200,200)", texto: "Nube baja o media (> −30 °C)" },
  { color: "rgb(40,110,230)", texto: "−30 a −40 °C" },
  { color: "rgb(20,140,50)", texto: "−40 a −50 °C" },
  { color: "rgb(240,170,20)", texto: "−50 a −60 °C · tormenta" },
  { color: "rgb(210,30,30)", texto: "−60 a −70 °C · tormenta fuerte" },
  { color: "rgb(90,0,60)", texto: "−70 a −80 °C · posible granizo" },
  { color: "rgb(230,120,240)", texto: "< −80 °C · tope que perfora" },
];

function horaLocal(iso: string) {
  return new Date(iso).toLocaleTimeString("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Argentina/Cordoba",
  });
}

function haceMinutos(iso: string) {
  return Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
}

export function CapaTopeNuboso() {
  const map = useMap();
  const [indice, setIndice] = useState<Indice | null>(null);
  const [error, setError] = useState(false);
  const [cuadro, setCuadro] = useState<number | null>(null); // null = el último
  const [animando, setAnimando] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let vigente = true;
    const cargar = () =>
      fetch(`${BASE}/tope/indice.json?v=${Math.floor(Date.now() / 60000)}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((d: Indice) => {
          if (!vigente) return;
          setIndice(d);
          setError(false);
        })
        .catch(() => vigente && setError(true));
    cargar();
    const id = setInterval(cargar, REVISAR_CADA_MS);
    return () => {
      vigente = false;
      clearInterval(id);
    };
  }, []);

  const total = indice?.cuadros.length ?? 0;

  useEffect(() => {
    if (!animando || total < 2) return;
    const id = setInterval(
      () => setCuadro((c) => ((c ?? total - 1) + 1) % total),
      PASO_ANIMACION_MS
    );
    return () => clearInterval(id);
  }, [animando, total]);

  // Que tocar el panel no mueva ni haga clic en el mapa.
  useEffect(() => {
    if (panelRef.current) {
      L.DomEvent.disableClickPropagation(panelRef.current);
      L.DomEvent.disableScrollPropagation(panelRef.current);
    }
  });

  const actual = indice && total > 0 ? indice.cuadros[cuadro ?? total - 1] : null;
  const ultimo = indice && total > 0 ? indice.cuadros[total - 1] : null;

  const panel = (
    <div
      ref={panelRef}
      className="absolute right-3 bottom-8 z-[1000] w-60 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)]/95 p-2.5 text-[11px] shadow-sm backdrop-blur"
    >
      <p className="mb-1 text-[10px] font-semibold tracking-wide text-[var(--color-ink-faint)] uppercase">
        Tope nuboso · GOES-19
      </p>
      {error && !indice ? (
        <p className="text-[var(--color-ink-muted)]">No se pudo cargar la imagen del satélite.</p>
      ) : !actual || !ultimo ? (
        <p className="text-[var(--color-ink-muted)]">Cargando...</p>
      ) : (
        <>
          <div className="mb-1.5 flex items-center gap-2">
            <button
              onClick={() => {
                if (animando) setCuadro(null);
                setAnimando((a) => !a);
              }}
              disabled={total < 2}
              title={animando ? "Detener" : "Animar las últimas horas"}
              className="rounded border border-[var(--color-border)] p-1 text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] disabled:opacity-40"
            >
              {animando ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            </button>
            <span className="mono">{horaLocal(actual.hora)}</span>
            <span className="text-[var(--color-ink-faint)]">
              {cuadro === null || cuadro === total - 1
                ? `hace ${haceMinutos(ultimo.hora)} min`
                : `cuadro ${(cuadro ?? 0) + 1} de ${total}`}
            </span>
          </div>
          <ul className="space-y-0.5">
            {LEYENDA.map((l) => (
              <li key={l.texto} className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: l.color }} />
                <span className="text-[var(--color-ink-muted)]">{l.texto}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-[10px] leading-snug text-[var(--color-ink-faint)]">
            Hora de inicio del barrido; la imagen llega unos 10 min después.
          </p>
        </>
      )}
    </div>
  );

  return (
    <>
      {actual && indice && (
        <ImageOverlay
          url={`${BASE}/${actual.ruta}`}
          bounds={indice.limites}
          opacity={0.85}
          interactive={false}
        />
      )}
      {createPortal(panel, map.getContainer())}
    </>
  );
}
