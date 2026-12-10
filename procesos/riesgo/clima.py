"""Clima diario del punto desde 1981: lluvia CHIRPS y temperaturas ERA5-Land, con ET0 de Hargreaves."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import ee
import numpy as np
import pandas as pd

INICIO = 1981


def _region(coleccion, bandas, punto, escala, a0, a1):
    col = ee.ImageCollection(coleccion).select(bandas).filterDate(f"{a0}-01-01", f"{a1 + 1}-01-01")
    filas = col.getRegion(punto, escala).getInfo()
    df = pd.DataFrame(filas[1:], columns=filas[0])
    df["fecha"] = pd.to_datetime(df.time, unit="ms").dt.normalize()
    return df.groupby("fecha")[bandas].mean()


def diario(lon, lat):
    punto = ee.Geometry.Point(lon, lat)
    fin = date.today().year
    tramos = [(a, min(a + 1, fin)) for a in range(INICIO, fin + 1, 2)]
    with ThreadPoolExecutor(8) as ex:
        lluvia = ex.map(lambda t: _region("UCSB-CHG/CHIRPS/DAILY", ["precipitation"], punto, 5566, *t), tramos)
        temp = ex.map(lambda t: _region("ECMWF/ERA5_LAND/DAILY_AGGR",
                                        ["temperature_2m_min", "temperature_2m_max"], punto, 11132, *t), tramos)
        lluvia, temp = pd.concat(list(lluvia)), pd.concat(list(temp))
    df = temp.join(lluvia, how="inner").dropna()
    df.columns = ["MinTemp", "MaxTemp", "Precipitation"]
    df["MinTemp"] -= 273.15
    df["MaxTemp"] -= 273.15
    df["ReferenceET"] = hargreaves(df.index, df.MinTemp, df.MaxTemp, lat)
    return df


def hargreaves(fechas, tmin, tmax, lat):
    """ET0 (mm/día) de Hargreaves-Samani con radiación extraterrestre por día del año."""
    j = fechas.dayofyear.values
    fi = np.radians(lat)
    dr = 1 + 0.033 * np.cos(2 * np.pi * j / 365)
    d = 0.409 * np.sin(2 * np.pi * j / 365 - 1.39)
    ws = np.arccos(np.clip(-np.tan(fi) * np.tan(d), -1, 1))
    ra = 24 * 60 / np.pi * 0.082 * dr * (ws * np.sin(fi) * np.sin(d) + np.cos(fi) * np.cos(d) * np.sin(ws))
    tmed = (tmin + tmax) / 2
    return np.maximum(0.0023 * 0.408 * ra * (tmed + 17.8) * np.sqrt(np.maximum(tmax - tmin, 0)), 0.1)


def resumen(df):
    anual = df.Precipitation.groupby(df.index.year).sum()
    anual = anual[anual.index < date.today().year]
    heladas = (df.MinTemp < 0).groupby(df.index.year).sum()
    return {
        "lluvia_media_anual_mm": round(float(anual.mean())),
        "lluvia_cv_pct": round(float(anual.std() / anual.mean() * 100), 1),
        "anio_mas_seco": {"anio": int(anual.idxmin()), "mm": round(float(anual.min()))},
        "anio_mas_lluvioso": {"anio": int(anual.idxmax()), "mm": round(float(anual.max()))},
        "dias_helada_medio": round(float(heladas[heladas.index < date.today().year].mean()), 1),
        "lluvia_anual": [{"anio": int(a), "mm": round(float(v))} for a, v in anual.items()],
        "fuente": "CHIRPS (lluvia, 5 km) y ERA5-Land (temperatura, 9 km), desde 1981",
    }
