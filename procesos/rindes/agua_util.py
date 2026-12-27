"""Agua útil hasta 1 m (mm) en grilla de 0,0025° (~250 m), por teselas de 1°, para el simulador de rinde.

Cada celda lleva el valor del polígono de suelo que cae en su centro (serie principal), sin promediar.
Byte = fuente * 64 + AU / 5 — fuente: 1 publicada (Córdoba) · 2 calculada por serie (perfiles SISINTA,
Saxton-Rawls) · 3 aproximada por textura y profundidad (Santiago, escala no informada, y nacional 1:500.000).

Uso: python agua_util.py <carpeta Suelos> <suelos-santa-fe.geojson> [capa]   (una capa por proceso)
     python agua_util.py <carpeta Suelos> <suelos-santa-fe.geojson> unir
"""
import gzip
import json
import re
import sys
import unicodedata
from pathlib import Path

import numpy as np
import pandas as pd
import shapely
from affine import Affine
from rasterio.features import rasterize

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
RAIZ = Path(__file__).resolve().parent
SALIDA = RAIZ.parents[1] / "public" / "datos" / "suelo"
TEMP = RAIZ / "fuentes"
O, E, N, S, P = -69, -53, -21, -42, 0.0025
ANCHO, ALTO = round((E - O) / P), round((N - S) / P)
CAPAS = ["nacional", "santiago", "entrerios", "santafe", "buenosaires", "cordoba100", "cordoba50"]  # de menor a mayor prioridad
# mm de agua útil por metro según textura (clases de FAO/AquaCrop)
TEXTURA = [("limo gravillo", 100), ("gravil", 50), ("gravos", 50), ("esqueletica", 40), ("franco arcillo limos", 200),
           ("franco arcillo areno", 120), ("arcillo limosa", 180), ("arcillo arenosa", 120), ("franco arcillosa", 160),
           ("franco limosa", 200), ("franca limosa", 200), ("franco arenosa", 120), ("areno franca", 80), ("arcillosa", 150),
           ("aren", 65), ("limosa", 200), ("franca", 160)]


def norm(x):
    return re.sub("[^A-Z0-9]", "", unicodedata.normalize("NFKD", str(x)).encode("ascii", "ignore").decode().upper())


def mm_m(t):
    t = unicodedata.normalize("NFKD", str(t)).encode("ascii", "ignore").decode().lower().replace("-", " ").strip()
    return next((v for k, v in TEXTURA if k in t), np.nan)


def por_textura(sup, sub, prof):
    a, b = sup.map(mm_m), sub.map(mm_m)
    a, b = a.fillna(b), b.fillna(a)
    p = pd.to_numeric(prof, errors="coerce")
    p = p.where(p > 0, 100).clip(upper=100) / 100
    return a * np.minimum(p, .25) + b * (p - .25).clip(lower=0)


def features(ruta):
    if ruta.suffix == ".gpkg":
        import geopandas as gpd
        g = gpd.read_file(ruta)
        return pd.DataFrame(g.drop(columns="geometry")), g.geometry.values
    f = json.loads(ruta.read_text(encoding="utf-8"))["features"]
    f = [q for q in f if q["geometry"]]
    geo = shapely.from_geojson([json.dumps(q["geometry"]) for q in f])
    return pd.DataFrame([q["properties"] for q in f]), geo


