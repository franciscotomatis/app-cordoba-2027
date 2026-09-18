@AGENTS.md

# Multirriesgo Córdoba

Gestión de lotes asegurados y siniestros agrícolas. Producción en Vercel.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind 4 · Supabase (Postgres + PostGIS + Auth + Storage) · Leaflet + react-leaflet · Recharts · jsPDF + autotable · exceljs · Resend · Playwright.

## Comandos

```bash
npm run dev            # local en :3000
npm run build / lint
node scripts/qa-<tema>.cjs    # QA end-to-end con Playwright (26 scripts)
```

## Mapa del código

- `src/app/(dashboard)/` — secciones: resumen (`page.tsx`), `mapa`, `clientes`, `fotos`, `peritos`, `siniestros`, `admin`.
- `src/app/api/` — `lotes`, `lotes/[loteId]/{clima,ndvi,ndvi/imagen}`, `fotos/*`, `clima/{grilla,actualizar}`, `siniestros/asignar`, `admin/usuarios`.
- `src/components/` — `dashboard/`, `mapa/` (capas y filtros), `siniestros/`, `fotos/`.
- `src/lib/` — lógica pura: `informe.ts` (PDF), `copernicus.ts` + `ndvi.ts` (satélite), `graficos.ts`, `permisos.ts` / `permisos-server.ts`, `colores.ts`, `campania.ts`, `cola.ts` (offline), `supabase/`.
- `supabase/migrations/` — 36 migraciones `00NN_nombre.sql`, incrementales. Nunca editar una ya aplicada: agregar la siguiente.

## Reglas del proyecto

- **Todo en español**: nombres de archivos, variables, funciones, commits y UI.
- Commits en español, en indicativo, describiendo el efecto para el usuario ("Las imágenes de NDVI del informe respetan la forma del lote"). Sin prefijos `feat:`/`fix:`.
- Roles `admin` / `perito` / `cliente` / `lectura`, aplicados con **RLS en Postgres**, no en el cliente. Un `cliente` solo ve sus lotes.
- Nada de datos sensibles ni claves en el bundle del navegador. Credenciales (`service_role`, Copernicus, `CRON_SECRET`, Resend) solo como env vars server-side; las carga Francisco a mano en Vercel.
- El cron diario (`vercel.json` → `/api/clima/actualizar`, 10:00 UTC) alimenta la capa de lluvia provincial.
- **Aviso recurrente de Supabase `rls_disabled_in_public`**: es siempre `spatial_ref_sys`, de PostGIS. No hay fuga de datos y no se puede arreglar desde el proyecto. Está todo verificado y explicado en `supabase/migrations/0033_spatial_ref_sys.sql`; para re-confirmarlo, `node scripts/chequeo-rls.mjs`. No volver a investigarlo desde cero.

## Cómo quiero que trabajes acá

- Andá al archivo directo (los de arriba cubren casi todo) en vez de explorar.
- Respuestas cortas y estructuradas. Sin resumir el diff: lo leo yo.
- Hacé el cambio y contá el resultado; no pidas confirmación para lo que ya está pedido.
