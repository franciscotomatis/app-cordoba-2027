"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { LayoutGrid, Menu, X } from "lucide-react";
import { Sidebar, type ItemMenu } from "./Sidebar";
import { ThemeToggle } from "./ThemeToggle";
import { EstadoConexion } from "@/components/EstadoConexion";
import { RegistrarServiceWorker } from "@/components/RegistrarServiceWorker";
import { LogoutButton } from "@/app/logout-button";

export function Shell({
  items,
  nombre,
  etiquetaRol,
  marca,
  cambiarApp = false,
  children,
}: {
  items: ItemMenu[];
  nombre: string;
  etiquetaRol: string;
  /** Marca del menú; por defecto, la de Multirriesgo. */
  marca?: React.ReactNode;
  /** Muestra el acceso a la pantalla para elegir entre las apps. */
  cambiarApp?: boolean;
  children: React.ReactNode;
}) {
  const [menuAbierto, setMenuAbierto] = useState(false);
  const pathname = usePathname();

  // Al navegar en el celular, el cajón se cierra solo.
  useEffect(() => {
    setMenuAbierto(false);
  }, [pathname]);

  return (
    <div className="flex h-full">
      {/* Menú fijo en escritorio */}
      <div className="hidden md:flex print:hidden">
        <Sidebar items={items} marca={marca} />
      </div>

      {/* Cajón en celular */}
      {menuAbierto && (
        <div
          className="fixed inset-0 z-[3000] bg-black/50 md:hidden"
          onClick={() => setMenuAbierto(false)}
        >
          <div
            className="h-full w-52"
            style={{ paddingTop: "env(safe-area-inset-top)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <Sidebar items={items} marca={marca} />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className="flex items-center gap-2 border-b print:hidden border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 sm:px-5 sm:py-2.5"
          style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}
        >
          <button
            onClick={() => setMenuAbierto((v) => !v)}
            className="-ml-1 rounded-md p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)] md:hidden"
            aria-label={menuAbierto ? "Cerrar menú" : "Abrir menú"}
          >
            {menuAbierto ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>

          <div className="flex min-w-0 items-baseline gap-2">
            <span className="truncate text-[13px] font-medium">{nombre}</span>
            <span className="mono hidden rounded bg-[var(--color-surface-muted)] px-1.5 py-0.5 text-[10px] tracking-wide text-[var(--color-ink-muted)] uppercase sm:inline">
              {etiquetaRol}
            </span>
          </div>

          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            {cambiarApp && (
              <Link
                href="/elegir"
                className="flex items-center gap-1 rounded-md px-1.5 py-1 text-[12px] text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]"
                title="Cambiar de app"
              >
                <LayoutGrid className="h-4 w-4" />
                <span className="hidden sm:inline">Cambiar de app</span>
              </Link>
            )}
            <EstadoConexion />
            <ThemeToggle />
            <LogoutButton />
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-auto">{children}</main>
        <RegistrarServiceWorker />
      </div>
    </div>
  );
}
