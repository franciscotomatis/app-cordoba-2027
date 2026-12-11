/** Leyendas de mapa: barra de color continua o lista de categorías, sobre fondo legible. */

const caja =
  "pointer-events-auto rounded-md border border-[var(--color-border)] bg-[var(--color-surface)]/95 px-2.5 py-2 text-[11px] shadow-sm backdrop-blur";

export function LeyendaContinua({
  titulo,
  colores,
  min,
  max,
  unidad,
  medio,
}: {
  titulo: string;
  colores: readonly string[];
  min: number | string;
  max: number | string;
  unidad?: string;
  medio?: number | string;
}) {
  return (
    <div className={caja} style={{ minWidth: 180 }}>
      <p className="mb-1 font-medium text-[var(--color-ink)]">{titulo}</p>
      <div className="h-2.5 w-full rounded-sm" style={{ background: `linear-gradient(to right, ${colores.join(", ")})` }} />
      <div className="mono mt-0.5 flex justify-between text-[10.5px] text-[var(--color-ink-muted)]">
        <span>{min}</span>
        {medio != null && <span>{medio}</span>}
        <span>
          {max}
          {unidad ? ` ${unidad}` : ""}
        </span>
      </div>
    </div>
  );
}

export function LeyendaCategorias({ titulo, items }: { titulo: string; items: { color: string; etiqueta: string }[] }) {
  return (
    <div className={caja}>
      <p className="mb-1 font-medium text-[var(--color-ink)]">{titulo}</p>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-0.5">
        {items.map((i) => (
          <li key={i.etiqueta} className="flex items-center gap-1.5 text-[var(--color-ink-muted)]">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: i.color }} />
            {i.etiqueta}
          </li>
        ))}
      </ul>
    </div>
  );
}
