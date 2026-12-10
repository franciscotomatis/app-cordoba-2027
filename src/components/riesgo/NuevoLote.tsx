"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { EditorLote } from "./cargarMapa";
import { hectareas, leerArchivoLote } from "@/lib/riesgo/archivos";

const campo =
  "w-full rounded-md border border-[var(--color-border)] bg-[var(--color-canvas)] px-2.5 py-1.5 text-[13px] outline-none focus:border-[var(--color-accent)]";
const etiqueta = "mb-1 block text-[11px] font-medium uppercase tracking-wide text-[var(--color-ink-muted)]";
const boton =
  "rounded-md border border-[var(--color-border)] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--color-surface-muted)] disabled:opacity-50";

export function NuevoLote() {
  const router = useRouter();
  const [nombre, setNombre] = useState("");
  const [titular, setTitular] = useState("");
  const [cuit, setCuit] = useState("");
  const [geometria, setGeometria] = useState<GeoJSON.MultiPolygon | null>(null);
  const [dibujando, setDibujando] = useState(false);
  const [puntos, setPuntos] = useState<number[][]>([]);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function subir(e: React.ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0];
    if (!archivo) return;
    setError(null);
    try {
      setGeometria(await leerArchivoLote(archivo));
      setPuntos([]);
      setDibujando(false);
      if (!nombre) setNombre(archivo.name.replace(/\.(kmz|kml|geojson|json)$/i, ""));
    } catch (err) {
      setError((err as Error).message);
    }
    e.target.value = "";
  }

  function cerrarDibujo() {
    if (puntos.length < 3) {
      setError("Marcá al menos 3 puntos.");
      return;
    }
    setGeometria({ type: "MultiPolygon", coordinates: [[[...puntos, puntos[0]]]] });
    setPuntos([]);
    setDibujando(false);
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!geometria) {
      setError("Falta el lote: dibujalo o subí un archivo.");
      return;
    }
    setGuardando(true);
    setError(null);
    const { data, error } = await createClient().rpc("rl_crear_lote", {
      p_nombre: nombre.trim(),
      p_titular: titular.trim() || null,
      p_cuit: cuit.trim() || null,
      p_geojson: geometria,
    });
    setGuardando(false);
    if (error) {
      setError(error.message);
      return;
    }
    router.push(`/riesgo/lote/${data}`);
  }

  return (
    <div className="flex h-full flex-col lg:flex-row">
      <form onSubmit={guardar} className="space-y-3.5 overflow-auto p-4 lg:w-[340px] lg:shrink-0">
        <h1 className="text-[16px] font-semibold">Nuevo lote</h1>
        <div>
          <label className={etiqueta}>Nombre del lote</label>
          <input required value={nombre} onChange={(e) => setNombre(e.target.value)} className={campo} />
        </div>
        <div>
          <label className={etiqueta}>Titular (opcional)</label>
          <input value={titular} onChange={(e) => setTitular(e.target.value)} className={campo} />
        </div>
        <div>
          <label className={etiqueta}>CUIT (opcional)</label>
          <input value={cuit} onChange={(e) => setCuit(e.target.value)} className={campo} inputMode="numeric" />
        </div>

        <div className="space-y-2 rounded-md border border-[var(--color-border)] p-3">
          <p className="text-[12.5px] font-medium">Polígono</p>
          <label className={`${boton} inline-block cursor-pointer`}>
            Subir KML, KMZ o GeoJSON
            <input type="file" accept=".kml,.kmz,.geojson,.json" onChange={subir} className="hidden" />
          </label>
          <div className="flex flex-wrap gap-2">
            {!dibujando ? (
              <button type="button" className={boton} onClick={() => { setDibujando(true); setPuntos([]); setGeometria(null); }}>
                Dibujar en el mapa
              </button>
            ) : (
              <>
                <button type="button" className={boton} onClick={cerrarDibujo}>Cerrar polígono</button>
                <button type="button" className={boton} onClick={() => setPuntos((p) => p.slice(0, -1))} disabled={!puntos.length}>
                  Deshacer punto
                </button>
                <button type="button" className={boton} onClick={() => { setDibujando(false); setPuntos([]); }}>
                  Cancelar
                </button>
              </>
            )}
          </div>
          {dibujando && (
            <p className="text-[12px] text-[var(--color-ink-muted)]">
              Hacé clic en cada esquina del lote y después en <b>Cerrar polígono</b>.
            </p>
          )}
          {geometria && (
            <p className="mono text-[12px]">
              {hectareas(geometria).toLocaleString("es-AR", { maximumFractionDigits: 1 })} ha ·{" "}
              {geometria.coordinates.length} polígono{geometria.coordinates.length > 1 ? "s" : ""}
            </p>
          )}
        </div>

        {error && <p className="text-[12px] text-[var(--color-danger)]" role="alert">{error}</p>}

        <button
          type="submit"
          disabled={guardando}
          className="w-full rounded-md bg-[var(--color-accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-50"
        >
          {guardando ? "Guardando..." : "Guardar y pedir informe"}
        </button>
        <p className="text-[11.5px] text-[var(--color-ink-faint)]">
          El informe se procesa en segundo plano y tarda entre 5 y 20 minutos según el tamaño del lote.
        </p>
      </form>
      <div className="min-h-[420px] flex-1">
        <EditorLote geometria={geometria} dibujando={dibujando} puntos={puntos} onPunto={(p) => setPuntos((ps) => [...ps, p])} />
      </div>
    </div>
  );
}
