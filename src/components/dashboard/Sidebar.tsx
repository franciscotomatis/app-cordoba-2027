"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Marca } from "@/components/Marca";
import {
  LayoutDashboard,
  Map,
  Users,
  ClipboardList,
  Camera,
  HardHat,
  Settings,
  Layers,
  PlusSquare,
  Landmark,
  CloudSun,
  Wheat,
} from "lucide-react";

const ICONOS: Record<string, React.ComponentType<{ className?: string }>> = {
  resumen: LayoutDashboard,
  mapa: Map,
  clientes: Users,
  siniestros: ClipboardList,
  fotos: Camera,
  peritos: HardHat,
  admin: Settings,
  tiempo: CloudSun,
  rindes: Wheat,
  lotes: Layers,
  nuevo: PlusSquare,
  finanzas: Landmark,
};

export type ItemMenu = { clave: string; etiqueta: string; href: string };

export function Sidebar({ items, marca }: { items: ItemMenu[]; marca?: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <nav className="flex w-52 shrink-0 flex-col border-r border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="px-4 py-4">
        {marca ?? <Marca />}
      </div>

      <ul className="flex flex-1 flex-col gap-0.5 px-2 py-2">
        {items.map(({ clave, etiqueta, href }) => {
          const Icono = ICONOS[clave] ?? LayoutDashboard;
          const activo =
            href === "/" || href === "/riesgo"
              ? pathname === href || (href === "/riesgo" && pathname.startsWith("/riesgo/lote"))
              : pathname.startsWith(href);
          return (
            <li key={href}>
              <Link
                href={href}
                prefetch
                className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] transition-colors ${
                  activo
                    ? "bg-[var(--color-accent-soft)] font-medium text-[var(--color-accent)]"
                    : "text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]"
                }`}
              >
                <Icono className="h-4 w-4" />
                {etiqueta}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
