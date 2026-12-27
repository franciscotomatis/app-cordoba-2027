"""Datos de la sección Rindes: rinde oficial por departamento (MAGyP), límites y fase de El Niño (NOAA).

Uso: python preparar_datos.py <rendimientos.sqlite> <departamentos.geojson de georef> <oni.ascii.txt>
Deja todo en public/datos/rindes/. Es información pública; no lleva datos de lotes ni de clientes.
"""
import json
import re
import sqlite3
import sys
import unicodedata
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
SALIDA = Path(__file__).resolve().parents[2] / "public" / "datos" / "rindes"
VENTANA = 21  # campañas que mira la tendencia alrededor de cada una


def clave(texto):
    t = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode().lower()
    return re.sub("[^a-z0-9]+", "-", t).strip("-")


def tendencia(anios, rinde):
    """Rinde esperable de cada campaña: recta local ponderada (tricubo) sobre las campañas cercanas,
    sin contar la propia, para que un año malo no baje su propia vara."""
    fuera = np.full(len(anios), np.nan)
    for i, a in enumerate(anios):
        d = np.abs(anios - a) / (VENTANA / 2 + 1)
        # En las puntas se estira la ventana hasta tener la misma cantidad de campañas
        cerca = np.sort(np.abs(anios - a))
        if len(cerca) > VENTANA:
            d = np.abs(anios - a) / (cerca[VENTANA - 1] + 1)
        w = np.where(d < 1, (1 - d**3) ** 3, 0)
        w[i] = 0
        if (w > 0).sum() < 10:
            continue
        x = anios - a
        m = np.sum(w * x) / w.sum()
        sxx = np.sum(w * (x - m) ** 2)
        y = np.sum(w * rinde) / w.sum()
        b = np.sum(w * (x - m) * (rinde - y)) / sxx if sxx else 0
        fuera[i] = max(y - b * m, 0.25 * y)
    return fuera


def fases(archivo):
    """Fase por campaña según el ONI de octubre a diciembre: ±0,5 °C es el umbral de la NOAA."""
    d = pd.read_csv(archivo, sep=r"\s+")
    s = d[d.SEAS == "OND"].set_index("YR").ANOM
    ult = d.iloc[-1]
    if ult.YR not in s.index and ult.SEAS in ("ASO", "SON"):
        s[ult.YR] = ult.ANOM  # campaña en curso: último trimestre publicado
    return {int(a): {"oni": round(float(v), 2), "fase": "nino" if v >= .5 else "nina" if v <= -.5 else "neutro"}
            for a, v in s.items() if a >= 1969}


def lista(v, dec=0):
    return [None if x is None or not np.isfinite(x) else (round(float(x), dec) if dec else int(round(x))) for x in v]


def main(base, limites, oni):
    SALIDA.mkdir(parents=True, exist_ok=True)
    d = pd.read_sql("select * from magyp_departamental where departamento_id is not null", sqlite3.connect(base))
    d["departamento_id"] = d.departamento_id.astype(str).str.zfill(5).replace("06217", "06218")  # Chascomús cambió de código al separarse Lezama
    d = d[~d.departamento_id.str.endswith("000")]  # "sin definir": no se puede ubicar

    g = gpd.read_file(limites)
    g["id"] = g["id"].astype(str).str.zfill(5)
    faltan = d[~d.departamento_id.isin(g.id)].groupby(["departamento_id", "departamento", "provincia"]).size()
    print("departamentos sin límite:", faltan.to_dict())
    g = g[~g.id.str.startswith("02") & (g.geometry.bounds.maxx > -76)]
    g["geometry"] = shapely.coverage_simplify(g.geometry.values, 0.012)
    prov = g.provincia.map(lambda p: p["nombre"] if isinstance(p, dict) else json.loads(p)["nombre"])
    capa = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "id": i, "properties": {"id": i, "nombre": n, "provincia": p},
         "geometry": json.loads(shapely.to_geojson(shapely.transform(q, lambda c: c.round(3))))}
        for i, n, p, q in zip(g.id, g.nombre, prov, g.geometry)]}
    (SALIDA / "departamentos.json").write_text(json.dumps(capa, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    provincias = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"provincia": p},
         "geometry": json.loads(shapely.to_geojson(shapely.transform(shapely.union_all(q.values), lambda c: c.round(3))))}
        for p, q in g.geometry.groupby(prov)]}
    (SALIDA / "provincias.json").write_text(json.dumps(provincias, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    a0, a1 = int(d.anio.min()), int(d.anio.max())
    anios = list(range(a0, a1 + 1))
    cultivos = []
    for nombre, t in d.groupby("cultivo"):
        t = t[(t.superficie_cosechada_ha > 0) | (t.superficie_sembrada_ha > 0)]
        # Errores de carga de la fuente (p. ej. 20.000 kg/ha de soja): muy por encima de lo que se ve en el país
        tope = 1.6 * t.rinde_kg_ha[t.rinde_kg_ha > 0].quantile(0.995)
        malos = t[t.rinde_kg_ha > tope]
        if len(malos):
            print("descartados", nombre, malos[["departamento", "anio", "rinde_kg_ha"]].values.tolist()[:6], len(malos))
            t = t[t.rinde_kg_ha <= tope]
        dup = t.duplicated(["departamento_id", "anio"]).sum()
        if dup:
            print("repetidos", nombre, dup)
            t = t.drop_duplicates(["departamento_id", "anio"], keep="last")
        deptos = {}
        for dep, q in t.groupby("departamento_id"):
            q = q.set_index("anio").sort_index()
            con = q[(q.rinde_kg_ha > 0) & (q.superficie_cosechada_ha > 0)]
            if con.empty:
                continue
            esp = pd.Series(tendencia(con.index.values.astype(float), con.rinde_kg_ha.values.astype(float)), con.index)
            deptos[dep] = {"r": lista(con.rinde_kg_ha.reindex(anios)), "e": lista(esp.reindex(anios)),
                           "s": lista(q.superficie_sembrada_ha.reindex(anios)), "c": lista(q.superficie_cosechada_ha.reindex(anios))}
        k = clave(nombre)
        (SALIDA / f"{k}.json").write_text(json.dumps({"desde": a0, "deptos": deptos}, separators=(",", ":")), encoding="utf-8")
        ult = t[t.anio >= a1 - 4]
        cultivos.append({"clave": k, "nombre": nombre[0].upper() + nombre[1:], "deptos": len(deptos),
                         "desde": int(t.anio.min()), "hasta": int(t.anio.max()), "ha": int(ult.superficie_sembrada_ha.sum() / 5)})
    cultivos.sort(key=lambda c: -c["ha"])
    (SALIDA / "indice.json").write_text(json.dumps(
        {"desde": a0, "hasta": a1, "cultivos": cultivos, "enso": fases(oni)}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(len(capa["features"]), "departamentos;", len(cultivos), "cultivos;", a0, a1)
    for f in sorted(SALIDA.glob("*.json"), key=lambda f: -f.stat().st_size)[:5]:
        print(f.name, f.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main(*sys.argv[1:4])
