"""Descarga de Sentinel-1 VV y agua permanente JRC desde Google Earth Engine, píxel a píxel.

Se baja el VV crudo (dB) de cada pasada sobre la grilla del lote, así el umbral y el
filtro se pueden cambiar sin volver a bajar. Cada pasada queda en ./cache/vv/.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import ee
import numpy as np
import pandas as pd

S1 = "COPERNICUS/S1_GRD"
JRC = "JRC/GSW1_4/GlobalSurfaceWater"
TRANSICIONES_PERMANENTES = [1, 2, 7]  # permanente, nueva permanente, estacional a permanente
SIN_DATO = -9999


def iniciar(proyecto):
    ee.Initialize(project=proyecto)


def _area(grilla, crs):
    caja = ee.Geometry.Rectangle([grilla.x0, grilla.y0, grilla.x0 + grilla.ncol * grilla.px, grilla.ymax],
                                 crs, False)
    return caja


def _coleccion(geom, fecha_inicio, fecha_fin, orbita=None):
    col = (ee.ImageCollection(S1).filterBounds(geom).filterDate(fecha_inicio, fecha_fin)
           .filter(ee.Filter.eq("instrumentMode", "IW"))
           .filter(ee.Filter.listContains("transmitterReceiverPolarisation", "VV"))
           .select("VV"))
    if orbita is not None:
        col = col.filter(ee.Filter.eq("relativeOrbitNumber_start", int(orbita)))
    return col


def orbitas(grilla, crs, fecha_inicio):
    """Pasadas por órbita relativa y sentido (ascendente/descendente) sobre el lote."""
    col = _coleccion(_area(grilla, crs), fecha_inicio, date.today().isoformat())
    o, p, t = (col.aggregate_array(k).getInfo() for k in
               ("relativeOrbitNumber_start", "orbitProperties_pass", "system:time_start"))
    df = pd.DataFrame({"orbita": o, "sentido": p, "fecha": pd.to_datetime(t, unit="ms")})
    return (df.groupby(["orbita", "sentido"])
              .agg(pasadas=("fecha", "size"), desde=("fecha", "min"), hasta=("fecha", "max"))
              .reset_index().sort_values("pasadas", ascending=False))


def _pixeles(imagen, grilla, crs):
    arr = _pixeles_crudo(imagen, grilla, crs)
    return arr[arr.dtype.names[0]] if arr.dtype.names else arr


def _pixeles_crudo(imagen, grilla, crs):
    """Array estructurado (un campo por banda) de la imagen sobre la grilla."""
    pedido = {
        "expression": imagen,
        "fileFormat": "NUMPY_NDARRAY",
        "grid": {
            "dimensions": {"width": grilla.ncol, "height": grilla.nfil},
            "affineTransform": {"scaleX": grilla.px, "shearX": 0, "translateX": grilla.x0,
                                "shearY": 0, "scaleY": -grilla.px, "translateY": grilla.ymax},
            "crsCode": crs,
        },
    }
    return ee.data.computePixels(pedido)


def jrc(grilla, crs, carpeta_cache):
    """Agua permanente y huella de agua histórica (alguna vez con agua, 1984-2021) del JRC."""
    ruta = Path(carpeta_cache) / f"jrc_{grilla.px}m.npz"
    if not ruta.exists():
        gsw = ee.Image(JRC)
        img = (gsw.select("transition")
               .remap(TRANSICIONES_PERMANENTES, [1] * len(TRANSICIONES_PERMANENTES), 0)
               .unmask(0).rename("permanente")
               .addBands(gsw.select("max_extent").unmask(0).rename("huella")).toByte())
        pedido = _pixeles_crudo(img, grilla, crs)
        np.savez(ruta, permanente=pedido["permanente"], huella=pedido["huella"])
    d = np.load(ruta)
    return d["permanente"].astype(bool), d["huella"].astype(bool)


def bajar_s2(grilla, crs, cfg, carpeta_cache, aviso=print, hilos=16):
    """Sentinel-2 (L1C armonizado) por día: MNDWI y probabilidad de nube (%).

    Devuelve (fechas, mndwi t×fil×col, nube t×fil×col), con NaN donde no hay dato.
    """
    carpeta = Path(carpeta_cache) / f"s2_{grilla.px}m"
    carpeta.mkdir(parents=True, exist_ok=True)
    area = _area(grilla, crs)
    hoy = date.today().isoformat()
    s2 = (ee.ImageCollection("COPERNICUS/S2_HARMONIZED").filterBounds(area)
          .filterDate(cfg["fecha_inicio"], hoy)
          .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", cfg["s2_nubosidad_escena_max"])))
    nubes = ee.ImageCollection("COPERNICUS/S2_CLOUD_PROBABILITY").filterBounds(area)
    dias = sorted({pd.Timestamp(t, unit="ms").strftime("%Y-%m-%d")
                   for t in s2.aggregate_array("system:time_start").getInfo()})
    faltan = [d for d in dias if not (carpeta / f"{d}.npz").exists()]
    if faltan:
        aviso(f"  bajando {len(faltan)} días de Sentinel-2 de {len(dias)} "
              f"(~{len(faltan) * grilla.nfil * grilla.ncol * 4 / 1e6:.0f} MB)…")

    def bajar(d):
        ini = ee.Date(d)
        fin = ini.advance(1, "day")
        escena = s2.filterDate(ini, fin).mosaic()
        mndwi = escena.normalizedDifference(["B3", "B11"])
        # Sin probabilidad de nube ese día: se usa la máscara QA60 de la escena (nube = 100).
        qa = escena.select("QA60")
        qa_nube = qa.bitwiseAnd(1 << 10).Or(qa.bitwiseAnd(1 << 11)).gt(0).multiply(100)
        prob = (ee.ImageCollection([qa_nube.rename("probability").toInt16()])
                .merge(nubes.filterDate(ini, fin).select("probability").map(lambda i: i.toInt16()))
                .mosaic())
        img = (mndwi.multiply(10_000).unmask(-32_768).rename("mndwi")
               .addBands(prob.unmask(255).rename("nube")).toInt16())
        for intento in range(3):
            try:
                r = _pixeles_crudo(img, grilla, crs)
                np.savez(carpeta / f"{d}.npz", mndwi=r["mndwi"], nube=r["nube"])
                return
            except ee.EEException as e:
                error = e
        aviso(f"  S2 {d}: no se pudo bajar ({error}); se omite")

    with ThreadPoolExecutor(hilos) as ex:
        list(ex.map(bajar, faltan))

    dias = [d for d in dias if (carpeta / f"{d}.npz").exists()]
    datos = [np.load(carpeta / f"{d}.npz") for d in dias]
    mndwi = np.stack([x["mndwi"] for x in datos]).astype(np.float32)
    nube = np.stack([x["nube"] for x in datos]).astype(np.float32)
    sin_dato = mndwi <= -32_767
    mndwi = mndwi / 10_000
    mndwi[sin_dato] = np.nan
    nube[sin_dato | (nube == 255)] = np.nan
    return pd.to_datetime(dias), mndwi, nube


def bajar_lluvia(lon, lat, fecha_inicio, carpeta_cache):
    """Lluvia diaria CHIRPS (mm) en el punto. Se vuelve a bajar si la caché tiene más de un día."""
    ruta = Path(carpeta_cache) / "chirps.csv"
    if not ruta.exists() or date.fromtimestamp(ruta.stat().st_mtime) < date.today():
        col = (ee.ImageCollection("UCSB-CHG/CHIRPS/DAILY").select("precipitation")
               .filterDate(fecha_inicio, date.today().isoformat()))
        filas = col.getRegion(ee.Geometry.Point(lon, lat), 5566).getInfo()
        df = pd.DataFrame(filas[1:], columns=filas[0])
        df["fecha"] = pd.to_datetime(df.time, unit="ms").dt.normalize()
        df.groupby("fecha").precipitation.mean().rename("mm").to_csv(ruta)
    return pd.read_csv(ruta, index_col="fecha", parse_dates=True).mm


def bajar_vv(grilla, crs, cfg, orbita, carpeta_cache, aviso=print, hilos=16):
    """VV (dB, NaN sin dato) de todas las pasadas de la órbita. Devuelve (fechas, cubo t×fil×col)."""
    carpeta = Path(carpeta_cache) / f"vv_orbita{orbita}_{grilla.px}m"
    carpeta.mkdir(parents=True, exist_ok=True)
    col = _coleccion(_area(grilla, crs), cfg["fecha_inicio"], date.today().isoformat(), orbita)
    ids = col.aggregate_array("system:index").getInfo()
    tiempos = col.aggregate_array("system:time_start").getInfo()
    faltan = [i for i in ids if not (carpeta / f"{i}.npy").exists()]
    if faltan:
        aviso(f"  bajando {len(faltan)} pasadas de {len(ids)} (~{len(faltan) * grilla.nfil * grilla.ncol * 4 / 1e6:.0f} MB)…")

    def bajar(i):
        img = ee.Image(f"{S1}/{i}").select("VV").unmask(SIN_DATO).toFloat()
        np.save(carpeta / f"{i}.npy", _pixeles(img, grilla, crs).astype(np.float32))

    with ThreadPoolExecutor(hilos) as ex:
        list(ex.map(bajar, faltan))

    orden = np.argsort(tiempos)
    cubo = np.stack([np.load(carpeta / f"{ids[k]}.npy") for k in orden])
    cubo[cubo <= SIN_DATO + 1] = np.nan
    fechas = pd.to_datetime(np.array(tiempos)[orden], unit="ms")
    return fechas, cubo
