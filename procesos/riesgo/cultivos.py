"""Historia de cultivos del lote según el Mapa Nacional de Cultivos (INTA/MAGyP, 30 m).

Los rasters están como GeoTIFF optimizados para la nube: se leen solo los bloques del lote,
desde una carpeta local o por HTTP (`MNC_ORIGEN`).
"""
import os

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.features import geometry_mask
from rasterio.vrt import WarpedVRT
from rasterio.windows import from_bounds
from shapely.geometry import mapping

ORIGEN = os.environ.get(
    "MNC_ORIGEN", "https://github.com/franciscotomatis/app-cordoba-2027/releases/download/mnc-v1")
CAMPANIAS = ["2019_2020", "2020_2021", "2021_2022", "2022_2023", "2023_2024", "2024_2025"]

VERANO = {10: "Maíz", 11: "Soja", 12: "Girasol", 13: "Poroto", 14: "Caña de azúcar", 15: "Algodón",
          16: "Maní", 17: "Arroz", 18: "Sorgo", 19: "Girasol", 21: "Barbecho", 22: "No agrícola",
          26: "Papa", 27: "Verdeo de maíz", 28: "Verdeo de sorgo", 30: "Tabaco"}
INVIERNO = {6: "Garbanzo", 16: "Cereales de invierno", 17: "Otros cultivos", 18: "Barbecho",
            19: "Caña de azúcar", 20: "No agrícola", 24: "Arveja", 26: "Papa"}
COLORES = {"Maíz": "#e0b000", "Soja": "#3c9a3c", "Girasol": "#c86ad8", "Sorgo": "#b5562d",
           "Cereales de invierno": "#5b8fd6", "Barbecho": "#bdb29b", "No agrícola": "#7d7d7d"}


def ruta(temporada, campania):
    nombre = f"MNC_{temporada}_{campania}.tif"
    if ORIGEN.startswith("http"):
        return f"/vsicurl/{ORIGEN}/{nombre}"
    local = os.path.join(ORIGEN, nombre)
    return local if os.path.exists(local) else local.replace(campania, campania.replace("_", "-"))


def leer(temporada, campania, grilla):
    """Clases del MNC remuestreadas (vecino más cercano) a una GrillaGrados."""
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY="3",
                      CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif"):
        with rasterio.open(ruta(temporada, campania)) as r:
            with WarpedVRT(r, crs="EPSG:4326", transform=grilla.transform, width=grilla.ancho,
                           height=grilla.alto, resampling=Resampling.nearest, nodata=255) as v:
                a = v.read(1)
    return np.where(np.isfinite(a), a, 255).astype(np.uint8)


def _porcentajes(clases, dentro, nombres):
    v, c = np.unique(clases[dentro], return_counts=True)
    total = c.sum()
    salida = {}
    for valor, n in zip(v.tolist(), c.tolist()):
        if valor in nombres:
            salida[nombres[valor]] = salida.get(nombres[valor], 0) + round(100 * n / total, 1)
    return dict(sorted(salida.items(), key=lambda kv: -kv[1]))


def secuencia(verano, invierno):
    """Rótulo de la rotación de la campaña con lo dominante de cada temporada."""
    v = next(iter(verano), None)
    i = next(iter(invierno), None)
    cereal = i == "Cereales de invierno" and invierno[i] >= 40
    if v == "Soja":
        return "Cereal de invierno / soja de segunda" if cereal else "Soja de primera"
    if v == "Maíz":
        return "Cereal de invierno / maíz de segunda" if cereal else "Maíz"
    if v is None:
        return "Sin dato"
    return f"Cereal de invierno / {v.lower()}" if cereal else v


def historia(grilla):
    """Por campaña: % del lote por cultivo en verano e invierno, y las matrices de clase."""
    filas, clases = [], {}
    for c in CAMPANIAS:
        try:
            ver = leer("verano", c, grilla)
            inv = leer("invierno", c, grilla)
        except rasterio.errors.RasterioIOError:
            continue
        pv = _porcentajes(ver, grilla.dentro, VERANO)
        pi = _porcentajes(inv, grilla.dentro, INVIERNO)
        filas.append({"campania": c.replace("_", "/"), "verano": pv, "invierno": pi,
                      "secuencia": secuencia(pv, pi)})
        clases[c] = (ver, inv)
    return filas, clases


def mascara_lote(lote, grilla):
    return ~geometry_mask([mapping(lote)], (grilla.alto, grilla.ancho), grilla.transform)
