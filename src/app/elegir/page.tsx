import Link from "next/link";
import { redirect } from "next/navigation";
import { Marca } from "@/components/Marca";
import { MarcaRiesgo } from "@/components/riesgo/MarcaRiesgo";
import { sesion } from "@/lib/riesgo/acceso";

/** Después del login: a qué app entrar. Si el usuario tiene una sola, va directo. */
export default async function ElegirApp() {
  const { entraRiesgo, entraMultirriesgo, nombre } = await sesion();
  if (!entraRiesgo) redirect("/");
  if (!entraMultirriesgo) redirect("/riesgo");

  const tarjeta =
    "block rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-5 transition-colors hover:border-[var(--color-accent)]";

  return (
    <div className="flex flex-1 items-center justify-center px-4">
      <div className="w-full max-w-xl">
        <p className="mb-1 text-[12px] text-[var(--color-ink-muted)]">{nombre}</p>
        <h1 className="mb-5 text-[18px] font-semibold">¿A qué app querés entrar?</h1>
        <div className="grid gap-3 sm:grid-cols-2">
          <Link href="/" className={tarjeta}>
            <Marca />
            <p className="mt-3 text-[12.5px] text-[var(--color-ink-muted)]">
              Lotes asegurados, siniestros, peritos y fotos de campo.
            </p>
          </Link>
          <Link href="/riesgo" className={tarjeta}>
            <MarcaRiesgo />
            <p className="mt-3 text-[12.5px] text-[var(--color-ink-muted)]">
              Historia de cultivos, agua, relieve y rinde de un lote para evaluar créditos, y
              estrategias de venta y financiación.
            </p>
          </Link>
        </div>
      </div>
    </div>
  );
}
