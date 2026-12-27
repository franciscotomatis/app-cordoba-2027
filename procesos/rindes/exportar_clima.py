"""Clima diario de los departamentos de prueba, para validar_motor.ts. Uso: exportar_clima.py <carpeta Clima/diario>"""
import json, sys, glob
import numpy as np, netCDF4, shapely
from pathlib import Path
R = Path(__file__).resolve().parent; D = R.parents[1] / "public/datos/rindes"
geo = {f["id"]: shapely.from_geojson(json.dumps(f["geometry"])).representative_point() for f in json.load(open(D / "departamentos.json", encoding="utf-8"))["features"]}
ha = {}
for c in ("soja-total", "maiz", "trigo-total", "girasol", "sorgo", "algodon"):
    x = {k: sum(filter(None, v["s"][-10:])) for k, v in json.load(open(D / f"{c}.json"))["deptos"].items()}
    for k in sorted(x, key=x.get)[-40:]: ha[k] = 1
ids = sorted(ha); la = np.array([geo[i].y for i in ids]); lo = np.array([geo[i].x for i in ids]); P = {k: [] for k in ("fecha", "pp", "tx", "tn", "td", "rs", "u")}
for a in range(1981, 2026):
    c, e = (netCDF4.Dataset(f"{sys.argv[1]}/{f}_{a}.nc") for f in ("chirps", "era5"))
    def s(n, v):
        i = abs(n["lat"][:].data[:, None] - la).argmin(0); j = abs(n["lon"][:].data[:, None] - lo).argmin(0)
        return np.stack([n[v][:, p, q].filled(np.nan) for p, q in zip(i, j)])
    P["fecha"].append(c["fecha"][:].data); P["pp"].append(s(c, "lluvia"))
    for k, v in (("tx", "tmax"), ("tn", "tmin"), ("td", "rocio"), ("rs", "radiacion"), ("u", "viento")): P[k].append(s(e, v))
P = {k: np.concatenate(v, -1) for k, v in P.items()}
T = (P["tx"] + P["tn"]) / 2; es = lambda t: .6108 * np.exp(17.27 * t / (t + 237.3)); dl = 4098 * es(T) / (T + 237.3) ** 2; vs = (es(P["tx"]) + es(P["tn"])) / 2; va = np.minimum(es(P["td"]), vs)
j = (P["fecha"].astype("datetime64[D]") - P["fecha"].astype("datetime64[D]").astype("datetime64[Y]")).astype(int) + 1; fi = np.radians(la)[:, None]
dr = 1 + .033 * np.cos(2 * np.pi * j / 365); de = .409 * np.sin(2 * np.pi * j / 365 - 1.39); ws = np.arccos(-np.tan(fi) * np.tan(de)); ra = 37.6 * dr * (ws * np.sin(fi) * np.sin(de) + np.cos(fi) * np.cos(de) * np.sin(ws))
rn = .77 * P["rs"] - 4.903e-9 * ((P["tx"] + 273.16) ** 4 + (P["tn"] + 273.16) ** 4) / 2 * (.34 - .14 * np.sqrt(va)) * (1.35 * np.minimum(P["rs"] / (.75 * ra), 1) - .35)
u2 = np.maximum(P["u"] * .748, .5); et = np.maximum((.408 * dl * rn + .0665 * 900 / (T + 273) * u2 * (vs - va)) / (dl + .0665 * (1 + .34 * u2)), .1)
o = {"desde": "1981-01-01", "puntos": {i: {"lat": round(la[k], 3), "lon": round(lo[k], 3), **{n: np.round(np.nan_to_num(v[k]), 1).tolist() for n, v in (("pp", P["pp"]), ("et0", et), ("tn", P["tn"]), ("tx", P["tx"]))}} for k, i in enumerate(ids)}}
json.dump(o, open(R / "fuentes/clima_prueba.json", "w")); print(len(ids), "departamentos", len(j), "días; ET0 anual", (et.sum(1) / 45).round()[:5], "lluvia", (P["pp"].sum(1) / 45).round()[:5])
