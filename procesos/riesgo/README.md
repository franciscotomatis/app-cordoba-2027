# Procesador de "Riesgo de lote"

Arma el informe de un lote (cultivos, agua, relieve, vegetación, suelo, clima, rinde) y lo deja en
`rl_informe.resultado` y `rl_informe.capas`. La web solo inserta pedidos; esto los completa.

```bash
pip install -r requirements.txt
python informe_lote.py --cola                     # pedidos pendientes (usa MIGRATION_DB_URL de .env.local)
python informe_lote.py --geojson lote.geojson     # prueba sin base, deja el JSON en salidas/
```

- `parametrico/` es copia del motor de `RECORRIDAS/parametrico-inundacion` (radar + óptico + lluvia).
- Mapa Nacional de Cultivos: GeoTIFF optimizados publicados como release `mnc-v1` del repo; se leen
  solo los bloques del lote. `MNC_ORIGEN` permite apuntar a una carpeta local.
- `datos/rindes_departamento.csv`: rindes por departamento del MAGyP (1990 en adelante).
- En GitHub Actions (`.github/workflows/informe-lote.yml`) necesita los secretos `RIESGO_DB_URL` y
  `GEE_CUENTA_SERVICIO`.
