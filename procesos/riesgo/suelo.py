"""Suelo del lote según SoilGrids (ISRIC, 250 m): textura, carbono, pH y densidad, 0-30 cm."""
import ee
from shapely.geometry import mapping

from comun import redondear

CAPAS = ["0-5cm", "5-15cm", "15-30cm"]
PESOS = [5, 10, 15]
VARIABLES = {"clay": ("arcilla_pct", 10), "sand": ("arena_pct", 10), "silt": ("limo_pct", 10),
             "soc": ("carbono_organico_g_kg", 10), "phh2o": ("ph", 10), "bdod": ("densidad_g_cm3", 100)}


def textura_usda(arcilla, arena, limo):
    if limo + 1.5 * arcilla < 15:
        return "Sand", "Arenoso"
    if limo + 2 * arcilla < 30:
        return "LoamySand", "Arenoso franco"
    if (7 <= arcilla < 20 and arena > 52) or (arcilla < 7 and limo < 50):
        return "SandyLoam", "Franco arenoso"
    if 7 <= arcilla < 27 and 28 <= limo < 50 and arena <= 52:
        return "Loam", "Franco"
    if (limo >= 50 and 12 <= arcilla < 27) or (50 <= limo < 80 and arcilla < 12):
        return "SiltLoam", "Franco limoso"
    if limo >= 80 and arcilla < 12:
        return "Silt", "Limoso"
    if 20 <= arcilla < 35 and limo < 28 and arena > 45:
        return "SandyClayLoam", "Franco arcillo arenoso"
    if 27 <= arcilla < 40 and 20 < arena <= 45:
        return "ClayLoam", "Franco arcilloso"
    if 27 <= arcilla < 40 and arena <= 20:
        return "SiltClayLoam", "Franco arcillo limoso"
    if arcilla >= 35 and arena > 45:
        return "SandyClay", "Arcillo arenoso"
    if arcilla >= 40 and limo >= 40:
        return "SiltClay", "Arcillo limoso"
    return "Clay", "Arcilloso"


def analizar(lote):
    geom = ee.Geometry(mapping(lote)).buffer(250)
    bandas = []
    for v in VARIABLES:
        img = ee.Image(f"projects/soilgrids-isric/{v}_mean")
        partes = [img.select(f"{v}_{c}_mean").multiply(p) for c, p in zip(CAPAS, PESOS)]
        prom = partes[0].add(partes[1]).add(partes[2]).divide(sum(PESOS)).rename(v)
        bandas.append(prom)
    valores = ee.Image.cat(bandas).reduceRegion(ee.Reducer.mean(), geom, 250).getInfo()
    res = {nombre: redondear(valores[v] / div if valores.get(v) is not None else None, 1)
           for v, (nombre, div) in VARIABLES.items()}
    if res["densidad_g_cm3"] is not None:
        res["densidad_g_cm3"] = redondear(valores["bdod"] / 100, 2)
    if None in (res["arcilla_pct"], res["arena_pct"], res["limo_pct"]):
        res["textura"], res["clase_aquacrop"] = None, "Loam"
        return res
    clase, nombre = textura_usda(res["arcilla_pct"], res["arena_pct"], res["limo_pct"])
    res["textura"], res["clase_aquacrop"] = nombre, clase
    res["fuente"] = "SoilGrids 2.0 (ISRIC), promedio 0-30 cm, 250 m"
    return res
