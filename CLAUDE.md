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

- `src/app/(dashboard)/` — secciones: resumen (`page.tsx`), `mapa`, `tiempo`, `rindes`, `clientes`, `fotos`, `peritos`, `siniestros`, `admin`.
- `src/app/api/` — `lotes`, `lotes/[loteId]/{clima,ndvi,ndvi/imagen}`, `fotos/*`, `clima/{grilla,actualizar}`, `siniestros/asignar`, `admin/usuarios`.
- `src/components/` — `dashboard/`, `mapa/` (capas y filtros), `siniestros/`, `fotos/`.
- `src/lib/` — lógica pura: `informe.ts` (PDF), `copernicus.ts` + `ndvi.ts` (satélite), `graficos.ts`, `permisos.ts` / `permisos-server.ts`, `colores.ts`, `campania.ts`, `cola.ts` (offline), `supabase/`.
- `procesos/goes/` — tope nuboso de GOES-19 (Python). Lo corre GitHub Actions cada 10 min (`.github/workflows/tope-nuboso.yml`) y deja los PNG + `indice.json` en el bucket público `satelite`; la sección Tiempo solo los muestra (`CapaTopeNuboso`).
- `src/lib/noticias.ts` + `api/noticias/{,actualizar}` — eventos de tiempo severo de la prensa: Google Noticias → Claude (`ANTHROPIC_API_KEY`) → Georef. Cron diario; capa `CapaNoticias` en la sección Tiempo.
- **Sección Rindes** (`src/components/rindes/`, `src/lib/rindes/`, `api/rindes/clima`): rindes oficiales por departamento según año Niño/Niña y simulador por punto. El motor (`motor.ts`, `simulacion.ts`, `ajuste.ts`) corre en el navegador; se calibra y valida con `procesos/rindes/volcar.ts` y `estadistica.py` (coeficientes en `coeficientes.json`). Los datos de `public/datos/` los arma `procesos/rindes/` y el clima por celda vive en el release `clima-v1` (su índice, `clima-indice.json`, va siempre junto con ese archivo).
- **App Riesgo de lote** (para bancos y aseguradoras; convive en el mismo proyecto y base, se entra con el permiso `app:riesgo`): después del login, `/elegir` deja elegir entre Multirriesgo y esta app. Rutas en `src/app/riesgo/` (lotes, nuevo, `lote/[id]`, finanzas), componentes en `src/components/riesgo/`, lógica en `src/lib/riesgo/` (el simulador de anegamiento corre en `simulador.worker.ts`). Tablas `rl_lote` y `rl_informe` (migración 0040). La web solo pide informes; los arma `procesos/riesgo/informe_lote.py` (Earth Engine, Mapa Nacional de Cultivos desde el release `mnc-v1`, AquaCrop), cada 15 min en `.github/workflows/informe-lote.yml` o a mano con `--cola`. Finanzas usa APIs públicas (BCRA, dolarapi, pizarra BCR) en `src/lib/riesgo/mercado.ts`.
- `supabase/migrations/` — 41 migraciones `00NN_nombre.sql`, incrementales. Nunca editar una ya aplicada: agregar la siguiente.

## Reglas del proyecto

- **Todo en español**: nombres de archivos, variables, funciones, commits y UI.
- Commits en español, en indicativo, describiendo el efecto para el usuario ("Las imágenes de NDVI del informe respetan la forma del lote"). Sin prefijos `feat:`/`fix:`.
- Roles `admin` / `perito` / `cliente` / `lectura`, aplicados con **RLS en Postgres**, no en el cliente. Un `cliente` solo ve sus lotes.
- Nada de datos sensibles ni claves en el bundle del navegador. Credenciales (`service_role`, Copernicus, `CRON_SECRET`, Resend, Anthropic) solo como env vars server-side; las carga Francisco a mano en Vercel.
- Crons diarios en `vercel.json`: `/api/clima/actualizar` (10:00 UTC, capa de lluvia provincial) y `/api/noticias/actualizar` (10:30 UTC, noticias del tiempo). Lo que corre cada 10 min va en GitHub Actions, porque Vercel Hobby solo permite crons diarios.
- **Aviso recurrente de Supabase `rls_disabled_in_public`**: es siempre `spatial_ref_sys`, de PostGIS. No hay fuga de datos y no se puede arreglar desde el proyecto. Está todo verificado y explicado en `supabase/migrations/0033_spatial_ref_sys.sql`; para re-confirmarlo, `node scripts/chequeo-rls.mjs`. No volver a investigarlo desde cero.

## Cómo quiero que trabajes acá

- Andá al archivo directo (los de arriba cubren casi todo) en vez de explorar.
- Respuestas cortas y estructuradas. Sin resumir el diff: lo leo yo.
- Hacé el cambio y contá el resultado; no pidas confirmación para lo que ya está pedido.
