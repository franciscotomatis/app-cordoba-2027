"use client";

import { Download } from "lucide-react";

type Fila = Record<string, string | number | null>;

/** Descarga la cartera como CSV (separador ";" y coma decimal, como lo abre Excel en español). */
export function ExportarCartera({ filas }: { filas: Fila[] }) {
  function descargar() {
    if (!filas.length) return;
    const columnas = Object.keys(filas[0]);
    const celda = (v: string | number | null) => {
      const t = v == null ? "" : typeof v === "number" ? String(v).replace(".", ",") : v;
      return /[";\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    const csv = [columnas.join(";"), ...filas.map((f) => columnas.map((c) => celda(f[c])).join(";"))].join("\r\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `cartera-riesgo-de-lote-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <button
      onClick={descargar}
      disabled={!filas.length}
      className="flex items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-[12.5px] hover:bg-[var(--color-surface-muted)] disabled:opacity-50"
    >
      <Download className="h-3.5 w-3.5" /> Exportar
    </button>
  );
}
