"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { traer, type CapaDeptos, type Indice } from "@/lib/rindes/datos";
import { Historico } from "./Historico";

const Simulador = dynamic(() => import("./Simulador").then((m) => m.Simulador), {
  ssr: false,
  loading: () => <p className="p-5 text-[13px] text-[var(--color-ink-faint)]">Cargando el simulador...</p>,
});

const PESTANAS = [
  { clave: "historico", etiqueta: "Rindes históricos" },
  { clave: "simulador", etiqueta: "Simulador" },
] as const;

/** Sección Rindes: lo que rindió cada departamento y qué puede rendir un punto esta campaña. */
export function Rindes({ hoy }: { hoy: string }) {
  const [pestana, setPestana] = useState<(typeof PESTANAS)[number]["clave"]>("historico");
  const [visto, setVisto] = useState(false); // el simulador se monta al abrirlo y queda montado
  const [datos, setDatos] = useState<{ indice: Indice; capa: CapaDeptos } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([traer<Indice>("/datos/rindes/indice.json"), traer<CapaDeptos>("/datos/rindes/departamentos.json")])
      .then(([indice, capa]) => setDatos({ indice, capa }))
      .catch((e: Error) => setError(e.message));
  }, []);

  return (
    <div className="mx-auto flex max-w-[1500px] flex-col gap-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-[18px] font-semibold">Rindes</h1>
        <div role="tablist" className="flex gap-1 rounded-md bg-[var(--color-surface-muted)] p-1">
          {PESTANAS.map((p) => (
            <button
              key={p.clave}
              role="tab"
              aria-selected={pestana === p.clave}
              onClick={() => {
                setPestana(p.clave);
                if (p.clave === "simulador") setVisto(true);
              }}
              className={`rounded px-3 py-1 text-[13px] ${
                pestana === p.clave
                  ? "bg-[var(--color-surface)] font-medium shadow-sm"
                  : "text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
              }`}
            >
              {p.etiqueta}
            </button>
          ))}
        </div>
      </div>
      {error && <p className="text-[13px] text-[var(--color-danger)]">No se pudieron cargar los datos: {error}</p>}
      {!datos && !error && <p className="text-[13px] text-[var(--color-ink-faint)]">Cargando rindes...</p>}
      {datos && (
        <>
          <div hidden={pestana !== "historico"}>
            <Historico {...datos} />
          </div>
          {visto && (
            <div hidden={pestana !== "simulador"}>
              <Simulador {...datos} hoy={hoy} visible={pestana === "simulador"} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
