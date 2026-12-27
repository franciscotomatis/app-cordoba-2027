import { FASES, type Fase } from "@/lib/rindes/datos";

export const claseCampo =
  "h-8 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-[13px] text-[var(--color-ink)]";

export function Campo({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-[11.5px] text-[var(--color-ink-muted)]">
      {etiqueta}
      {children}
    </label>
  );
}

export function Opciones<T extends string>({
  etiqueta,
  valor,
  opciones,
  cambiar,
}: {
  etiqueta: string;
  valor: T;
  opciones: { clave: T; etiqueta: string; color?: string }[];
  cambiar: (v: T) => void;
}) {
  return (
    <div className="flex flex-col gap-1 text-[11.5px] text-[var(--color-ink-muted)]">
      <span>{etiqueta}</span>
      <div role="group" aria-label={etiqueta} className="flex h-8 overflow-hidden rounded-md border border-[var(--color-border)]">
        {opciones.map((o) => (
          <button
            key={o.clave}
            type="button"
            aria-pressed={valor === o.clave}
            onClick={() => cambiar(o.clave)}
            className={`flex items-center gap-1.5 border-r border-[var(--color-border)] px-2.5 text-[12.5px] last:border-r-0 ${
              valor === o.clave
                ? "bg-[var(--color-accent-soft)] font-medium text-[var(--color-accent)]"
                : "bg-[var(--color-surface)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
            }`}
          >
            {o.color && <span className="h-2 w-2 rounded-full" style={{ background: o.color }} />}
            {o.etiqueta}
          </button>
        ))}
      </div>
    </div>
  );
}

export type FiltroFase = "todas" | Fase;
export const OPCIONES_FASE: { clave: FiltroFase; etiqueta: string; color?: string }[] = [
  { clave: "todas", etiqueta: "Todos" },
  ...FASES,
];