def capa(nombre, suelos, sf):
    perf = pd.read_csv(suelos / "agua_util_perfiles.csv")
    perf["k"] = perf.serie.map(norm)
    perf = perf[~perf.k.isin(["", "NAN", "SINNOMBRE"])]
    serie = perf.groupby("k").au_1m.median()
    fuente = 2
    if nombre.startswith("cordoba"):
        d, g = features(suelos / f"cordoba_{nombre[7:]}.gpkg" if nombre.endswith("50") else suelos / "cordoba_100.geojson")
        au, fuente = pd.to_numeric(d.au_1m, errors="coerce"), 1
    elif nombre == "buenosaires":
        d, g = features(suelos / "buenosaires_50.geojson")
        au = d.SERIE1.map(norm).map(serie)
    elif nombre == "entrerios":
        d, g = features(suelos / "entrerios_100.geojson")
        au = d.serie_1.map(norm).map(serie)
    elif nombre == "santafe":
        d, g = features(sf)
        p = perf[perf.provincia == "Santa Fe"]
        sim = p[p.sim.notna()].assign(s=lambda q: q.sim.str.strip().str.upper()).groupby("s").au_1m.median()
        nombres = p.groupby("k").au_1m.median()

        def buscar(c):
            m = re.match(r"([A-Z][A-Za-z]{1,4})\b", str(c or ""))
            if not m:
                return np.nan
            c = m[1].upper()
            if c in sim.index:
                return sim[c]
            # Código sin equivalencia publicada: vale si es el comienzo del nombre de una sola serie
            cand = [k for k in nombres.index if k.startswith(c)] if len(c) >= 3 else []
            return nombres[cand[0]] if len(cand) == 1 else np.nan
        au = d.comp1.map({c: buscar(c) for c in d.comp1.unique()})
    elif nombre == "santiago":
        d, g = features(suelos / "sgo_provincial.gpkg")
        au, fuente = por_textura(d.txsuper_1, d.txsub_1, d.profund_1), 3
    else:
        d, g = features(suelos / "nacional_500.gpkg")
        au, fuente = por_textura(d.text_sups1, d.text_bs1, d.profund_s1), 3
    ok = (au > 10).values
    val = (fuente * 64 + (au[ok] / 5).round().clip(2, 60)).astype(int)
    r = rasterize(zip(g[ok], val), out_shape=(ALTO, ANCHO), transform=Affine(P, 0, O, 0, -P, N), fill=0, dtype="uint8")
    np.savez_compressed(TEMP / f"au_{nombre}.npz", r=r)
    print(f"{nombre}: {ok.mean() * 100:.0f}% de los polígonos con dato; AU mediana {au[ok].median():.0f} mm; {(r > 0).sum() * 6.5 / 1e6:.1f} M ha", flush=True)


def unir():
    r = np.zeros((ALTO, ANCHO), "uint8")
    for c in CAPAS:
        q = np.load(TEMP / f"au_{c}.npz")["r"]
        r = np.where(q > 0, q, r)
    SALIDA.mkdir(parents=True, exist_ok=True)
    n, tot = round(1 / P), 0
    for i in range(ALTO // n):
        for j in range(ANCHO // n):
            t = r[i * n:(i + 1) * n, j * n:(j + 1) * n]
            if t.any():
                b = gzip.compress(t.tobytes(), 9, mtime=0)
                (SALIDA / f"{N - i}_{O + j}.bin").write_bytes(b)  # esquina noroeste
                tot += len(b)
    # Agua útil típica de cada departamento: la vara contra la que se compara el suelo de un punto
    f = json.loads((SALIDA.parent / "rindes" / "departamentos.json").read_text(encoding="utf-8"))["features"]
    m = r[::4, ::4]
    z = rasterize([(shapely.from_geojson(json.dumps(q["geometry"])), k + 1) for k, q in enumerate(f)], out_shape=m.shape,
                  transform=Affine(4 * P, 0, O, 0, -4 * P, N), fill=0, dtype="int32")
    d = pd.DataFrame({"z": z[(z > 0) & (m > 0)], "au": (m[(z > 0) & (m > 0)] % 64).astype(int) * 5}).groupby("z").au.median()
    (SALIDA / "departamentos.json").write_text(json.dumps({f[k - 1]["id"]: int(v) for k, v in d.items()}, separators=(",", ":")))
    print(f"{len(list(SALIDA.glob('*.bin')))} teselas, {tot / 1e6:.1f} MB; por fuente:", {f: f"{(r // 64 == f).mean() * 100:.0f}%" for f in range(4)})
    for l, la, lo in (("Lote Santa Fe", -31.132, -61.811), ("Pergamino", -33.89, -60.57), ("Marcos Juárez", -32.70, -62.10), ("Río Cuarto", -33.2, -64.4),
                      ("Anguil", -36.52, -64.01), ("Sáenz Peña", -26.79, -60.44), ("Paraná", -31.85, -60.3), ("Tandil", -37.4, -59.2), ("Quimilí", -27.6, -62.4)):
        v = int(r[int((N - la) / P), int((lo - O) / P)])
        print(" ", l, v % 64 * 5, "mm · fuente", v // 64)


if __name__ == "__main__":
    if sys.argv[3] == "unir":
        unir()
    else:
        capa(sys.argv[3], Path(sys.argv[1]), Path(sys.argv[2]))
