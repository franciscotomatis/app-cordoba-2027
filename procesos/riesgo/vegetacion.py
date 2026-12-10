"""Índice verde (NDVI de Sentinel-2): serie mensual del lote y ambientes de productividad."""
from datetime import date

import ee
import numpy as np
from shapely.geometry import mapping

from comun import png, redondear

S2 = "COPERNICUS/S2_SR_HARMONIZED"
SCL_VALIDO = [4, 5, 6, 7]  # vegetación, suelo desnudo, agua, sin clasificar


def _ndvi(img):
    scl = img.select("SCL")
    ok = scl.remap(SCL_VALIDO, [1] * len(SCL_VALIDO), 0)
    return img.normalizedDifference(["B8", "B4"]).rename("ndvi").updateMask(ok) \
        .copyProperties(img, ["system:time_start"])


def coleccion(geom, inicio, fin):
    return ee.ImageCollection(S2).filterBounds(geom).filterDate(inicio, fin) \
        .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 70)).map(_ndvi)


def serie_mensual(lote):
    geom = ee.Geometry(mapping(lote))
    hoy = date.today()
    meses = ee.List.sequence(0, (hoy.year - 2017) * 12 + hoy.month - 4)
    col = coleccion(geom, "2017-04-01", hoy.isoformat())

    def mes(k):
        ini = ee.Date("2017-04-01").advance(k, "month")
        mes_col = col.filterDate(ini, ini.advance(1, "month"))
        img = ee.Image(ee.Algorithms.If(mes_col.size().gt(0), mes_col.median(),
                                        ee.Image.constant(0).rename("ndvi").updateMask(0)))
        v = ee.Dictionary(img.reduceRegion(ee.Reducer.mean(), geom, 20, maxPixels=1e9)).get("ndvi", None)
        return ee.Feature(None, {"mes": ini.format("YYYY-MM"), "ndvi": v})

    filas = ee.FeatureCollection(meses.map(mes)).getInfo()["features"]
    return [{"mes": f["properties"]["mes"], "ndvi": redondear(f["properties"].get("ndvi"), 3)}
            for f in filas]


def maximo(grilla, inicio, fin):
    """NDVI máximo robusto (percentil 90) de la ventana sobre la grilla."""
    img = coleccion(grilla.caja(), inicio, fin).select("ndvi") \
        .reduce(ee.Reducer.percentile([90])).unmask(-2).toFloat()
    a = grilla.pixeles(img)
    a = (a[a.dtype.names[0]] if a.dtype.names else a).astype(np.float32)
    a[a < -1.5] = np.nan
    return a


def ambientes(picos, dentro):
    """Productividad relativa persistente: promedio de (NDVI del píxel / media del lote) por campaña."""
    rel = []
    for p in picos:
        if p is None:
            continue
        m = np.nanmean(p[dentro])
        if np.isfinite(m) and m > 0.3:
            rel.append(p / m)
    if not rel:
        return None, None
    with np.errstate(all="ignore"):
        r = np.nanmean(rel, axis=0)
    r[~dentro] = np.nan
    clases = {"bajo": redondear((r[dentro] < 0.9).mean() * 100, 1),
              "medio": redondear(((r[dentro] >= 0.9) & (r[dentro] <= 1.1)).mean() * 100, 1),
              "alto": redondear((r[dentro] > 1.1).mean() * 100, 1),
              "campanias": len(rel)}
    return png(r, "RdYlGn", 0.75, 1.25, dentro, 0.85), clases
