/** Marca de la app Riesgo de lote: tipografía, como la de Multirriesgo, en los azules de Ocean Tide. */
export function MarcaRiesgo({ tamanio = "normal" }: { tamanio?: "normal" | "grande" }) {
  const grande = tamanio === "grande";
  return (
    <div className="flex items-center gap-2">
      <div
        className={`flex shrink-0 items-center justify-center rounded-md font-bold tracking-tight text-white ${
          grande ? "h-8 w-8 text-[14px]" : "h-7 w-7 text-[12.5px]"
        }`}
        style={{ background: "linear-gradient(135deg, #0b6fa4, #1aa99c)" }}
        aria-hidden
      >
        RL
      </div>
      <div className="leading-tight">
        <p className={`font-semibold ${grande ? "text-[14px]" : "text-[13px]"}`}>Riesgo de lote</p>
        <p className="mono text-[10px] text-[var(--color-ink-faint)]">Bancos y aseguradoras</p>
      </div>
    </div>
  );
}
